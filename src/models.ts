/**
 * What a person can do with carts. The app's authorize hook is given one.
 */
export enum StoreCartAction {
  /** Read and change one's own cart: the cart page, the drawer and every cart rpc. */
  Shop,

  /** Read the facts about every cart: cartFacts, for the merchant's metrics. */
  Read,
}

/**
 * Whether a cart can still change. The values are the ones the check
 * constraint cartsStatusCheck allows in storeCart.carts.status, and a test
 * compares the two lists.
 */
export enum CartStatus {
  /** The shopper can still change it. */
  Open = "open",

  /** An order was placed from it. */
  Ordered = "ordered",
}

export const CART_STATUSES: CartStatus[] = [CartStatus.Open, CartStatus.Ordered];

/** A row of storeCart.carts. */
export interface CartRow {
  id: string;
  createdAt: Date;
  userId: string | null;
  status: CartStatus;
  orderedAt: Date | null;
}

/** A row of storeCart.lines. */
export interface LineRow {
  cartId: string;
  variantId: string;
  quantity: number;
}

/**
 * The links the cart drawer takes from the app: the cart page, the checkout
 * page and the shop. Each is null in an app that has no such page, and the
 * drawer then leaves that link out.
 */
export interface CartDrawerLinks {
  cart: string | null;
  checkout: string | null;
  shop: string | null;
}

/**
 * What the app says about one variant when a cart is read: the app's
 * resolveLines hook returns one for each variant it still sells.
 */
export interface ResolvedLine {
  variantId: string;

  /** The product's title. */
  title: string;

  /** The variant's own words, such as "5.5 qt / Moss". Empty for a product with no options. */
  variantTitle: string;

  /**
   * The address of the product's page, which the app's hook builds from its
   * own route. Null in an app with no product page: the line then shows its
   * photo and title with no link.
   */
  href: string | null;

  /** The address of the photo, which the app's hook builds from its own photo route, or null. */
  photoUrl: string | null;
  photoWidth: number | null;
  photoHeight: number | null;
  photoAlt: string;
  unitPriceCents: number;

  /** The price it is marked down from, or null. */
  compareAtCents: number | null;

  /** How many can be bought now. */
  available: number;
  sku: string;
  weightGrams: number;
}

/** One line of a cart as the shopper sees it. */
export interface CartLine extends ResolvedLine {
  /**
   * How many the shopper gets: what they asked for, or what is available
   * when that is less. 0 for a line that is sold out.
   */
  quantity: number;

  /** How many the shopper asked for. Above `quantity` when the line was limited. */
  requestedQuantity: number;

  /** unitPriceCents times quantity. */
  amountCents: number;
}

/** A cart as the shopper sees it. */
export interface Cart {
  /** The cart's id, or null while the shopper has no cart. */
  id: string | null;

  /** The signed token the browser keeps in its cookie, or null with no cart. */
  token: string | null;
  lines: CartLine[];
  subtotalCents: number;

  /** The number of items: the sum of the lines' quantities. */
  count: number;

  /**
   * The name of the cookie that holds the token. Every cart the package
   * returns has it. It is optional so an app can write an empty cart by hand.
   */
  cookie?: string;
}

/** A line of a cart a seed writes. */
export interface SeedLine {
  variantId: string;
  quantity: number;
}

/** A cart of the past, for seedCart. */
export interface SeedCart {
  userId?: string | null;
  createdAt: Date;
  orderedAt?: Date | null;
  lines: SeedLine[];
}

/** The carts made on one day, and how many of them were ordered. */
export interface CartFact {
  /** The day the carts were made on the app server's clock, such as "2026-12-01". */
  day: string;
  carts: number;
  ordered: number;
}

/** What a `store-cart:changed` event on window carries in its detail. */
export interface CartChange {
  cart: Cart;

  /** True when the drawer should open, as after adding a line. */
  open: boolean;
}

/** The name of the window event sent after every change of the cart. */
export const CART_CHANGED = "store-cart:changed";

/**
 * What a `store-cart:add` event on window carries in its detail. A page
 * that has an add button sends one, and the cart drawer adds the line.
 */
export interface CartAdd {
  variantId: string;
  quantity: number;

  /**
   * Given the promise of the add. It settles when the line is in the cart
   * and rejects with the server's error, such as a sold out variant, so the
   * sender can show "Adding" while it waits and the error when it fails.
   */
  waitUntil?(promise: Promise<unknown>): void;
}

/** The name of the window event a page sends to add a line to the cart. */
export const CART_ADD = "store-cart:add";

/** What to tell the shopper when a change of the cart failed. */
export function changeError(err: unknown): string {
  if (err instanceof Error && err.message !== "") {
    return err.message;
  }

  return "The cart could not be changed. Try again.";
}

/** A cart with nothing in it and no row. */
export function emptyCart(cookie?: string): Cart {
  return {
    id: null,
    token: null,
    lines: [],
    subtotalCents: 0,
    count: 0,
    cookie,
  };
}

/**
 * The line a shopper sees for a stored quantity of a resolved variant. The
 * quantity is limited to what is available.
 */
export function toCartLine(resolved: ResolvedLine, requested: number): CartLine {
  const quantity = Math.max(0, Math.min(requested, resolved.available));

  return {
    ...resolved,
    quantity,
    requestedQuantity: requested,
    amountCents: quantity * resolved.unitPriceCents,
  };
}

/** The sum of the lines' amounts. */
export function subtotalOf(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.amountCents, 0);
}

/** The number of items in the lines. */
export function countOf(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.quantity, 0);
}

/** True when the shopper asked for more of a line than can be bought now. */
export function isLimited(line: CartLine): boolean {
  return line.requestedQuantity > line.quantity;
}

/** What to tell the shopper about a limited line, or "" for a line that is not limited. */
export function limitNote(line: CartLine): string {
  if (line.quantity === 0) {
    return "Sold out";
  }

  if (isLimited(line)) {
    return `Only ${line.quantity} available`;
  }

  return "";
}

/**
 * Copies a newer cart into the cart a template is showing. A line that is
 * in both keeps its object and takes the new values, so the row on screen
 * stays in place, with its quantity field, while the numbers change.
 */
export function mergeCart(shown: Cart, next: Cart): void {
  const lines = next.lines.map((line) => {
    const current = shown.lines.find((each) => each.variantId === line.variantId);

    if (!current) {
      return line;
    }

    Object.assign(current, line);

    return current;
  });

  shown.id = next.id;
  shown.token = next.token;
  shown.lines = lines;
  shown.subtotalCents = next.subtotalCents;
  shown.count = next.count;

  if (next.cookie !== undefined) {
    shown.cookie = next.cookie;
  }
}

/** An amount of cents as money, such as "$1,250.00". */
export function formatMoney(cents: number, currency: string = "USD"): string {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);
}

/** "1 item" or "3 items". */
export function itemCount(count: number): string {
  if (count === 1) {
    return "1 item";
  }

  return `${count} items`;
}

/** The value of one cookie in a Cookie header or in document.cookie, or null. */
export function cookieValue(cookies: string, name: string): string | null {
  for (const part of cookies.split(";")) {
    const equals = part.indexOf("=");

    if (equals !== -1 && part.slice(0, equals).trim() === name) {
      return part.slice(equals + 1).trim();
    }
  }

  return null;
}
