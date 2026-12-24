import { Request, Response } from "@elements/app";
import { authorize, currentUserId, storeCartOptions } from "../../configure";
import { Cart, StoreCartAction } from "../../models";
import { readCart } from "../../services";
import { tokenOf } from "../../tokens";

/**
 * The links the cart page takes from the app: the checkout page, where the
 * Checkout button goes, and the shop, where "Continue shopping" goes. A
 * line's link to its product is the `href` the app's resolveLines hook
 * answered. Each is null in an app that has no such page: the page then
 * draws no Checkout button, or no "Continue shopping".
 */
export interface CartLinks {
  checkout: string | null;
  shop: string | null;
}

/** What the cart page shows. */
export interface CartData {
  title: string;
  currency: string;
  cart: Cart;
}

/**
 * Loads the shopper's cart: the token in the request's cookie, and the
 * signed-in user from the `currentUserId` hook. It has a route's signature,
 * so it can call redirect(), throw a not-found error, or set a status,
 * cookie or header.
 *
 * @server
 */
export default function load(req: Request, res: Response): CartData {
  authorize(StoreCartAction.Shop);

  const options = storeCartOptions();

  return {
    title: "Your Cart",
    currency: options.currency,
    cart: readCart(tokenOf(req), currentUserId()),
  };
}
