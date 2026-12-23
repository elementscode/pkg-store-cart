# @elements/store-cart

A shopper's cart for a store: two tables, a signed token for a signed-out
shopper, server functions, a drawer for the site header and a cart page. The
package stores a variant id and a quantity for each line and nothing else.
The app passes a `resolveLines` function, and the cart calls it each time it
is read, so a line shows the title, photo, price and stock the catalog has
now. The package imports no other catalog package.

## Tables

Schema `storeCart`, one migration.

| Table | Columns |
|---|---|
| `carts` | `id`, `createdAt`, `updatedAt`, `userId` (the app's user id, null for a signed-out shopper, no foreign key), `status` (`storeCart.cartStatus`), `orderedAt` |
| `lines` | `id`, `createdAt`, `updatedAt`, `cartId` (foreign key, deleted with its cart), `variantId` (the catalog's variant id, no foreign key), `quantity` |

The enum `storeCart.cartStatus` has `open` and `ordered`. In TypeScript it is
`CartStatus.Open` and `CartStatus.Ordered`.

The database refuses: a quantity below 1, a variant twice in one cart, a
second open cart for one user, an ordered cart with no `orderedAt`, an
`orderedAt` before `createdAt`, any change to the lines of an ordered cart,
and an ordered cart that is opened again or moved to another user.

## The Cart Token

A websocket call cannot set a cookie, so the browser holds the token. The
token is the cart's id, a dot, and the HMAC-SHA256 of the id made with the
`secret` option. `addLine` with no token makes the cart and returns the
token, and the package's browser code writes the token to the cookie named by
the `cookie` option (`Path=/; Max-Age=2592000; SameSite=Lax`). A page's
`load` reads the token from the request's `Cookie` header. A token with a
wrong signature is treated as no cart.

A cart that belongs to a user is read only when that user's id is passed, so
the token of a user's cart shows nothing after the user signs out.

## Configure

```ts
// setup/packages.ts
import * as storeCart from "@elements/store-cart";

storeCart.configure(config.storeCart, {
  authorize: (action) => {
    switch (action) {
      case storeCart.StoreCartAction.Shop:
        return true;

      case storeCart.StoreCartAction.Read:
        return isStaff();
    }
  },
  resolveLines,
  currentUserId: () => (session.isLoggedIn() ? session.userId() : null),
});
```

Options, from the app's `config.jsoc`:

| Option | Type | Default | What it sets |
|---|---|---|---|
| `path` | `string` | `"/cart"` | Where the app routes the cart page. |
| `checkoutPath` | `string` | `"/checkout"` | Where the Checkout buttons go. |
| `shopPath` | `string` | `"/"` | Where "Continue shopping" goes. |
| `cookie` | `string` | `"cart"` | The name of the cookie that holds the token. |
| `secret` | `string` | `""` | The secret that signs the token. Signing throws while it is empty. |
| `currency` | `string` | `"USD"` | The currency the cart page writes amounts in. |

Hooks. Each may return a promise, and the package waits for it. The package
calls each hook in one function, and that function is an `Async` function
behind a `@redirect` build tag: `authorize` runs `authorizeAsync`,
`resolveLines` runs `resolveLinesAsync` and `currentUserId` runs
`currentUserIdAsync`. The build awaits every call, up to the route.

| Hook | Type | What it does |
|---|---|---|
| `authorize` | `(action: StoreCartAction) => boolean \| Promise<boolean>` | Returns `true` to allow the action. No hook, `false`, or a function that returns nothing refuses with `ForbiddenError`. The package never allows an action on its own, so a store returns `true` for `Shop` to let a signed-out shopper use the cart. An `AuthError` the hook throws is thrown on unchanged. |
| `resolveLines` | `(variantIds: string[]) => ResolvedLine[] \| Promise<ResolvedLine[]>` | Returns one `ResolvedLine` for each variant the store still sells: `{ variantId, title, variantTitle, href, photoUrl, photoWidth, photoHeight, photoAlt, unitPriceCents, compareAtCents, available, sku, weightGrams }`. A variant left out is dropped from the cart that is returned. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The signed-in user's id, or null. The `@rpc` functions and the page call it, so a user id never comes from the browser. |

| `StoreCartAction` | Guards |
|---|---|
| `Shop` | The cart page's `load`, `cartOf`, and the `@rpc` functions `cartRead`, `cartAdd`, `cartSetQuantity`, `cartRemove`, `cartCookie`. |
| `Read` | `cartFacts`. |

## Types

```ts
interface Cart {
  id: string | null;
  token: string | null;
  lines: CartLine[];
  subtotalCents: number;
  count: number;
  cookie?: string;
}
```

A `CartLine` is a `ResolvedLine` with `quantity`, `requestedQuantity` and
`amountCents`. `quantity` is what the shopper asked for, limited to
`available`. `requestedQuantity` is what the shopper asked for. A line whose
variant is sold out has `quantity` 0 and stays in `lines` so the shopper sees
it, so a checkout skips the lines whose `quantity` is 0. `cookie` is the name
of the token's cookie. Every cart the package returns has it.

## Server Functions

All carry the `@server` build tag and are exported from `@elements/store-cart`.

| Function | What it does |
|---|---|
| `tokenOf(req: Request): string \| null` | The verified token in a request's cookie. |
| `signToken(cartId: string): string` | The token of a cart id. |
| `cartIdOf(token: string \| null \| undefined): string \| null` | The cart id of a token, or null when the signature is wrong. |
| `readCart(token: string \| null, userId?: string \| null): Cart` | The user's open cart, or else the token's. An empty cart with a null `id` when there is none. |
| `addLine(token, variantId, quantity, userId?): Cart` | Adds a quantity, limited to `available`. Makes the cart when there is none. Throws `ValidationError` for a sold out or unknown variant. With a `userId` it writes to the user's cart and merges a signed-out cart the token names. |
| `setQuantity(token, variantId, quantity, userId?): Cart` | Sets a line's quantity, limited to `available`. 0 removes the line. |
| `removeLine(token, variantId, userId?): Cart` | Removes a line. |
| `claimCart(token: string \| null, userId: string): Cart` | Gives the signed-out cart to the user. When the user has an open cart, the lines are merged into it, quantities are added and limited to `available`, and the signed-out cart is deleted. |
| `markOrdered(cartId: string, at?: Date): void` | Marks a cart ordered. The next read for its token or user returns an empty cart. |
| `cartFacts(fromDay: string, toDay: string): CartFact[]` | `{ day, carts, ordered }` for each UTC day with a cart made on it. Asks `authorize` for `Read`. |
| `seedCart(input: SeedCart): string` | Writes a cart made at `createdAt` with its lines, ordered at `orderedAt` when given. Returns its id. |
| `cartOf(req: Request): Cart` | Asks `authorize` for `Shop`, then reads the cart of the request's cookie and of `currentUserId()`. An app's layout calls it for the drawer. |

## Window Events

A page talks to the cart through two events on `window`, so a page of
another package adds to the cart without importing this one. The package
exports no browser functions. `<CartDrawer>` listens, so the events work on
every page whose layout has the drawer.

| Event | Sent by | `detail` |
|---|---|---|
| `store-cart:add` | A page with an add button. | `CartAdd`: `{ variantId: string; quantity: number; waitUntil?(promise: Promise<unknown>): void }` |
| `store-cart:changed` | The package, after every change of the cart. | `CartChange`: `{ cart: Cart; open: boolean }` |

On `store-cart:add` the drawer adds the quantity of the variant to the
shopper's cart, writes the token to the cookie when the cart is new, and
opens. When `detail.waitUntil` is given, the drawer passes it the promise of
the add. The promise resolves when the line is in the cart and rejects with
the server's error, such as "This item is sold out.", so the sender shows
"Adding" until it settles and the error when it rejects. With no `waitUntil`
the drawer opens and shows the error itself.

```ts
// A product page's add button
function add(variantId: string, quantity: number, state: { busy: boolean; error: string }): void {
  const detail = {
    variantId,
    quantity,
    waitUntil(done: Promise<unknown>): void {
      state.busy = true;
      state.error = "";

      done
        .catch((err: Error) => {
          state.error = err.message;
        })
        .finally(() => {
          state.busy = false;
        });
    },
  };

  window.dispatchEvent(new CustomEvent("store-cart:add", { detail }));
}
```

The names and types are in `@elements/store-cart/models`: `CART_ADD`,
`CartAdd`, `CART_CHANGED`, `CartChange`.

`store-cart:changed` follows every add, quantity change and remove. The
drawer, the count and the cart page each copy the new cart into the one they
show. `open` is true after an add, which opens the drawer.

## Templates

| Import | Tag | Attributes |
|---|---|---|
| `@elements/store-cart/templates/cart-drawer` | `<CartDrawer>` | `cart: Cart`, `path = "/cart"`, `checkoutPath = "/checkout"`, `shopPath = "/"`, `currency = "USD"` |
| `@elements/store-cart/templates/cart-line` | `<CartLine>` | `line: CartLine`, `currency = "USD"`, `size: "sm" \| "md" = "md"` |
| `@elements/store-cart/templates/cart-count` | `<CartCount>` | `cart: Cart` |

`<CartDrawer>` renders the header button, with the bag and the count, at the
place it is written. The button opens an `@elements/ui` Sheet from the right
with the lines, the subtotal, the Checkout link and a "View cart" link. The
drawer also opens on a `store-cart:changed` event whose `open` is true, and
it adds a line for every `store-cart:add` event. The bag is the
`shopping-bag` icon of `@elements/ui`.

```ts
// app/shared/shell.ts
import { cartOf } from "@elements/store-cart";

export function shellFor(req: Request): Shell {
  return { cart: cartOf(req) };
}
```

```ehtml
// app/shared/templates/site-layout/index.ehtml
import { CartDrawer } from "@elements/store-cart/templates/cart-drawer";

<header class="site-header">
  <a href="/">Store</a>
  <CartDrawer cart={shell.cart} path="/cart" checkoutPath="/checkout" shopPath="/" currency="USD" />
</header>
```

The template `CartLine` and the type `CartLine` have one name. A file that
imports both renames the type: `import type { CartLine as Line }`.

## Pages

| Folder | Tag | Data type | Route | Menu label | Icon | What `load` reads |
|---|---|---|---|---|---|---|
| `pages/cart` | `<Cart>` | `CartData` | `/cart` | Bag | `shopping-bag` | The `Cookie` header and `currentUserId()`. Asks `authorize` for `Shop`. |

```ts
// app/pages/cart/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-cart/pages/cart";
import { shellFor } from "#app/shared/shell";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({
    shell: shellFor(req),
    data: load(req, res),
  });
}
```

```ehtml
// app/pages/cart/template.ehtml
import type { CartData } from "@elements/store-cart/pages/cart";
import { Cart } from "@elements/store-cart/pages/cart/template";

<SiteLayout {shell}>
  <Cart {data} />
</SiteLayout>
```

## Wiring the Other Packages

- The product page's add button: the app's product page sends `store-cart:add` on `window` with the variant and the quantity. See Window Events.
- After sign-in: `claimCart(tokenOf(req), userId)`.
- When an order is placed from a cart: `markOrdered(cart.id, at)`.
- Metrics: pass `cartFacts` as the `carts` hook.
