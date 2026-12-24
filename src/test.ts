import { ValidationError, db, session, test, assert, equal, throws } from "@elements/app";
import { cartsOf, change, linesWith, setUp, unlist, userId, variant } from "./fixtures";
import { CartStatus } from "./models";
import {
  addLine,
  cartFacts,
  claimCart,
  markOrdered,
  readCart,
  removeLine,
  seedCart,
  setQuantity,
} from "./services";
import { cartIdOf, signToken } from "./tokens";

test("cart", () => {
  test("a shopper with no cart reads an empty one", () => {
    setUp({}, { cookie: "basket" });

    const cart = readCart(null);

    equal(cart.id, null);
    equal(cart.token, null);
    equal(cart.lines, []);
    equal(cart.subtotalCents, 0);
    equal(cart.count, 0);
    equal(cart.cookie, "basket");
  });

  test("the first add makes the cart and returns its signed token", () => {
    setUp();

    const oven = variant({ unitPriceCents: 12500, compareAtCents: 15000 });
    const cart = addLine(null, oven, 2);

    assert(cart.id !== null, "the cart has an id");
    equal(cartIdOf(cart.token), cart.id);
    equal(cart.count, 2);
    equal(cart.subtotalCents, 25000);
    equal(cart.cookie, "cart");

    const line = readCart(cart.token).lines[0];

    equal(line.variantId, oven);
    equal(line.title, "Dutch Oven");
    equal(line.variantTitle, "5.5 qt / Moss");
    equal(line.href, "/products/dutch-oven");
    equal(line.photoUrl, "/photos/1?v=abc");
    equal(line.photoWidth, 1600);
    equal(line.photoHeight, 2000);
    equal(line.photoAlt, "A green dutch oven");
    equal(line.unitPriceCents, 12500);
    equal(line.compareAtCents, 15000);
    equal(line.quantity, 2);
    equal(line.requestedQuantity, 2);
    equal(line.amountCents, 25000);
    equal(line.available, 10);
    equal(line.sku, "DO-55-MOSS");
    equal(line.weightGrams, 5200);
  });

  test("adding a variant again raises its quantity, and a second variant is a second line", () => {
    setUp();

    const oven = variant();
    const pan = variant({ title: "Skillet", unitPriceCents: 4000 });
    const first = addLine(null, oven, 1);

    addLine(first.token, oven, 2);

    const cart = addLine(first.token, pan, 1);

    equal(cart.id, first.id);
    equal(cart.lines.map((line) => line.quantity), [3, 1]);
    equal(cart.lines.map((line) => line.title), ["Dutch Oven", "Skillet"]);
    equal(cart.count, 4);
    equal(cart.subtotalCents, 3 * 12500 + 4000);
  });

  test("an add is limited to what is available", () => {
    setUp();

    const oven = variant({ available: 3 });
    const first = addLine(null, oven, 2);
    const cart = addLine(first.token, oven, 5);

    equal(cart.lines[0].quantity, 3);
    equal(cart.lines[0].requestedQuantity, 3);
    equal(addLine(null, oven, 9).lines[0].quantity, 3);
  });

  test("an add of a sold out variant, an unknown variant or a bad quantity is refused", () => {
    setUp();

    const soldOut = variant({ available: 0 });
    const unknown = crypto.randomUUID();

    for (const call of [
      () => addLine(null, soldOut, 1),
      () => addLine(null, unknown, 1),
      () => addLine(null, variant(), 0),
      () => addLine(null, variant(), 1.5),
      () => addLine(null, "not-an-id", 1),
    ]) {
      const err = throws(call);

      assert(err instanceof ValidationError, `got ${err}`);
    }

    equal(linesWith(soldOut), 0);
    equal(linesWith(unknown), 0);
  });

  test("a price change shows the next time the cart is read", () => {
    setUp();

    const oven = variant({ unitPriceCents: 12500 });
    const cart = addLine(null, oven, 2);

    change(oven, { unitPriceCents: 9900 });

    const read = readCart(cart.token);

    equal(read.lines[0].unitPriceCents, 9900);
    equal(read.lines[0].amountCents, 19800);
    equal(read.subtotalCents, 19800);
  });

  test("a line whose variant is no longer sold is left out", () => {
    setUp();

    const oven = variant();
    const pan = variant({ title: "Skillet", unitPriceCents: 4000 });
    const cart = addLine(addLine(null, oven, 1).token, pan, 1);

    unlist(oven);

    const read = readCart(cart.token);

    equal(read.lines.map((line) => line.variantId), [pan]);
    equal(read.count, 1);
    equal(read.subtotalCents, 4000);
  });

  test("a quantity above what is available is limited, and the line says what was asked for", () => {
    setUp();

    const oven = variant({ available: 10 });
    const cart = addLine(null, oven, 6);

    change(oven, { available: 4 });

    const limited = readCart(cart.token);

    equal(limited.lines[0].quantity, 4);
    equal(limited.lines[0].requestedQuantity, 6);
    equal(limited.lines[0].amountCents, 4 * 12500);
    equal(limited.count, 4);

    change(oven, { available: 0 });

    const soldOut = readCart(cart.token);

    equal(soldOut.lines[0].quantity, 0);
    equal(soldOut.count, 0);
    equal(soldOut.subtotalCents, 0);
  });

  test("setQuantity sets a line, limits it to what is available, and 0 removes it", () => {
    setUp();

    const oven = variant({ available: 5 });
    const cart = addLine(null, oven, 1);

    equal(setQuantity(cart.token, oven, 4).lines[0].quantity, 4);
    equal(setQuantity(cart.token, oven, 9).lines[0].quantity, 5);
    equal(readCart(cart.token).lines[0].requestedQuantity, 5);
    equal(setQuantity(cart.token, oven, 0).lines, []);
    equal(linesWith(oven), 0);
  });

  test("setQuantity refuses a quantity that is not a whole number, and leaves other variants alone", () => {
    setUp();

    const oven = variant();
    const pan = variant();
    const cart = addLine(null, oven, 2);

    assert(throws(() => setQuantity(cart.token, oven, -1)) instanceof ValidationError, "a negative quantity");
    assert(throws(() => setQuantity(cart.token, oven, 2.5)) instanceof ValidationError, "a fraction");
    equal(setQuantity(cart.token, pan, 3).lines.map((line) => line.variantId), [oven]);
    equal(setQuantity(null, oven, 3).id, null);
    equal(readCart(cart.token).lines[0].quantity, 2);
  });

  test("removeLine removes one line and keeps the rest", () => {
    setUp();

    const oven = variant();
    const pan = variant();
    const cart = addLine(addLine(null, oven, 1).token, pan, 2);
    const left = removeLine(cart.token, oven);

    equal(left.lines.map((line) => line.variantId), [pan]);
    equal(left.count, 2);
    equal(removeLine(null, pan).id, null);
    equal(linesWith(pan), 1);
  });

  test("a token with a wrong signature is no cart, and an add with it starts a new cart", () => {
    setUp();

    const oven = variant();
    const cart = addLine(null, oven, 1);
    const forged = `${cart.id}.${"A".repeat(43)}`;

    equal(readCart(forged).id, null);

    const other = addLine(forged, oven, 1);

    assert(other.id !== cart.id, "a new cart was made");
    equal(readCart(cart.token).lines[0].quantity, 1);
  });

  test("a signed-in user's cart is found by the user, and its token alone shows nothing", () => {
    setUp();

    const user = userId();
    const oven = variant();
    const cart = addLine(null, oven, 2, user);

    equal(readCart(null, user).id, cart.id);
    equal(readCart(cart.token, user).id, cart.id);
    equal(readCart(cart.token).id, null);
    equal(readCart(cart.token, userId()).id, null);
    equal(addLine(null, oven, 1, user).lines[0].quantity, 3);
    equal(cartsOf(user), 1);
  });

  test("claimCart gives a signed-out cart to the user who signed in", () => {
    setUp();

    const user = userId();
    const oven = variant();
    const cart = addLine(null, oven, 2);
    const claimed = claimCart(cart.token, user);

    equal(claimed.id, cart.id);
    equal(readCart(null, user).lines[0].quantity, 2);
    equal(cartsOf(user), 1);
  });

  test("claimCart merges into the user's open cart, limits the sums, and one cart remains", () => {
    setUp();

    const user = userId();
    const oven = variant({ available: 4 });
    const pan = variant();
    const kettle = variant();
    const own = addLine(addLine(null, oven, 3, user).token, pan, 1, user);
    const guest = addLine(addLine(null, oven, 3).token, kettle, 2);
    const merged = claimCart(guest.token, user);

    equal(merged.id, own.id);
    equal(merged.lines.map((line) => line.variantId), [oven, pan, kettle]);
    equal(merged.lines.map((line) => line.quantity), [4, 1, 2]);
    equal(merged.lines[0].requestedQuantity, 4);
    equal(readCart(guest.token).id, null);
    equal(cartsOf(user), 1);
    equal(linesWith(oven), 1);
  });

  test("claimCart with no token, a wrong token or another user's cart changes nothing", () => {
    setUp();

    const user = userId();
    const other = userId();
    const oven = variant();
    const theirs = addLine(null, oven, 1, other);

    equal(claimCart(null, user).id, null);
    equal(claimCart("nothing", user).id, null);
    equal(claimCart(theirs.token, user).id, null);
    equal(readCart(null, other).id, theirs.id);
    equal(cartsOf(user), 0);
  });

  test("an add by a signed-in user merges the signed-out cart their token names", () => {
    setUp();

    const user = userId();
    const oven = variant();
    const pan = variant();
    const guest = addLine(null, oven, 2);
    const cart = addLine(guest.token, pan, 1, user);

    equal(cart.lines.map((line) => line.variantId), [oven, pan]);
    equal(readCart(null, user).id, cart.id);
    equal(cartsOf(user), 1);
  });

  test("markOrdered ends a cart, and the next add starts a new one", () => {
    setUp();

    const user = userId();
    const oven = variant();
    const cart = addLine(null, oven, 2, user);

    markOrdered(cart.id as string);

    equal(readCart(cart.token, user).id, null);

    const next = addLine(cart.token, oven, 1, user);

    assert(next.id !== cart.id, "a new cart was made");
    equal(next.lines[0].quantity, 1);
    equal(cartsOf(user), 2);

    const row = db.query<{ status: CartStatus; orderedAt: Date | null }>`
      select
        status,
        orderedAt
      from storeCart.carts
      where id = ${cart.id}
    `.firstOrThrow();

    equal(row.status, CartStatus.Ordered);
    assert(row.orderedAt !== null, "the cart says when it was ordered");
  });

  test("markOrdered takes the time of the order, and a second call keeps the first time", () => {
    setUp();

    const cart = addLine(null, variant(), 1);
    const at = new Date(Date.now() + 60000);

    markOrdered(cart.id as string, at);
    markOrdered(cart.id as string, new Date(Date.now() + 120000));

    const row = db.query<{ orderedAt: Date }>`
      select orderedAt
      from storeCart.carts
      where id = ${cart.id}
    `.firstOrThrow();

    equal(row.orderedAt.getTime(), at.getTime());
  });

  test("seedCart writes a cart of the past with its lines, ordered when it says so", () => {
    setUp();

    const user = userId();
    const oven = variant();
    const createdAt = new Date("2001-03-04T15:00:00Z");
    const orderedAt = new Date("2001-03-04T15:20:00Z");
    const id = seedCart({
      userId: user,
      createdAt,
      orderedAt,
      lines: [{ variantId: oven, quantity: 2 }],
    });

    const row = db.query<{ createdAt: Date; status: CartStatus; orderedAt: Date; userId: string }>`
      select
        createdAt,
        status,
        orderedAt,
        userId
      from storeCart.carts
      where id = ${id}
    `.firstOrThrow();

    equal(row.createdAt.getTime(), createdAt.getTime());
    equal(row.status, CartStatus.Ordered);
    equal(row.orderedAt.getTime(), orderedAt.getTime());
    equal(row.userId, user);
    equal(linesWith(oven), 1);

    const open = seedCart({ createdAt, lines: [{ variantId: oven, quantity: 1 }] });

    equal(readCart(signToken(open)).lines[0].quantity, 1);

    const bad = throws(() => seedCart({ createdAt, lines: [{ variantId: oven, quantity: 0 }] }));

    assert(bad instanceof ValidationError);
  });

  test("seedCart writes an abandoned cart: open, made at its own time, never ordered", () => {
    setUp();
    session.login(userId());

    const oven = variant();
    const createdAt = new Date(2001, 4, 6, 9, 30);
    const before = cartFacts("2001-05-06", "2001-05-06")[0] ?? { carts: 0, ordered: 0 };
    const id = seedCart({ createdAt, lines: [{ variantId: oven, quantity: 3 }] });

    const row = db.query<{ createdAt: Date; status: CartStatus; orderedAt: Date | null }>`
      select
        createdAt,
        status,
        orderedAt
      from storeCart.carts
      where id = ${id}
    `.firstOrThrow();

    equal(row.createdAt.getTime(), createdAt.getTime());
    equal(row.status, CartStatus.Open);
    equal(row.orderedAt, null);

    const facts = cartFacts("2001-05-06", "2001-05-06");

    equal(facts.length, 1);
    equal(facts[0].carts, before.carts + 1);
    equal(facts[0].ordered, before.ordered);
  });

  test("a seed that marks a cart ordered afterwards keeps the cart's own times", () => {
    setUp();

    const oven = variant();
    const createdAt = new Date("2001-07-08T10:00:00Z");
    const orderedAt = new Date("2001-07-08T10:45:00Z");
    const id = seedCart({ createdAt, lines: [{ variantId: oven, quantity: 1 }] });

    markOrdered(id, orderedAt);

    const row = db.query<{ createdAt: Date; status: CartStatus; orderedAt: Date }>`
      select
        createdAt,
        status,
        orderedAt
      from storeCart.carts
      where id = ${id}
    `.firstOrThrow();

    equal(row.createdAt.getTime(), createdAt.getTime());
    equal(row.status, CartStatus.Ordered);
    equal(row.orderedAt.getTime(), orderedAt.getTime());
  });

  test("cartFacts counts the carts made on each day and how many were ordered", () => {
    setUp();
    session.login(userId());

    const oven = variant();
    const lines = [{ variantId: oven, quantity: 1 }];

    // A day is a calendar day on the server's clock, so each time is
    // written on that clock: the first cart is made as March 4 starts
    // there, the second a minute before it ends, and the last as March 7
    // starts, which is outside the days asked for.
    seedCart({ createdAt: new Date(2001, 2, 4, 0, 0), lines });
    seedCart({
      createdAt: new Date(2001, 2, 4, 23, 59),
      orderedAt: new Date(2001, 2, 5, 0, 10),
      lines,
    });
    seedCart({
      createdAt: new Date(2001, 2, 6, 12, 0),
      orderedAt: new Date(2001, 2, 6, 12, 30),
      lines,
    });
    seedCart({ createdAt: new Date(2001, 2, 7, 0, 0), lines });

    equal(cartFacts("2001-03-04", "2001-03-06"), [
      { day: "2001-03-04", carts: 2, ordered: 1 },
      { day: "2001-03-06", carts: 1, ordered: 1 },
    ]);
    equal(cartFacts("2001-03-05", "2001-03-05"), []);
    assert(throws(() => cartFacts("March 4", "2001-03-06")) instanceof ValidationError, "a day is YYYY-MM-DD");
  });
});
