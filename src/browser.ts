import {
  CART_ADD,
  CART_CHANGED,
  Cart,
  CartAdd,
  CartChange,
  cookieValue,
  mergeCart,
} from "./models";
import { cartAdd, cartCookie, cartRead, cartRemove, cartSetQuantity } from "./rpc";

/* How long the browser keeps the cart token: 30 days, in seconds. */
const MAX_AGE = 60 * 60 * 24 * 30;

/* The name of the cookie that holds the token, once a cart or the server has said it. */
let cookieName = "";

/* The number of the last change sent, so an older answer never replaces a newer one. */
let sent = 0;

/* The cookie's name: from a cart a template was given, or else asked of the server once. */
function nameOfCookie(): string {
  if (cookieName === "") {
    cookieName = cartCookie();
  }

  return cookieName;
}

/**
 * The cart token in the browser's cookie, or null. An app passes it to an
 * `@rpc` function of its own that needs the shopper's cart, such as the
 * checkout's.
 */
export function cartToken(): string | null {
  return cookieValue(document.cookie, nameOfCookie());
}

/* Writes the cart's token to the cookie for 30 days, or removes the cookie with no cart. */
function keepToken(cart: Cart): void {
  const name = cart.cookie ?? nameOfCookie();
  const secure = window.location.protocol === "https:" ? "; Secure" : "";

  if (cart.token === null) {
    document.cookie = `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;

    return;
  }

  document.cookie = `${name}=${cart.token}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure}`;
}

/*
 * Keeps the token of a cart the server returned and tells the page: the
 * drawer, the count and the cart page each listen on window.
 */
function publish(cart: Cart, open: boolean): void {
  const detail: CartChange = { cart, open };

  keepToken(cart);
  window.dispatchEvent(new CustomEvent<CartChange>(CART_CHANGED, { detail }));
}

/**
 * Adds a quantity of a variant to the shopper's cart, keeps the cart's
 * token in the cookie, and sends `store-cart:changed` on window with
 * `{ cart, open: true }`, which opens the drawer. It throws the server's
 * ValidationError when the variant is sold out.
 */
export function addToCart(variantId: string, quantity: number): void {
  sent += 1;

  const mine = sent;
  const cart = cartAdd(cartToken(), variantId, quantity);

  if (mine === sent) {
    publish(cart, true);
  }
}

/* The promise of an add, for a sender that waits for it. */
async function adding(variantId: string, quantity: number): Promise<void> {
  addToCart(variantId, quantity);
}

/**
 * Adds a line for every `store-cart:add` event on window, so a page of
 * another package can add to the cart without importing this one. The
 * promise of the add goes to the event's `waitUntil` when it has one, and
 * the sender then shows the result. With no `waitUntil`, `failed` is called
 * with the error of an add that was refused. It returns the function that
 * stops listening.
 */
export function watchAdds(failed: (err: unknown) => void): () => void {
  const listener = (event: Event): void => {
    const add = (event as CustomEvent<CartAdd>).detail;
    const done = adding(add.variantId, add.quantity);

    if (add.waitUntil) {
      add.waitUntil(done);
      done.catch(() => {});

      return;
    }

    done.catch(failed);
  };

  window.addEventListener(CART_ADD, listener);

  return () => window.removeEventListener(CART_ADD, listener);
}

/**
 * Sets the quantity of a line of the shopper's cart and sends
 * `store-cart:changed` with `{ cart, open: false }`. 0 removes the line.
 */
export function setCartQuantity(variantId: string, quantity: number): void {
  sent += 1;

  const mine = sent;
  const cart = cartSetQuantity(cartToken(), variantId, quantity);

  if (mine === sent) {
    publish(cart, false);
  }
}

/**
 * Removes a line from the shopper's cart and sends `store-cart:changed`
 * with `{ cart, open: false }`.
 */
export function removeFromCart(variantId: string): void {
  sent += 1;

  const mine = sent;
  const cart = cartRemove(cartToken(), variantId);

  if (mine === sent) {
    publish(cart, false);
  }
}

/**
 * Reads the shopper's cart from the server again and sends
 * `store-cart:changed` with `{ cart, open: false }`. For a page that was
 * rendered without the cart.
 */
export function refreshCart(): void {
  sent += 1;

  const mine = sent;
  const cart = cartRead(cartToken());

  if (mine === sent) {
    publish(cart, false);
  }
}

/**
 * Keeps a cart a template shows in step with every change: on each
 * `store-cart:changed` event the new cart is copied into it, and `changed`
 * is called with the event's detail. It returns the function that stops
 * listening. A template calls it in `oninit` and the returned function in
 * `onremove`.
 */
export function watchCart(cart: Cart, changed?: (change: CartChange) => void): () => void {
  if (cart.cookie) {
    cookieName = cart.cookie;
  }

  const listener = (event: Event): void => {
    const change = (event as CustomEvent<CartChange>).detail;

    mergeCart(cart, change.cart);

    if (changed) {
      changed(change);
    }
  };

  window.addEventListener(CART_CHANGED, listener);

  return () => window.removeEventListener(CART_CHANGED, listener);
}
