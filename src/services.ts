import { ValidationError, db } from "@elements/app";
import { authorize, resolveLines, storeCartOptions } from "./configure";
import {
  Cart,
  CartFact,
  CartLine,
  CartRow,
  LineRow,
  SeedCart,
  StoreCartAction,
  countOf,
  emptyCart,
  subtotalOf,
  toCartLine,
} from "./models";
import { cartIdOf, signToken } from "./tokens";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

function checkVariantId(variantId: string): void {
  if (typeof variantId !== "string" || !ID.test(variantId)) {
    throw new ValidationError("variantId must be the variant's id, a UUID.");
  }
}

function checkQuantity(quantity: number, least: number): void {
  if (!Number.isInteger(quantity) || quantity < least) {
    throw new ValidationError("A quantity is a whole number.");
  }
}

function checkDay(day: string, name: string): string {
  if (typeof day !== "string" || !DAY.test(day)) {
    throw new ValidationError(`${name} is a day written as 2026-12-01.`);
  }

  return day;
}

/* The open cart of a user, or null. A user has at most one. */
function openCartOfUser(userId: string): CartRow | null {
  const cart = db.query<CartRow>`
    select
      id,
      createdAt,
      userId,
      status,
      orderedAt
    from storeCart.carts
    where
      userId = ${userId}
      and status = 'open'
  `.first();

  return cart ?? null;
}

/*
 * The open cart a token names, or null when the token's signature is wrong,
 * the cart was ordered or it is gone. A cart that belongs to a user is
 * returned only for that user, so a token left in a browser after sign-out
 * does not show the user's cart.
 */
function openCartOfToken(token: string | null, userId: string | null): CartRow | null {
  const id = cartIdOf(token);

  if (id === null) {
    return null;
  }

  const cart = db.query<CartRow>`
    select
      id,
      createdAt,
      userId,
      status,
      orderedAt
    from storeCart.carts
    where
      id = ${id}
      and status = 'open'
  `.first();

  if (!cart || (cart.userId !== null && cart.userId !== userId)) {
    return null;
  }

  return cart;
}

/* The open cart to show: the signed-in user's, or else the token's. */
function openCart(token: string | null, userId: string | null): CartRow | null {
  if (userId !== null) {
    const own = openCartOfUser(userId);

    if (own) {
      return own;
    }
  }

  return openCartOfToken(token, userId);
}

function linesOf(cartId: string): LineRow[] {
  return db.query<LineRow>`
    select
      cartId,
      variantId,
      quantity
    from storeCart.lines
    where cartId = ${cartId}
    order by
      createdAt,
      id
  `.all();
}

/* The cart as the shopper sees it, with each line resolved by the app now. */
function shownCart(cartId: string): Cart {
  const rows = linesOf(cartId);
  const resolved = resolveLines(rows.map((row) => row.variantId));
  const lines: CartLine[] = [];

  for (const row of rows) {
    const variant = resolved.find((each) => each.variantId === row.variantId);

    if (variant) {
      lines.push(toCartLine(variant, row.quantity));
    }
  }

  return {
    id: cartId,
    token: signToken(cartId),
    lines,
    subtotalCents: subtotalOf(lines),
    count: countOf(lines),
    cookie: storeCartOptions().cookie,
  };
}

/**
 * The shopper's cart. The signed-in user's open cart comes first, then the
 * cart the token names. Each line is resolved through the app's
 * `resolveLines` hook as it is read, so a price change shows at once. A
 * line whose variant no longer resolves is left out, and a quantity above
 * what is available is limited to it. With no cart it returns an empty one
 * whose id and token are null.
 *
 * @server
 */
export function readCart(token: string | null, userId: string | null = null): Cart {
  const cart = openCart(token, userId);

  if (!cart) {
    return emptyCart(storeCartOptions().cookie);
  }

  return shownCart(cart.id);
}

/* How many of a variant can be bought now, or null when the app no longer sells it. */
function availableOf(variantId: string): number | null {
  const variant = resolveLines([variantId]).find((each) => each.variantId === variantId);

  if (!variant) {
    return null;
  }

  return variant.available;
}

/*
 * Locks a cart's row until the database transaction ends. The trigger on
 * storeCart.lines takes this lock for every line it writes: before the
 * line's row for a new line, and after it for a change to a line. A
 * function that changes lines takes it here first, so every writer of a
 * cart locks the cart and then its lines. In the two orders, adding a
 * variant and setting its quantity at once would each wait for the other.
 */
function lockCart(cartId: string): void {
  db.query`
    select id
    from storeCart.carts
    where id = ${cartId}
    for update
  `;
}

/*
 * Moves the lines of one open cart into another and deletes the first.
 * Quantities of the same variant are added, then limited to what is
 * available.
 */
function mergeInto(fromId: string, intoId: string): void {
  lockCart(intoId);

  db.query`
    insert into storeCart.lines (
      cartId,
      variantId,
      quantity
    )
    select
      ${intoId},
      variantId,
      quantity
    from storeCart.lines
    where cartId = ${fromId}
    order by
      createdAt,
      id
    on conflict (cartId, variantId) do update
    set quantity = storeCart.lines.quantity + excluded.quantity
  `;

  db.query`
    delete from storeCart.carts
    where id = ${fromId}
  `;

  const rows = linesOf(intoId);
  const resolved = resolveLines(rows.map((row) => row.variantId));

  /* One statement limits every line that is above what can be bought now. */
  const limits = resolved
    .filter((variant) => variant.available >= 1)
    .map((variant) => ({ id: variant.variantId, available: variant.available }));

  if (limits.length === 0) {
    return;
  }

  db.query`
    update storeCart.lines
    set quantity = limits.available
    from jsonb_to_recordset(${JSON.stringify(limits)}::jsonb) as limits (
      id uuid,
      available integer
    )
    where
      storeCart.lines.cartId = ${intoId}
      and storeCart.lines.variantId = limits.id
      and storeCart.lines.quantity > limits.available
  `;
}

/* The user's open cart, made when there is none. */
function cartOfUser(userId: string): string {
  db.query`
    insert into storeCart.carts (
      userId
    ) values (
      ${userId}
    )
    on conflict (userId) where status = 'open' and userId is not null do nothing
  `;

  return db.query<{ id: string }>`
    select id
    from storeCart.carts
    where
      userId = ${userId}
      and status = 'open'
  `.firstOrThrow("the user's cart was not made").id;
}

/*
 * The cart a change is written to, made when the shopper has none. A
 * signed-in user writes to their own cart, and a signed-out cart their
 * token names is merged into it first.
 */
function cartToWrite(token: string | null, userId: string | null): string {
  const named = openCartOfToken(token, userId);

  if (userId === null) {
    if (named) {
      return named.id;
    }

    return db.query<{ id: string }>`
      insert into storeCart.carts default values
      returning id
    `.firstOrThrow("the cart was not made").id;
  }

  const own = cartOfUser(userId);

  if (named && named.id !== own) {
    mergeInto(named.id, own);
  }

  return own;
}

/**
 * Adds a quantity of a variant to the shopper's cart and returns the cart.
 * The first add of a shopper with no cart makes the cart, and the returned
 * cart's token is what the browser keeps. Adding a variant that is already
 * a line raises its quantity. The quantity is limited to what the
 * `resolveLines` hook says is available. A variant that is sold out or no
 * longer sold is refused.
 *
 * @server
 */
export function addLine(
  token: string | null,
  variantId: string,
  quantity: number,
  userId: string | null = null,
): Cart {
  checkVariantId(variantId);
  checkQuantity(quantity, 1);

  const available = availableOf(variantId);

  if (available === null) {
    throw new ValidationError("This item is no longer sold.");
  }

  if (available < 1) {
    throw new ValidationError("This item is sold out.");
  }

  return db.tx(() => {
    const cartId = cartToWrite(token, userId);

    db.query`
      insert into storeCart.lines (
        cartId,
        variantId,
        quantity
      ) values (
        ${cartId},
        ${variantId},
        ${Math.min(quantity, available)}
      )
      on conflict (cartId, variantId) do update
      set quantity = least(storeCart.lines.quantity + excluded.quantity, ${available}::integer)
    `;

    return shownCart(cartId);
  });
}

/**
 * Sets the quantity of a line of the shopper's cart and returns the cart.
 * 0 removes the line. The quantity is limited to what the `resolveLines`
 * hook says is available. A variant that is not a line of the cart is left
 * alone.
 *
 * @server
 */
export function setQuantity(
  token: string | null,
  variantId: string,
  quantity: number,
  userId: string | null = null,
): Cart {
  checkVariantId(variantId);
  checkQuantity(quantity, 0);

  if (quantity === 0) {
    return removeLine(token, variantId, userId);
  }

  const cart = openCart(token, userId);

  if (!cart) {
    return emptyCart(storeCartOptions().cookie);
  }

  const available = availableOf(variantId);

  if (available !== null && available >= 1) {
    db.tx(() => {
      lockCart(cart.id);

      db.query`
        update storeCart.lines
        set quantity = ${Math.min(quantity, available)}
        where
          cartId = ${cart.id}
          and variantId = ${variantId}
      `;
    });
  }

  return shownCart(cart.id);
}

/**
 * Removes a line from the shopper's cart and returns the cart.
 *
 * @server
 */
export function removeLine(
  token: string | null,
  variantId: string,
  userId: string | null = null,
): Cart {
  checkVariantId(variantId);

  const cart = openCart(token, userId);

  if (!cart) {
    return emptyCart(storeCartOptions().cookie);
  }

  db.query`
    delete from storeCart.lines
    where
      cartId = ${cart.id}
      and variantId = ${variantId}
  `;

  return shownCart(cart.id);
}

/**
 * Gives a signed-out shopper's cart to the user who just signed in, and
 * returns the user's cart. When the user already has an open cart the lines
 * are merged into it: quantities of the same variant are added and limited
 * to what is available, and one cart remains. A token that names no open
 * signed-out cart changes nothing.
 *
 * @server
 */
export function claimCart(token: string | null, userId: string): Cart {
  return db.tx(() => {
    const named = openCartOfToken(token, null);

    if (!named) {
      return readCart(null, userId);
    }

    const own = openCartOfUser(userId);

    if (!own) {
      db.query`
        update storeCart.carts
        set userId = ${userId}
        where id = ${named.id}
      `;

      return shownCart(named.id);
    }

    mergeInto(named.id, own.id);

    return shownCart(own.id);
  });
}

/**
 * Marks a cart ordered. The app calls it when an order is placed from the
 * cart. The next readCart for the cart's token or user returns an empty
 * cart, and the next addLine starts a new one. A cart that was already
 * ordered is left as it is.
 *
 * @server
 */
export function markOrdered(cartId: string, at?: Date): void {
  db.query`
    update storeCart.carts
    set
      status = 'ordered',
      orderedAt = coalesce(${at ?? null}::timestamptz, now())
    where
      id = ${cartId}
      and status = 'open'
  `;
}

/*
 * The time zone of the app server's clock, such as "America/Los_Angeles".
 * The day of a cart is its calendar day there, which is the day the app
 * calls today, and not the UTC day.
 */
function serverZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The carts made on each day from fromDay to toDay, both included, and how
 * many of them were ordered since. A day is a calendar day on the app
 * server's clock, written as "2026-12-01", and a day with no cart has no
 * row. It asks the authorize hook for `StoreCartAction.Read`.
 *
 * @server
 */
export function cartFacts(fromDay: string, toDay: string): CartFact[] {
  authorize(StoreCartAction.Read);

  const from = checkDay(fromDay, "fromDay");
  const to = checkDay(toDay, "toDay");
  const zone = serverZone();

  return db.query<CartFact>`
    select
      to_char(createdAt at time zone ${zone}, 'YYYY-MM-DD') as day,
      count(*)::integer as carts,
      (count(*) filter (where status = 'ordered'))::integer as ordered
    from storeCart.carts
    where
      createdAt >= ${from}::date::timestamp at time zone ${zone}
      and createdAt < (${to}::date + 1)::timestamp at time zone ${zone}
    group by 1
    order by 1
  `.all();
}

/**
 * Writes a cart of the past and returns its id, so a seed can write months
 * of history. The cart is made at `createdAt`, and with an `orderedAt` it
 * is marked ordered at that time.
 *
 * @server
 */
export function seedCart(input: SeedCart): string {
  for (const line of input.lines) {
    checkVariantId(line.variantId);
    checkQuantity(line.quantity, 1);
  }

  return db.tx(() => {
    const cartId = db.query<{ id: string }>`
      insert into storeCart.carts (
        userId,
        createdAt,
        updatedAt
      ) values (
        ${input.userId ?? null},
        ${input.createdAt},
        ${input.createdAt}
      )
      returning id
    `.firstOrThrow("the cart was not made").id;

    for (const line of input.lines) {
      db.query`
        insert into storeCart.lines (
          cartId,
          variantId,
          quantity,
          createdAt,
          updatedAt
        ) values (
          ${cartId},
          ${line.variantId},
          ${line.quantity},
          ${input.createdAt},
          ${input.createdAt}
        )
      `;
    }

    if (input.orderedAt) {
      markOrdered(cartId, input.orderedAt);
    }

    return cartId;
  });
}
