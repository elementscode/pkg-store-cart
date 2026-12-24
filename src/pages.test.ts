import { test, assert, equal } from "@elements/app";
import { RESPONSE, request, setUp, userId, variant } from "./fixtures";
import { Cart as CartModel, emptyCart } from "./models";
import load from "./pages/cart";
import { Cart } from "./pages/cart/template";
import { cartOf } from "./rpc";
import { addLine } from "./services";
import { CartCount } from "./templates/cart-count";
import { CartDrawer } from "./templates/cart-drawer";
import { CartLine } from "./templates/cart-line";

/* The page without the comments the renderer leaves between pieces of text. */
function plain(page: string): string {
  return page.replace(/<!--.*?-->/g, "");
}

function has(page: string, text: string): void {
  assert(plain(page).includes(text), `the page has "${text}"`);
}

/* Links with addresses no package file holds. */
const LINKS = { cart: "/t-cart", checkout: "/t-pay", shop: "/t-shop" };

/* Every address a page links to or loads a picture from. */
function addresses(page: string): string[] {
  return [...plain(page).matchAll(/\s(?:href|src|action)='([^']*)'/g)].map((found) => found[1]);
}

function hasNot(page: string, text: string): void {
  assert(!plain(page).includes(text), `the page does not have "${text}"`);
}

/* A cart with two ovens marked down and one skillet. */
function filled(): CartModel {
  const oven = variant({ unitPriceCents: 12500, compareAtCents: 15000 });
  const pan = variant({ title: "Skillet", variantTitle: "", unitPriceCents: 4000, photoUrl: null });

  return addLine(addLine(null, oven, 2).token, pan, 1);
}

test("pages", () => {
  test("the cart load function reads the cart of the request's cookie", () => {
    setUp({}, { currency: "EUR" });

    const cart = filled();
    const data = load(request(`cart=${cart.token}`), RESPONSE);

    equal(data.title, "Your Cart");
    equal(data.currency, "EUR");
    equal(data.cart.id, cart.id);
    equal(data.cart.count, 3);
    equal(data.cart.subtotalCents, 29000);
  });

  test("the cart load function gives a request with no cookie, or a forged one, an empty cart", () => {
    setUp();

    const cart = filled();

    equal(load(request(""), RESPONSE).cart.id, null);
    equal(load(request(`cart=${cart.id}.forged`), RESPONSE).cart.id, null);
  });

  test("the cart load function and cartOf read a signed-in user's cart with no cookie", () => {
    const user = userId();

    setUp({ currentUserId: async () => user });

    const cart = addLine(null, variant(), 2, user);

    equal(load(request(""), RESPONSE).cart.id, cart.id);
    equal(cartOf(request("")).id, cart.id);
    equal(cartOf(request("")).count, 2);
  });

  test("the cart page has each line, the subtotal and one Checkout link", () => {
    setUp();

    const cart = filled();
    const page = new Cart({ data: load(request(`cart=${cart.token}`), RESPONSE), links: LINKS }).toHtml();

    has(page, "Your Cart");
    has(page, "3 items");
    has(page, "Dutch Oven");
    has(page, "5.5 qt / Moss");
    has(page, "Skillet");
    has(page, "$250.00");
    has(page, "$300.00");
    has(page, "$40.00");
    has(page, "$290.00");
    has(page, "href='/t-pay'");
    has(page, "href='/t-shop'");
    has(page, "href='/products/dutch-oven'");
    has(page, "Remove");
    hasNot(page, "Your cart is empty.");
    equal(plain(page).split("Checkout</").length - 1, 1);
  });

  test("every address of the cart page and the drawer is a link the app gave or a line's own", () => {
    setUp();

    const oven = variant({ href: "/t-item/oven", photoUrl: "/t-img/oven" });
    const cart = addLine(null, oven, 1);
    const given = ["/t-cart", "/t-pay", "/t-shop", "/t-item/oven", "/t-img/oven"];
    const page = new Cart({ data: load(request(`cart=${cart.token}`), RESPONSE), links: LINKS }).toHtml();
    const drawer = new CartDrawer({ cart, links: LINKS }).toHtml();

    has(page, "href='/t-item/oven'");
    has(page, "src='/t-img/oven'");
    equal(addresses(page).filter((address) => !given.includes(address)), []);

    // The drawer is closed until its button is pressed, and a closed
    // drawer has none of its links in the page.
    equal(addresses(drawer), []);
  });

  test("a photo on the cart page has its width, its height and its alt text", () => {
    setUp();

    const cart = filled();
    const page = plain(new Cart({ data: load(request(`cart=${cart.token}`), RESPONSE), links: LINKS }).toHtml());
    const images = page.match(/<img[^>]*>/g) ?? [];

    equal(images.length, 1);

    const image = images[0] ?? "";

    assert(image.includes("src='/photos/1?v=abc'"), `got ${image}`);
    assert(image.includes("width='1600'"), `got ${image}`);
    assert(image.includes("height='2000'"), `got ${image}`);
    assert(image.includes("alt='A green dutch oven'"), `got ${image}`);
    assert(image.includes("loading='lazy'"), `got ${image}`);
  });

  test("the empty cart page says so and links to the shop, with no Checkout", () => {
    setUp();

    const page = new Cart({ data: load(request(""), RESPONSE), links: LINKS }).toHtml();

    has(page, "Your cart is empty.");
    has(page, "0 items");
    has(page, "href='/t-shop'");
    equal(addresses(page), ["/t-shop"]);
    hasNot(page, "Checkout");
    hasNot(page, "Subtotal");
  });

  test("a cart page with no checkout link and no shop link draws neither, and keeps its lines", () => {
    setUp();

    const oven = variant({ href: "/t-item/oven", photoUrl: null });
    const cart = addLine(null, oven, 1);
    const data = load(request(`cart=${cart.token}`), RESPONSE);
    const page = new Cart({ data, links: { checkout: null, shop: null } }).toHtml();

    has(page, "Dutch Oven");
    has(page, "Subtotal");
    hasNot(page, "Checkout</");
    hasNot(page, "Continue shopping");
    equal(addresses(page), ["/t-item/oven", "/t-item/oven"]);

    const withCheckout = new Cart({ data, links: { checkout: "/t-pay", shop: null } }).toHtml();

    has(withCheckout, "href='/t-pay'");
    hasNot(withCheckout, "Continue shopping");

    const withShop = new Cart({ data, links: { checkout: null, shop: "/t-shop" } }).toHtml();

    has(withShop, "href='/t-shop'");
    hasNot(withShop, "Checkout</");
  });

  test("an empty cart page with no shop link says the cart is empty and has no link", () => {
    setUp();

    const page = new Cart({
      data: load(request(""), RESPONSE),
      links: { checkout: null, shop: null },
    }).toHtml();

    has(page, "Your cart is empty.");
    hasNot(page, "Continue shopping");
    equal(addresses(page), []);
  });

  test("a line whose href is null shows its title and photo with no link", () => {
    setUp();

    const cart = addLine(null, variant({ href: null, photoUrl: "/t-img/oven" }), 1);
    const linked = addLine(null, variant({ href: "/t-item/oven", photoUrl: "/t-img/oven" }), 1);
    const page = new CartLine({ line: cart.lines[0] }).toHtml();

    has(page, "Dutch Oven");
    has(page, "src='/t-img/oven'");
    hasNot(page, "href=");
    has(new CartLine({ line: linked.lines[0] }).toHtml(), "href='/t-item/oven'");
  });

  test("the drawer takes null for each of its three links", () => {
    setUp();

    const cart = filled();
    const page = new CartDrawer({ cart, links: { cart: null, checkout: null, shop: null } }).toHtml();

    has(page, "Open your cart, 3 items");
    equal(addresses(page), []);
  });

  test("a line limited by stock says how many are available, and a sold out line says so", () => {
    setUp();

    const oven = variant({ available: 10 });
    const cart = addLine(null, oven, 6);
    const line = { ...cart.lines[0], quantity: 4, available: 4, amountCents: 50000 };
    const limited = new CartLine({ line }).toHtml();

    has(limited, "Only 4 available");
    has(limited, "$500.00");

    const soldOut = new CartLine({ line: { ...line, quantity: 0, available: 0, amountCents: 0 } }).toHtml();

    has(soldOut, "Sold out");
    has(soldOut, "Remove");
    hasNot(soldOut, "Only 0 available");
  });

  test("a line writes its amount in the currency it is given", () => {
    setUp();

    const cart = filled();
    const page = new CartLine({ line: cart.lines[0], currency: "EUR", size: "sm" }).toHtml();

    has(page, "€250.00");
    has(page, "is-sm");
  });

  test("the drawer's button has the count and a name that says it", () => {
    setUp();

    const cart = filled();
    const page = new CartDrawer({ cart, links: LINKS }).toHtml();

    has(page, "Open your cart, 3 items");
    has(page, ">3</span>");
    has(page, "store-cart-button");
  });

  test("the drawer of an empty cart shows a count of 0", () => {
    setUp();

    const page = new CartDrawer({ cart: emptyCart(), links: LINKS }).toHtml();

    has(page, "Open your cart, 0 items");
    has(page, ">0</span>");
  });

  test("the count is the number of items, and says so to a screen reader", () => {
    setUp();

    const page = new CartCount({ cart: filled() }).toHtml();

    has(page, ">3</span>");
    has(page, "3 items in your cart");

    const one = new CartCount({ cart: { ...emptyCart(), count: 1 } }).toHtml();

    has(one, "1 item in your cart");
  });
});
