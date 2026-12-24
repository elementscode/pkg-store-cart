import { AuthError, ForbiddenError, session } from "@elements/app";
import { ResolvedLine, StoreCartAction } from "./models";

/**
 * Plain values from the app's config.jsoc, passed as `config.storeCart`.
 */
export interface StoreCartOptions {
  /** The name of the cookie the browser keeps a signed-out shopper's cart token in. */
  cookie?: string;

  /**
   * The secret that signs a cart's token. Nobody without it can make the
   * token of another shopper's cart. Keep it in the app's environment.
   */
  secret?: string;

  /** The currency every amount is written in. */
  currency?: string;
}

/** Functions the app passes to the cart. Each may be async and is waited for. */
export interface StoreCartHooks {
  /**
   * Decides whether the current session may take an action. It is given
   * the action and returns true to allow it. Any other answer refuses: no
   * hook, false, or a function that returns nothing. Every page load and
   * every `@rpc` function calls it first. A store returns true for
   * `StoreCartAction.Shop` so a signed-out shopper can use the cart. The
   * hook may throw an AuthError to send a signed-out person to sign in.
   */
  authorize?: (action: StoreCartAction) => boolean | Promise<boolean>;

  /**
   * Says what each variant is now: its title, photo, price and how many can
   * be bought. The cart stores only variant ids and quantities and calls
   * this each time it is read. The hook is the app's code, so `href`, the
   * address of the product's page, and `photoUrl` are built there from the
   * app's own routes. A variant left out of the answer is no
   * longer sold, and its line is dropped.
   */
  resolveLines?: (variantIds: string[]) => ResolvedLine[] | Promise<ResolvedLine[]>;

  /**
   * The id of the signed-in user, or null for a signed-out shopper. The
   * `@rpc` functions and the page call it, so a user's id never comes from
   * the browser.
   */
  currentUserId?: () => string | null | Promise<string | null>;
}

const DEFAULTS: Required<StoreCartOptions> = {
  cookie: "cart",
  secret: "",
  currency: "USD",
};

/*
 * The actions a person who is not signed in may be allowed by the app's
 * hook. Shop is the one: a shopper with no account has a cart, which the
 * signed token in their cookie names, so the cart page and the cart's
 * `@rpc` functions answer them. The hook is still asked. Read is the
 * merchant's, and the package refuses it with nobody signed in before the
 * hook is asked.
 */
const PUBLIC_ACTIONS: StoreCartAction[] = [StoreCartAction.Shop];

let options: Required<StoreCartOptions> = DEFAULTS;

let hooks: StoreCartHooks = {};

/**
 * Sets the options and hooks. Call it in the app's setup/packages.ts, which
 * the web server, the job worker and tests all run.
 *
 * @server
 */
export function configure(opts?: StoreCartOptions, fns?: StoreCartHooks): void {
  options = { ...DEFAULTS, ...opts };
  hooks = { ...fns };
}

/** @server */
export function storeCartOptions(): Required<StoreCartOptions> {
  return options;
}

/**
 * The secret that signs cart tokens. It throws while the app has passed
 * none, so a token is never signed with an empty secret.
 *
 * @server
 */
export function tokenSecret(): string {
  if (typeof options.secret !== "string" || options.secret.trim() === "") {
    throw new Error(
      "@elements/store-cart: pass a secret option to storeCart.configure() to sign cart tokens.",
    );
  }

  return options.secret;
}

/**
 * Throws ForbiddenError unless the app's `authorize` hook returns true for
 * the action. With nobody signed in, Read throws an AuthError and the
 * hook is not asked. The hook's answer is waited for, so a hook that reads the
 * user's roles from the database refuses before anything is loaded or
 * written. An error the hook throws, such as an AuthError, is thrown on
 * unchanged. The build sends each call to authorizeAsync and awaits it.
 *
 * @server
 * @redirect to=authorizeAsync
 */
export function authorize(action: StoreCartAction): void {
  throw new Error("@elements/store-cart: authorize() is called through authorizeAsync().");
}

/** @server */
export async function authorizeAsync(action: StoreCartAction): Promise<void> {
  // Nobody is signed in: the package refuses with the error a missing
  // sign-in gives, so an app's sign-in redirect answers it, and the hook is
  // not asked.
  if (!PUBLIC_ACTIONS.includes(action) && !session.isLoggedIn()) {
    throw new AuthError();
  }

  if (!hooks.authorize) {
    throw new ForbiddenError(
      "@elements/store-cart: pass an authorize function to storeCart.configure() to allow access.",
    );
  }

  if ((await hooks.authorize(action)) !== true) {
    throw new ForbiddenError();
  }
}

/**
 * What the app says each variant is now, from its `resolveLines` hook. The
 * build sends each call to resolveLinesAsync and awaits it.
 *
 * @server
 * @redirect to=resolveLinesAsync
 */
export function resolveLines(variantIds: string[]): ResolvedLine[] {
  throw new Error("@elements/store-cart: resolveLines() is called through resolveLinesAsync().");
}

/** @server */
export async function resolveLinesAsync(variantIds: string[]): Promise<ResolvedLine[]> {
  if (variantIds.length === 0) {
    return [];
  }

  if (!hooks.resolveLines) {
    throw new Error("@elements/store-cart: pass a resolveLines function to storeCart.configure().");
  }

  return await hooks.resolveLines(variantIds);
}

/**
 * The id of the signed-in user from the app's `currentUserId` hook, or null
 * for a signed-out shopper and when the app passed no hook. The build sends
 * each call to currentUserIdAsync and awaits it.
 *
 * @server
 * @redirect to=currentUserIdAsync
 */
export function currentUserId(): string | null {
  throw new Error("@elements/store-cart: currentUserId() is called through currentUserIdAsync().");
}

/** @server */
export async function currentUserIdAsync(): Promise<string | null> {
  if (!hooks.currentUserId) {
    return null;
  }

  return await hooks.currentUserId();
}
