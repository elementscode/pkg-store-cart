![The cart page of a cookware store: three products with their photos, options, quantities and prices, the subtotal and a Checkout button.](.github/store-cart.png)

# @elements/store-cart

A shopper's cart for a store: carts for signed-in and signed-out shoppers,
a cart page, and a drawer with the cart button for the site header. The
package stores a variant id and a quantity for each line, and the app's
`resolveLines` hook returns each variant's title, price, photo and stock.

Install [Elements](https://elements.dev), then add this package to your app:

```bash Terminal
elements install @elements/store-cart
```

Or tell your agent to add `@elements/store-cart` to your app.

## Integration

### Install

```bash Terminal
elements install @elements/store-cart
```

### Config Keys

```jsoc config.jsoc
storeCart: {
  secret: env!("CART_SECRET"),
},
```

```text config/env/development.env
CART_SECRET=development-only-cart-secret
```

`secret` signs the cart's token. A deploy must set `CART_SECRET`, to a long
random value, or the build fails. The other keys have defaults: see Configuration.

### Setup

```ts setup/packages.ts
import config from "#config";
import * as auth from "@elements/auth";
import * as storeCart from "@elements/store-cart";
import { StoreCartAction } from "@elements/store-cart/models";
import { resolveLines } from "#app/shared/cart-lines";

storeCart.configure(config.storeCart, {
  authorize: (action) => {
    switch (action) {
      case StoreCartAction.Shop:
        return true;

      case StoreCartAction.Read:
        auth.requireRoles(["staff"]);

        return true;

      default:
        return false;
    }
  },
  resolveLines,
});
```

`authorize` and `resolveLines`, which is under Hooks, are required. `Shop`
is a shopper's own cart, which this hook opens to a shopper with no
account. `Read` is `cartFacts`, which needs a user who holds the `staff`
role, and the package refuses it for a person who is not signed in before
it asks the hook.

### Routes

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
import "./style.css";
import type { CartData } from "@elements/store-cart/pages/cart";
import { Cart } from "@elements/store-cart/pages/cart/template";

<html lang="en" (data: CartData)>
  <head><title>{data.title}</title></head>
  <body>
    <Cart {data} links={{ checkout: null, shop: null }} />
  </body>
</html>
```

```css app/pages/cart/style.css
@import "#app/shared/styles/page.css";
```

`checkout` is the path of the app's checkout page, which
`@elements/store-orders` has, and `shop` is the path of the page a shopper
goes back to. With `null` the page draws no such link.

### Menu

| Path | Label | Icon |
|---|---|---|
| `/cart` | Your Cart | `shopping-bag` |

An app that places `<CartDrawer>` adds no menu entry: the drawer has the
cart button.

### Hooks

`resolveLines` for an app with `@elements/store-catalog` and
`@elements/store-inventory`:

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

`href` and `photoUrl` are the app's own routes. With no inventory package,
set `available` to the most of one variant a cart may hold, such as 100.
With no catalog package, return the same fields from the app's own products.

The catalog's product page dispatches `store-catalog:add`. This page of the app shows
the product page, places the drawer and sends the event on as
`store-cart:add`, and the drawer adds the line to the cart:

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
import "./style.css";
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
  <head><title>{data.title}</title></head>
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

The route is `app.route("/products/:handle", product)`.

`@elements/store-orders` connects through its `cartLines`, `cartToken` and
`cartLinesOfToken` hooks. Its README shows the three functions and the
`onPaid` hook that marks a paid order's cart ordered. The optional hook is
`currentUserId`: see Hooks. `elements scaffold show store` describes an app
with `@elements/store-cart`.

## Exports

Server functions of `@elements/store-cart`. `token` is `string | null`, and
`userId` is optional.

| Function | What it does | Access |
|---|---|---|
| `cartOf(req: Request): Cart` | Reads the cart of the request's cookie and of `currentUserId()`. A page of the app that shows the product page calls it for the drawer. | checks access itself |
| `tokenOf(req)`, `signToken(cartId)`, `cartIdOf(token)` | The verified token in a request's cookie, the token of a cart id, and the cart id of a token, or null when the signature is wrong. | reads no stored data |
| `readCart(token, userId?): Cart` | The user's open cart, or else the token's. An empty cart with a null `id` when there is none. | the caller authorizes |
| `addLine(token, variantId, quantity, userId?): Cart` | Adds a quantity, limited to `available`, and makes the cart when there is none. Throws `ValidationError` for a sold out or unknown variant. With a `userId` it writes to the user's cart and merges a signed-out cart the token names. A line in a cart holds no stock. | the caller authorizes |
| `setQuantity(token, variantId, quantity, userId?): Cart` | Sets a line's quantity, limited to `available`. 0 removes the line. | the caller authorizes |
| `removeLine(token, variantId, userId?): Cart` | Removes a line. | the caller authorizes |
| `claimCart(token, userId: string): Cart` | Gives the signed-out cart to the user who signed in, merging its lines into an open cart the user has. The app calls it after its sign-in. | the caller authorizes |
| `markOrdered(cartId: string, at?: Date): void` | Marks a cart ordered. The next read for its token or user returns an empty cart. The app calls it when the cart's order is paid. | the caller authorizes |
| `cartFacts(fromDay: string, toDay: string): CartFact[]` | `{ day, carts, ordered }` for each day with a cart made on it. | checks access itself |
| `seedCart(input: SeedCart): string` | Writes a cart of the past and returns its id. Input: `{ userId?, createdAt, orderedAt?, lines: { variantId, quantity }[] }`. | the caller authorizes |

A `Cart` has `id` and `token` (both null while the shopper has no cart),
`lines`, `subtotalCents`, `count` (the sum of the quantities) and `cookie`,
the name of the cookie. A `CartLine` is a `ResolvedLine` with
`requestedQuantity`, `quantity` (what was asked for, limited to `available`)
and `amountCents`.

A line whose variant is sold out has `quantity` 0 and stays in `lines`, so a
checkout leaves out the lines whose `quantity` is 0. The package calls
`resolveLines` on each read, so a cart shows each variant's price of that
moment. `@elements/store-orders` adds shipping and tax at checkout.

## Hooks

The package awaits each hook.

| Hook | Type | What it does |
|---|---|---|
| `authorize` | `(action: StoreCartAction) => boolean \| Promise<boolean>` | Returns `true` to allow the action. No hook, `false` and no return value refuse with `ForbiddenError`. An `AuthError` the hook throws is thrown on unchanged. |
| `resolveLines` | `(variantIds: string[]) => ResolvedLine[] \| Promise<ResolvedLine[]>` | Returns one `ResolvedLine` for each variant the store still sells. The example under Integration sets every field, and `href`, `photoUrl`, `photoWidth`, `photoHeight` and `compareAtCents` accept `null`. A variant left out is dropped from the cart. Reading a cart with lines throws with no hook. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The signed-in user's id, or null. With no hook every cart is a signed-out shopper's. |

## Events

A page adds to the cart with an event on `window`, and `<CartDrawer>`
listens on every page that places it. `@elements/store-cart/models` exports
the names `CART_ADD` and `CART_CHANGED`.

| Event | Sent by | `detail` |
|---|---|---|
| `store-cart:add` | A page with an add button. | `CartAdd`: `{ variantId: string; quantity: number; waitUntil?(promise: Promise<unknown>): void }` |
| `store-cart:changed` | The package, after every add, quantity change and remove. | `CartChange`: `{ cart: Cart; open: boolean }` |

On `store-cart:add` the drawer adds the line, writes the cookie and opens.
It passes `detail.waitUntil`, when given, the promise of the add, which
rejects with the server's error, such as "This item is sold out.". With no
`waitUntil` the drawer shows the error.

## Pages

`pages/cart` exports `load`, `CartData` and `CartLinks`, and its template
exports `<Cart>`. Each member of a links type is required.

| Links type | Members |
|---|---|
| `CartLinks` | `checkout: string \| null`, `shop: string \| null` |
| `CartDrawerLinks` | `cart: string \| null`, `checkout: string \| null`, `shop: string \| null` |

| Template import | Tag | Attributes |
|---|---|---|
| `@elements/store-cart/templates/cart-drawer` | `<CartDrawer>` | `cart: Cart`, `links: CartDrawerLinks`, `currency = "USD"` |
| `@elements/store-cart/templates/cart-line` | `<CartLine>` | `line: CartLine`, `currency = "USD"`, `size: "sm" \| "md" = "md"` |
| `@elements/store-cart/templates/cart-count` | `<CartCount>` | `cart: Cart` |

The template `CartLine` and the type `CartLine` have one name, so a file
that imports both renames the type: `import type { CartLine as Line }`.

## Configuration

`configure(opts?: StoreCartOptions, hooks?: StoreCartHooks): void`.

| Option | Type | Default | What it sets |
|---|---|---|---|
| `secret` | `string` | `""` | The secret that signs the token. Signing throws while it is empty. |
| `cookie` | `string` | `"cart"` | The name of the cookie that holds the token. |
| `currency` | `string` | `"USD"` | The currency the cart page writes amounts in. |

A signed-out shopper's cart is found by the signed token in the cookie,
which the package's browser code writes (`Path=/; Max-Age=2592000;
SameSite=Lax`). A cart that belongs to a user is read only when that user's
id is passed, so its token gets an empty cart after the user signs out.

## Permissions

| `StoreCartAction` | Guards |
|---|---|
| `Shop` | The cart page's `load`, `cartOf`, and the `@rpc` functions `cartRead`, `cartAdd`, `cartSetQuantity`, `cartRemove`, `cartCookie`. |
| `Read` | `cartFacts`. |

## Tables

Schema `storeCart`.

| Table | Columns |
|---|---|
| `carts` | `id`, `createdAt`, `updatedAt`, `userId` (the app's user id, null for a signed-out shopper, no foreign key), `status`, `orderedAt` |
| `lines` | `id`, `createdAt`, `updatedAt`, `cartId` (foreign key, deleted with its cart), `variantId` (a UUID, no foreign key), `quantity` |

The database refuses a quantity below 1, a variant twice in one cart, a
second open cart for one user, and any change to an ordered cart.

## Values

`CartStatus`, the values of the column `carts.status`: `open`, `ordered`.
