# @elements/store-cart

A shopper's cart for a store: carts for signed-in and signed-out shoppers,
a cart page, and a drawer with the cart button for the site header. The
package stores a variant id and a quantity for each line. The app's
`resolveLines` hook returns each variant's title, price, photo and available
quantity. The package calls the hook every time it reads a cart, so a line
shows the current title, price and stock.

The package needs no other package, and it needs `resolveLines`. Hooks below
shows the hook for an app with `@elements/store-catalog` and
`@elements/store-inventory`, and what to write with neither.

## Integration

### Install

```bash Terminal
elements install @elements/store-cart
```

### Config Keys

```jsoc config.jsoc
storeCart: {
  secret: env("CART_SECRET", "development-cart-secret"),
},
```

`secret` signs the cart's token. In development, where `CART_SECRET` is not
set, `secret` is the second argument of `env()`. Production sets
`CART_SECRET` to a long random string. The other
keys have working defaults, listed under Configuration.

### Setup

```ts setup/packages.ts
import config from "#config";
import * as storeCart from "@elements/store-cart";
import { resolveLines } from "#app/shared/cart-lines";

storeCart.configure(config.storeCart, {
  authorize: () => true,
  resolveLines,
});
```

`authorize` returns `true` to allow an action, and `() => true` allows every
visitor. An app with sign-in keeps `StoreCartAction.Shop` open to signed-out
shoppers and checks the other action:
`(action) => action === StoreCartAction.Shop || session.isLoggedIn()`.
`app/shared/cart-lines.ts` is under Hooks.

### Routes

The cart page works by itself.

```ts index.ts
import cart from "#app/pages/cart";

app.route("/cart", cart);
```

```ts app/pages/cart/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-cart/pages/cart";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res) });
}
```

```ehtml app/pages/cart/template.ehtml
import "#app/shared/styles/page.css";
import type { CartData } from "@elements/store-cart/pages/cart";
import { Cart } from "@elements/store-cart/pages/cart/template";

<html lang="en" (data: CartData)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <Cart {data} links={{ checkout: null, shop: null }} />
  </body>
</html>
```

`checkout` is the path of the app's checkout page, which
`@elements/store-orders` has, and `shop` is the path of the page a shopper
goes back to, such as the catalog's `collection` or `search` page. With
`null` the page draws no Checkout button and no "Continue shopping".

### Menu

| Path | Label | Icon |
|---|---|---|
| `/cart` | Your Cart | `shopping-bag` |

An app that places `<CartDrawer>` adds no menu entry for the cart. The
drawer's cart button shows the count of items and opens the drawer, and the
drawer's "View cart" link goes to `/cart`.

### Hooks

**`@elements/store-catalog` and `@elements/store-inventory`, through
`resolveLines`.** The catalog has each variant's title, price and photo, and
the inventory has how many can be bought:

```ts app/shared/cart-lines.ts
import type { ResolvedLine } from "@elements/store-cart/models";
import * as storeCatalog from "@elements/store-catalog";
import * as storeInventory from "@elements/store-inventory";

export function resolveLines(variantIds: string[]): ResolvedLine[] {
  const variants = storeCatalog.variantsById(variantIds).filter((variant) => variant.active);
  const available = storeInventory.available(variantIds);

  return variants.map((variant) => {
    return {
      variantId: variant.variantId,
      title: variant.productTitle,
      variantTitle: variant.variantTitle,
      href: `/products/${variant.handle}`,
      photoUrl: variant.photoId ? `/photos/${variant.photoId}?v=${variant.photoVersion}` : null,
      photoWidth: variant.photoWidth,
      photoHeight: variant.photoHeight,
      photoAlt: variant.photoAlt ?? variant.productTitle,
      unitPriceCents: variant.priceCents,
      compareAtCents: variant.compareAtCents,
      available: available[variant.variantId] ?? 0,
      sku: variant.sku,
      weightGrams: variant.weightGrams,
    };
  });
}
```

`href` and `photoUrl` are the app's own routes of the product page and the
photo router. With no inventory package, remove the `storeInventory` import
and the `const available` line, and set `available` to the most of one
variant a cart may hold, such as `available: 100`. With
no catalog package, return the same fields from the app's own products,
with `href: null` when the app has no product page.

**`@elements/store-catalog`, through the add button's event.** The catalog's
product page dispatches `store-catalog:add`. This wrapper of the product
page places the drawer and sends the event on as `store-cart:add`, and the
drawer adds the line to the cart:

```ts index.ts
import product from "#app/pages/product";

app.route("/products/:handle", product);
```

```ts app/pages/product/index.ts
import { Request, Response } from "@elements/app";
import * as storeCart from "@elements/store-cart";
import load from "@elements/store-catalog/pages/product";
import html from "./template";

export default function route(req: Request, res: Response) {
  return new html({ data: load(req, res), cart: storeCart.cartOf(req) });
}
```

```ehtml app/pages/product/template.ehtml
import "#app/shared/styles/page.css";
import type { Cart } from "@elements/store-cart/models";
import { CartDrawer } from "@elements/store-cart/templates/cart-drawer";
import type { AddDetail } from "@elements/store-catalog/models";
import type { ProductData } from "@elements/store-catalog/pages/product";
import { Product } from "@elements/store-catalog/pages/product/template";

function onAdd(event: CustomEvent<AddDetail>): void {
  window.dispatchEvent(new CustomEvent("store-cart:add", { detail: event.detail }));
}

<html lang="en" (
  data: ProductData,
  cart: Cart,
)>
  <head>
    <title>{data.title}</title>
  </head>
  <body>
    <CartDrawer {cart} links={{ cart: "/cart", checkout: null, shop: null }} />
    <div onstore-catalog:add={onAdd}>
      <Product
        {data}
        links={{
          product: (handle) => `/products/${handle}`,
          collection: null,
          photo: (id, version) => `/photos/${id}?v=${version}`,
        }}
      />
    </div>
  </body>
</html>
```

A page of the app's own adds to the cart the same way: it places
`<CartDrawer>` and dispatches `store-cart:add`, as Events shows.

**`@elements/store-orders`, through its `cartLines`, `cartToken` and
`cartLinesOfToken` hooks.** The README of `@elements/store-orders` shows the
three functions and the route that marks a paid order's cart ordered. Its
checkout page's path replaces `checkout: null` on the cart page and on the
drawer.

`elements scaffold show store` describes the store scaffold, which uses this
package in `setup/packages.ts`, `app/pages/cart` and the drawer in
`app/shared/templates/public-layout/index.ehtml`.

## Exports

Server functions of `@elements/store-cart`. `token` is `string | null`, and
`userId` is optional.

| Function | What it does |
|---|---|
| `cartOf(req: Request): Cart` | Asks `authorize` for `Shop`, then reads the cart of the request's cookie and of `currentUserId()`. A wrapper page calls it for the drawer. |
| `tokenOf(req: Request): string \| null` | The verified token in a request's cookie. |
| `signToken(cartId: string): string` | The token of a cart id. |
| `cartIdOf(token: string \| null \| undefined): string \| null` | The cart id of a token, or null when the signature is wrong. |
| `readCart(token, userId?): Cart` | The user's open cart, or else the token's. An empty cart with a null `id` when there is none. |
| `addLine(token, variantId, quantity, userId?): Cart` | Adds a quantity, limited to `available`, and makes the cart when there is none. `variantId` is a UUID. Throws `ValidationError` for a sold out or unknown variant. With a `userId` it writes to the user's cart and merges a signed-out cart the token names. A line in a cart holds no stock: two carts can each have the last unit until an order holds it. |
| `setQuantity(token, variantId, quantity, userId?): Cart` | Sets a line's quantity, limited to `available`. 0 removes the line. |
| `removeLine(token, variantId, userId?): Cart` | Removes a line. |
| `claimCart(token, userId: string): Cart` | Gives the signed-out cart to the user who signed in. When the user has an open cart, the lines are merged into it and the signed-out cart is deleted. The package does not call it: the app calls it after its sign-in. |
| `markOrdered(cartId: string, at?: Date): void` | Marks a cart ordered. The next read for its token or user returns an empty cart. The package does not call it: the app calls it when the cart's order is paid, and until then the cart stays open with its lines. |
| `cartFacts(fromDay: string, toDay: string): CartFact[]` | `{ day, carts, ordered }` for each day with a cart made on it. A day is a calendar day on the app server's clock. Asks `authorize` for `Read`. |
| `seedCart(input: SeedCart): string` | Writes a cart of the past and returns its id. A `SeedCart` is `{ userId?: string \| null; createdAt: Date; orderedAt?: Date \| null; lines: { variantId: string; quantity: number }[] }`. |

```ts
interface Cart {
  id: string | null;      // null while the shopper has no cart
  token: string | null;   // the signed token of the cookie, null with no cart
  lines: CartLine[];
  subtotalCents: number;  // the sum of the lines' amountCents
  count: number;          // the sum of the lines' quantities
  cookie?: string;        // the name of the cookie that holds the token
}

interface CartLine extends ResolvedLine {
  quantity: number;           // what the shopper asked for, limited to available
  requestedQuantity: number;  // what the shopper asked for
  amountCents: number;        // unitPriceCents times quantity
}
```

A line whose variant is sold out has `quantity` 0 and stays in `lines`, so a
checkout leaves out the lines whose `quantity` is 0. The package stores no
price: `unitPriceCents` is what `resolveLines` returned when the cart was
read. A cart has no shipping, tax or discount, and `subtotalCents` is the
only amount.

## Hooks

Every hook may return a promise, and the package waits for it.

| Hook | Type | What it does |
|---|---|---|
| `authorize` | `(action: StoreCartAction) => boolean \| Promise<boolean>` | Returns `true` to allow the action. No hook, `false` and no return value refuse with `ForbiddenError`. An `AuthError` the hook throws is thrown on unchanged. |
| `resolveLines` | `(variantIds: string[]) => ResolvedLine[] \| Promise<ResolvedLine[]>` | Returns one `ResolvedLine` for each variant the store still sells. The example under Integration sets every field of a `ResolvedLine`, and `href`, `photoUrl`, `photoWidth`, `photoHeight` and `compareAtCents` accept `null`. A variant left out is dropped from the cart that is returned. Reading a cart with lines throws when the app passed no hook. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The signed-in user's id, or null. A signed-in shopper's cart belongs to the user id. With no hook every cart is a signed-out shopper's. |

## Events

A page adds to the cart with an event on `window`, so a page of another
package needs no import of this one. `<CartDrawer>` listens on every page
that places it. The names and types are in `@elements/store-cart/models`:
`CART_ADD`, `CartAdd`, `CART_CHANGED`, `CartChange`.

| Event | Sent by | `detail` |
|---|---|---|
| `store-cart:add` | A page with an add button. | `CartAdd`: `{ variantId: string; quantity: number; waitUntil?(promise: Promise<unknown>): void }` |
| `store-cart:changed` | The package, after every add, quantity change and remove. | `CartChange`: `{ cart: Cart; open: boolean }` |

On `store-cart:add` the drawer adds the line, writes the cart's token to
the cookie, and opens. When `detail.waitUntil` is given, the
drawer passes it the promise of the add, which rejects with the server's
error, such as "This item is sold out.". With no `waitUntil` the drawer
opens and shows the error.

```ts
function add(variantId: string, quantity: number): void {
  window.dispatchEvent(new CustomEvent("store-cart:add", { detail: { variantId, quantity } }));
}
```

## Pages

| Folder | Tag | Data type | Links type | `load` reads |
|---|---|---|---|---|
| `pages/cart` | `<Cart>` | `CartData` | `CartLinks` | The `Cookie` header and `currentUserId()` |

| Links type | Members |
|---|---|
| `CartLinks` | `checkout: string \| null`, `shop: string \| null` |
| `CartDrawerLinks` | `cart: string \| null`, `checkout: string \| null`, `shop: string \| null` |

Each member is required, and `null` says that the app has no such page. A
line's photo and title link to the `href` of its `ResolvedLine`, and show
with no link when `href` is null.

## Templates

| Import | Tag | Attributes |
|---|---|---|
| `@elements/store-cart/templates/cart-drawer` | `<CartDrawer>` | `cart: Cart`, `links: CartDrawerLinks`, `currency = "USD"` |
| `@elements/store-cart/templates/cart-line` | `<CartLine>` | `line: CartLine`, `currency = "USD"`, `size: "sm" \| "md" = "md"` |
| `@elements/store-cart/templates/cart-count` | `<CartCount>` | `cart: Cart` |

`<CartDrawer>` renders the cart button with the count where it is written.
The button opens a sheet from the right with the lines, the subtotal, the
Checkout link and a "View cart" link. The template `CartLine` and the type
`CartLine` have one name, so a file that imports both renames the type:
`import type { CartLine as Line }`.

## Configuration

`configure(opts?: StoreCartOptions, hooks?: StoreCartHooks): void`.

| Option | Type | Default | What it sets |
|---|---|---|---|
| `secret` | `string` | `""` | The secret that signs the token. Signing throws while it is empty. |
| `cookie` | `string` | `"cart"` | The name of the cookie that holds the token. |
| `currency` | `string` | `"USD"` | The currency the cart page writes amounts in. |

## Tokens

A signed-out shopper's cart is found by a token in the cookie named by the
`cookie` option. The token is the cart's id, a dot, and the HMAC-SHA256 of
the id made with `secret`. The first add makes the cart, and the package's
browser code writes the token to the cookie (`Path=/; Max-Age=2592000;
SameSite=Lax`). A token with a wrong signature names no cart, and the
shopper gets an empty cart. A cart that belongs to a user is read only when
that user's id is passed, so a request with that token gets an empty cart
after the user signs out.

## Permissions

| `StoreCartAction` | Guards |
|---|---|
| `Shop` | The cart page's `load`, `cartOf`, and the `@rpc` functions `cartRead`, `cartAdd`, `cartSetQuantity`, `cartRemove`, `cartCookie`. |
| `Read` | `cartFacts`. |

## Tables

Schema `storeCart`, one migration.

| Table | Columns |
|---|---|
| `carts` | `id`, `createdAt`, `updatedAt`, `userId` (the app's user id, null for a signed-out shopper, no foreign key), `status`, `orderedAt` |
| `lines` | `id`, `createdAt`, `updatedAt`, `cartId` (foreign key, deleted with its cart), `variantId` (a UUID, the id of a variant of another package, no foreign key), `quantity` |

The database refuses a quantity below 1, a variant twice in one cart, a
second open cart for one user, an ordered cart with no `orderedAt`, an
`orderedAt` before `createdAt`, any change to the lines of an ordered cart,
and an ordered cart that is opened again or moved to another user.

## Enums

| Postgres type | TypeScript enum | Values |
|---|---|---|
| `storeCart.cartStatus` | `CartStatus` | `open`, `ordered` |
