import { Request } from "@elements/app";
import { authorize, currentUserId, storeCartOptions } from "./configure";
import { Cart, StoreCartAction } from "./models";
import { addLine, readCart, removeLine, setQuantity } from "./services";
import { tokenOf } from "./tokens";

/**
 * The cart of the shopper who sent a request: the token in its cookie, and
 * the signed-in user from the `currentUserId` hook. An app's layout calls it
 * to give the cart to the drawer in its header.
 *
 * @server
 */
export function cartOf(req: Request): Cart {
  authorize(StoreCartAction.Shop);

  return readCart(tokenOf(req), currentUserId());
}

/**
 * The name of the cookie the browser keeps the cart token in.
 *
 * @rpc
 */
export function cartCookie(): string {
  authorize(StoreCartAction.Shop);

  return storeCartOptions().cookie;
}

/**
 * The shopper's cart, for a token the browser read from its cookie.
 *
 * @rpc
 */
export function cartRead(token: string | null): Cart {
  authorize(StoreCartAction.Shop);

  return readCart(token, currentUserId());
}

/**
 * Adds a quantity of a variant to the shopper's cart.
 *
 * @rpc
 */
export function cartAdd(token: string | null, variantId: string, quantity: number): Cart {
  authorize(StoreCartAction.Shop);

  return addLine(token, variantId, quantity, currentUserId());
}

/**
 * Sets the quantity of a line of the shopper's cart. 0 removes it.
 *
 * @rpc
 */
export function cartSetQuantity(token: string | null, variantId: string, quantity: number): Cart {
  authorize(StoreCartAction.Shop);

  return setQuantity(token, variantId, quantity, currentUserId());
}

/**
 * Removes a line from the shopper's cart.
 *
 * @rpc
 */
export function cartRemove(token: string | null, variantId: string): Cart {
  authorize(StoreCartAction.Shop);

  return removeLine(token, variantId, currentUserId());
}
