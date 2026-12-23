# @elements/store-cart

A shopper's cart for a store: two tables, a signed token for a signed-out
shopper, server functions, a drawer for the site header and a cart page. The
package stores a variant id and a quantity for each line and nothing else.
The app passes a `resolveLines` function, and the cart calls it each time it
is read, so a line shows the title, photo, price and stock the catalog has
now. The package imports no other catalog package.

## Integration

Each example below is copied from the store scaffold, which builds with
this package. Names that start with `#app/` are that scaffold's own files.

### Install

```bash Terminal
elements install @elements/store-cart
```

The build applies the package's migration, which creates the `storeCart`
schema.

### Config Keys

```jsoc config.jsoc
storeCart: {
  cookie: "cart",
  secret: env("CART_SECRET", "store-development-cart-secret"),
  currency: "USD",
},
```

`secret` signs the cart token, and the package throws when it signs a token
with an empty secret. Development runs on the second argument of `env()`
with no variable set. Production needs a value of its own: set `CART_SECRET`
to a long random string in the production environment. The other keys are
plain values with the defaults listed under Configuration.

### Setup

```ts setup/packages.ts
import config from "#config";
import * as storeCart from "@elements/store-cart";
import { authorizeCart } from "#app/shared/store-guard";
import { currentUserId, resolveLines } from "#app/shared/wiring";

// The cart stores a variant and a quantity. What a line is called, what it
// costs and how many can be bought are read each time the cart is, so a
// price change shows in every cart.
storeCart.configure(config.storeCart, {
  authorize: authorizeCart,
  resolveLines,
  currentUserId,
});
```

The `authorize` hook returns `true` to allow an action. The store scaffold keeps
one row for each action, and `Shop` is open to a signed-out shopper:

```ts app/shared/store-guard.ts
import * as auth from "@elements/auth";
import { StoreCartAction } from "@elements/store-cart/models";
import { STAFF } from "./access";

const ANYONE = "anyone";
const SIGNED_IN = "signed in";

type Rule = string[] | typeof ANYONE | typeof SIGNED_IN;

const CART: Record<StoreCartAction, Rule> = {
  [StoreCartAction.Shop]: ANYONE,
  [StoreCartAction.Read]: STAFF,
};

/* True when the current session passes a rule. It throws when it does not. */
function passes(rule: Rule): boolean {
  if (rule === ANYONE) {
    return true;
  }

  if (rule === SIGNED_IN) {
    auth.requireUser();

    return true;
  }

  auth.requireRoles(rule);

  return true;
}

/** @server */
export function authorizeCart(action: StoreCartAction): boolean {
  return passes(CART[action]);
}
```

`STAFF` is `["staff"]`, exported from the app's `app/shared/access.ts`.
`auth.requireUser` and `auth.requireRoles` are functions of `@elements/auth`.
They throw `AuthError` when nobody is signed in and `ForbiddenError` when a
role is missing.

### Routes

```ts index.ts
import cart from "#app/pages/cart";

app.route("/cart", cart);
```

The app's `index.ts` decides the path. The wrapper page calls the package's
`load`, puts the package's template in the app's layout and gives the
template its `links`: the checkout page and the shop.

```ts app/pages/cart/index.ts
import { Request, Response } from "@elements/app";
import load from "@elements/store-cart/pages/cart";
import { frameFor } from "#app/shared/frame-for";
import html from "./template";

/* The shopper's cart. */
export default function route(req: Request, res: Response) {
  return new html({
    data: load(req, res),
    frame: frameFor(req),
  });
}
```

```ehtml app/pages/cart/template.ehtml
import "./style.css";
import favicon from "#app/shared/assets/favicons/favicon.svg";
import type { CartData } from "@elements/store-cart/pages/cart";
import { Cart } from "@elements/store-cart/pages/cart/template";
import { EMPTY_FRAME, StoreFrame } from "#app/shared/frame";
import { PublicLayout } from "#app/shared/templates/public-layout";

<html lang="en" class="page-cart" (
  frame: StoreFrame = EMPTY_FRAME,
  data: CartData,
)>
  <head>
    <title>{data.title} | Store</title>
    <link rel="icon" type="image/svg+xml" href={favicon} />
  </head>
  <body>
    <PublicLayout {frame}>
      <div class="page-shell shop-page">
        <Cart {data} links={{ checkout: "/checkout", shop: "/collections/all" }} />
      </div>
    </PublicLayout>
  </body>
</html>
```

### Menu

The cart has no sidebar entry. Its entry is `<CartDrawer>` in the header of
the app's public layout, which draws the bag button with the count and
links to the cart page. Each wrapper page of the store's public pages reads
the request's cart and passes it to the layout as `frame`:

```ts app/shared/frame.ts
import { emptyCart } from "@elements/store-cart/models";
import type { Cart } from "@elements/store-cart/models";
import { NOBODY, Viewer } from "./viewer";

/** What the frame of every storefront page needs: who is looking, and their cart for the drawer. */
export interface StoreFrame {
  viewer: Viewer;
  cart: Cart;
}

/** The frame of a page nobody is signed in to, with an empty cart. */
export const EMPTY_FRAME: StoreFrame = { viewer: NOBODY, cart: emptyCart() };
```

```ts app/shared/frame-for.ts
import type { Request } from "@elements/app";
import * as storeCart from "@elements/store-cart";
import type { StoreFrame } from "./frame";
import { currentViewer } from "./viewer";

/** @server */
export function frameFor(req: Request): StoreFrame {
  return {
    viewer: currentViewer(),
    cart: storeCart.cartOf(req),
  };
}
```

`Viewer`, `NOBODY` and `currentViewer` are the app's own: who is signed in,
for the account link of the header. The drawer is one line of the layout:

```ehtml app/shared/templates/public-layout/index.ehtml
import { CartDrawer } from "@elements/store-cart/templates/cart-drawer";

<CartDrawer
  cart={frame.cart}
  links={{
    cart: "/cart",
    checkout: "/checkout",
    shop: "/collections/all",
  }}
/>
```

`links` is required on the page and on the drawer, so an app that leaves a
link out does not compile.

### Hooks

The functions below are in the store scaffold's `app/shared/wiring.ts`, which
imports each package under its name:

```ts app/shared/wiring.ts
import type { Request } from "@elements/app";
import * as auth from "@elements/auth";
import * as storeCart from "@elements/store-cart";
import type { ResolvedLine } from "@elements/store-cart/models";
import * as storeCatalog from "@elements/store-catalog";
import type { VariantSummary } from "@elements/store-catalog/models";
import * as storeInventory from "@elements/store-inventory";
import type { OrderLineInput } from "@elements/store-orders/models";
import { photo, product } from "#app/shared/links";
```

**`@elements/store-catalog` and `@elements/store-inventory`, through
`resolveLines`.** The catalog knows each variant's title, price and photo,
and the inventory knows how many can be bought. The hook is the app's code,
so it writes the address of the product's page and of the photo with the
two functions of the app's `app/shared/links.ts`, which hold the paths the
app's `index.ts` routes:

```ts app/shared/wiring.ts
/* The address of a variant's photo, or null for a variant with none. */
function photoUrlOf(variant: VariantSummary): string | null {
  if (variant.photoId === null || variant.photoVersion === null) {
    return null;
  }

  return photo(variant.photoId, variant.photoVersion);
}

export function resolveLines(variantIds: string[]): ResolvedLine[] {
  const variants = storeCatalog.variantsById(variantIds).filter((variant) => variant.active);
  const available = storeInventory.available(variants.map((variant) => variant.variantId));

  return variants.map((variant) => {
    return {
      variantId: variant.variantId,
      title: variant.productTitle,
      variantTitle: variant.variantTitle,
      href: product(variant.handle),
      photoUrl: photoUrlOf(variant),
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

**`@elements/store-catalog`, through the add button's event.** The catalog's
product page dispatches `store-catalog:add`. The store scaffold's product wrapper
listens with `onstore-catalog:add={onAdd}` on the element around
`<Product>` and sends the event's detail on as `store-cart:add`, which the
drawer hears:

```ehtml app/pages/shop/product/template.ehtml
function onAdd(event: CustomEvent<AddDetail>): void {
  window.dispatchEvent(new CustomEvent("store-cart:add", { detail: event.detail }));
}
```

`AddDetail` is a type of `@elements/store-catalog/models`. The README of
`@elements/store-catalog` shows that template in full.

**`@elements/auth`, through `currentUserId`.** A signed-in shopper's cart
belongs to their user id:

```ts app/shared/wiring.ts
export function currentUserId(): string | null {
  return auth.currentUser()?.id ?? null;
}
```

**`@elements/store-orders`, through its `cartLines`, `cartToken` and
`cartLinesOfToken` hooks.** The checkout asks what the shopper is buying,
and the cart answers:

```ts app/shared/wiring.ts
/* The lines of a cart as an order copies them. A sold out line has a quantity of 0 and is left out. */
function orderLinesOf(cart: storeCart.Cart): OrderLineInput[] {
  return cart.lines
    .filter((line) => line.quantity > 0)
    .map((line) => {
      return {
        variantId: line.variantId,
        title: line.title,
        variantTitle: line.variantTitle,
        sku: line.sku,
        unitPriceCents: line.unitPriceCents,
        quantity: line.quantity,
      };
    });
}

export function cartLines(req: Request): OrderLineInput[] {
  return orderLinesOf(storeCart.cartOf(req));
}

export function cartToken(req: Request): string | null {
  return storeCart.tokenOf(req);
}

export function cartLinesOfToken(token: string | null): OrderLineInput[] {
  return orderLinesOf(storeCart.readCart(token, currentUserId()));
}
```

A paid order marks its cart ordered, so the shopper's next add starts a new
cart. The store scaffold does this in the wrapper of the orders package's
confirmation page, where the shopper lands after paying:

```ts app/pages/order/index.ts
import { Request, Response } from "@elements/app";
import * as storeCart from "@elements/store-cart";
import * as storeOrders from "@elements/store-orders";
import { PaymentStatus } from "@elements/store-orders/models";
import load from "@elements/store-orders/pages/confirmation";
import { frameFor } from "#app/shared/frame-for";
import html from "./template";

/* How long after an order is placed its confirmation page still empties the cart it came from. */
const CART_WINDOW_MS = 2 * 60 * 60 * 1000;

function finishCart(req: Request, token: string): void {
  const order = storeOrders.findOrderByToken(token);
  const cart = storeCart.cartOf(req);
  const recent = Date.now() - order.placedAt.getTime() < CART_WINDOW_MS;

  if (!cart.id || cart.lines.length === 0 || !recent || order.paymentStatus === PaymentStatus.Pending) {
    return;
  }

  const ordered = new Set(order.lines.map((line) => line.variantId));

  if (cart.lines.every((line) => ordered.has(line.variantId))) {
    storeCart.markOrdered(cart.id);
  }
}

/* An order's confirmation page, opened with the order's own token, so a guest can read it. */
export default function route(req: Request, res: Response) {
  const data = load(req, res);

  finishCart(req, String(req.params.token ?? ""));

  return new html({
    data,
    frame: frameFor(req),
  });
}
```

**`@elements/metrics-store`, through its `carts` hook.** The metrics ask how
many carts were started each day and how many became orders:

```ts app/shared/wiring.ts
export function cartFacts(fromDay: string, toDay: string): CartFact[] {
  return storeCart.cartFacts(fromDay, toDay);
}
```

`CartFact` is imported as a type from `@elements/metrics-store/models`.

## Tables

Schema `storeCart`, one migration.

| Table | Columns |
|---|---|
| `carts` | `id`, `createdAt`, `updatedAt`, `userId` (the app's user id, null for a signed-out shopper, no foreign key), `status` (`storeCart.cartStatus`), `orderedAt` |
| `lines` | `id`, `createdAt`, `updatedAt`, `cartId` (foreign key, deleted with its cart), `variantId` (the catalog's variant id, no foreign key), `quantity` |

The database refuses: a quantity below 1, a variant twice in one cart, a
second open cart for one user, an ordered cart with no `orderedAt`, an
`orderedAt` before `createdAt`, any change to the lines of an ordered cart,
and an ordered cart that is opened again or moved to another user.

## Enums

The enum `storeCart.cartStatus` has `open` and `ordered`. In TypeScript it is
`CartStatus.Open` and `CartStatus.Ordered`.

## Tokens

A websocket call cannot set a cookie, so the browser holds the token. The
token is the cart's id, a dot, and the HMAC-SHA256 of the id made with the
`secret` option. `addLine` with no token makes the cart and returns the
token, and the package's browser code writes the token to the cookie named by
the `cookie` option (`Path=/; Max-Age=2592000; SameSite=Lax`). A page's
`load` reads the token from the request's `Cookie` header. A token with a
wrong signature is treated as no cart.

A cart that belongs to a user is read only when that user's id is passed, so
the token of a user's cart shows nothing after the user signs out.

## Configuration

`configure(opts?: StoreCartOptions, hooks?: StoreCartHooks): void` is called
in the app's `setup/packages.ts`. "Integration" above shows the call. The
options come from the app's `config.jsoc`:

| Option | Type | Default | What it sets |
|---|---|---|---|
| `cookie` | `string` | `"cart"` | The name of the cookie that holds the token. |
| `secret` | `string` | `""` | The secret that signs the token. Signing throws while it is empty. |
| `currency` | `string` | `"USD"` | The currency the cart page writes amounts in. |

## Hooks

Each hook may return a promise, and the package waits for it. The package
calls each hook in one function, and that function is an `Async` function
behind a `@redirect` build tag: `authorize` runs `authorizeAsync`,
`resolveLines` runs `resolveLinesAsync` and `currentUserId` runs
`currentUserIdAsync`. The build awaits every call, up to the route.

| Hook | Type | What it does |
|---|---|---|
| `authorize` | `(action: StoreCartAction) => boolean \| Promise<boolean>` | Returns `true` to allow the action. No hook, `false`, or a function that returns nothing refuses with `ForbiddenError`. The package never allows an action on its own, so a store returns `true` for `Shop` to let a signed-out shopper use the cart. An `AuthError` the hook throws is thrown on unchanged. |
| `resolveLines` | `(variantIds: string[]) => ResolvedLine[] \| Promise<ResolvedLine[]>` | Returns one `ResolvedLine` for each variant the store still sells: `{ variantId, title, variantTitle, href, photoUrl, photoWidth, photoHeight, photoAlt, unitPriceCents, compareAtCents, available, sku, weightGrams }`. A variant left out is dropped from the cart that is returned. |
| `currentUserId` | `() => string \| null \| Promise<string \| null>` | The signed-in user's id, or null. The `@rpc` functions and the page call it, so a user id never comes from the browser. |

## Permissions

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

## Exports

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

## Pages

| Folder | Tag | Data type | Links type | Route | What `load` reads |
|---|---|---|---|---|---|
| `pages/cart` | `<Cart>` | `CartData` | `CartLinks` | `/cart` in the store scaffold | The `Cookie` header and `currentUserId()`. Asks `authorize` for `Shop`. |

The template takes two required attributes: `data`, which is what `load`
returns, and `links`, which the app's wrapper page writes. `CartLinks` is
exported from `@elements/store-cart/pages/cart`:

```ts
interface CartLinks {
  checkout: string;
  shop: string;
}
```

The Checkout button goes to `links.checkout` and "Continue shopping" goes to
`links.shop`. A line's photo and title link to the `href` that the app's
`resolveLines` hook answered for the line's variant. The page writes no
other address. The wrapper page is under "Integration".

## Events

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
| `@elements/store-cart/templates/cart-drawer` | `<CartDrawer>` | `cart: Cart`, `links: CartDrawerLinks`, `currency = "USD"` |
| `@elements/store-cart/templates/cart-line` | `<CartLine>` | `line: CartLine`, `currency = "USD"`, `size: "sm" \| "md" = "md"` |
| `@elements/store-cart/templates/cart-count` | `<CartCount>` | `cart: Cart` |

`<CartDrawer>` renders the header button, with the bag and the count, at the
place it is written. The button opens an `@elements/ui` Sheet from the right
with the lines, the subtotal, the Checkout link and a "View bag" link.
`links` is required. `CartDrawerLinks`, exported from
`@elements/store-cart/models`, is `{ cart: string; checkout: string; shop:
string }`: "View bag" goes to `links.cart`, Checkout to `links.checkout`, and
the "Continue shopping" button of an empty bag to `links.shop`. `<CartLine>`
links to `line.href` and shows `line.photoUrl`, and `<CartCount>` links
nowhere. The
drawer also opens on a `store-cart:changed` event whose `open` is true, and
it adds a line for every `store-cart:add` event. The bag is the
`shopping-bag` icon of `@elements/ui`. "Integration" shows the drawer in an
app's layout.

The template `CartLine` and the type `CartLine` have one name. A file that
imports both renames the type: `import type { CartLine as Line }`.

