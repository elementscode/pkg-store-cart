import { Request, Response } from "@elements/app";
import { authorize, currentUserId, storeCartOptions } from "../../configure";
import { Cart, StoreCartAction } from "../../models";
import { readCart } from "../../services";
import { tokenOf } from "../../tokens";

/** What the cart page shows. */
export interface CartData {
  title: string;

  /** Where the app routes this page. */
  path: string;

  /** Where the Checkout button goes. */
  checkoutPath: string;

  /** Where "Continue shopping" goes. */
  shopPath: string;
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
    title: "Your bag",
    path: options.path,
    checkoutPath: options.checkoutPath,
    shopPath: options.shopPath,
    currency: options.currency,
    cart: readCart(tokenOf(req), currentUserId()),
  };
}
