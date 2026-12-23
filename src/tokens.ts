import { Request } from "@elements/app";
import { createHmac, timingSafeEqual } from "#crypto";
import { storeCartOptions, tokenSecret } from "./configure";
import { cookieValue } from "./models";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/* The HMAC-SHA256 of a cart id with the app's secret, in base64url. */
function signature(cartId: string): string {
  return createHmac("sha256", tokenSecret()).update(cartId.toLowerCase()).digest("base64url");
}

/**
 * The token a browser keeps for a cart: the cart's id, a dot, and the
 * HMAC-SHA256 of the id with the `secret` option. It throws while the app
 * has passed no secret.
 *
 * @server
 */
export function signToken(cartId: string): string {
  return `${cartId}.${signature(cartId)}`;
}

/**
 * The cart id a token names, or null when the token is missing or was not
 * made by `signToken` with the app's secret. The signatures are compared in
 * constant time.
 *
 * @server
 */
export function cartIdOf(token: string | null | undefined): string | null {
  if (typeof token !== "string") {
    return null;
  }

  const dot = token.indexOf(".");
  const id = token.slice(0, dot);

  if (dot === -1 || !ID.test(id)) {
    return null;
  }

  const sent = Buffer.from(token.slice(dot + 1));
  const expected = Buffer.from(signature(id));

  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    return null;
  }

  return id.toLowerCase();
}

/**
 * The cart token in a request's Cookie header, or null when the request has
 * none or its signature is wrong. A page's load reads the shopper's cart
 * with it.
 *
 * @server
 */
export function tokenOf(req: Request): string | null {
  const header = req.headers?.cookie;

  if (typeof header !== "string") {
    return null;
  }

  const token = cookieValue(header, storeCartOptions().cookie);

  if (cartIdOf(token) === null) {
    return null;
  }

  return token;
}
