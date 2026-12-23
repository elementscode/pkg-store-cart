import { ForbiddenError, test, assert, equal, throws } from "@elements/app";
import { cartsOf, linesWith, resolveFromCatalog, setUp, userId, variant } from "./fixtures";
import { ResolvedLine } from "./models";
import { cartAdd, cartRead, cartRemove, cartSetQuantity } from "./rpc";
import { addLine, claimCart, readCart } from "./services";

test("hooks", () => {
  test("an async authorize hook that rejects refuses an add, and nothing is written", () => {
    const oven = variant();

    setUp({
      authorize: async () => {
        throw new ForbiddenError("no");
      },
    });

    const err = throws(() => cartAdd(null, oven, 1));

    assert(err instanceof ForbiddenError, `got ${err}`);
    equal(err.message, "no");
    equal(linesWith(oven), 0);
  });

  test("an async authorize hook that rejects refuses a quantity change and a remove", () => {
    setUp();

    const oven = variant();
    const cart = addLine(null, oven, 2);

    setUp({
      authorize: async () => {
        throw new ForbiddenError("no");
      },
    });

    assert(throws(() => cartSetQuantity(cart.token, oven, 5)) instanceof ForbiddenError, "the change");
    assert(throws(() => cartRemove(cart.token, oven)) instanceof ForbiddenError, "the remove");
    assert(throws(() => cartRead(cart.token)) instanceof ForbiddenError, "the read");

    setUp();

    equal(readCart(cart.token).lines[0].quantity, 2);
  });

  test("an async resolveLines hook is waited for", () => {
    setUp({
      resolveLines: async (variantIds: string[]): Promise<ResolvedLine[]> => {
        await new Promise((resolve) => setTimeout(resolve, 5));

        return resolveFromCatalog(variantIds);
      },
    });

    const oven = variant({ unitPriceCents: 2000, available: 2 });
    const cart = addLine(null, oven, 5);

    equal(cart.lines[0].quantity, 2);
    equal(cart.subtotalCents, 4000);
    equal(readCart(cart.token).lines[0].title, "Dutch Oven");
  });

  test("a resolveLines hook that rejects inside the add's transaction rolls the cart and line back", () => {
    const user = userId();
    const oven = variant();
    let calls = 0;

    setUp({
      resolveLines: async (variantIds: string[]): Promise<ResolvedLine[]> => {
        calls += 1;

        /* The first call reads what is available. The second runs inside the transaction. */
        if (calls === 2) {
          throw new Error("the catalog is down");
        }

        return resolveFromCatalog(variantIds);
      },
    });

    const err = throws(() => addLine(null, oven, 1, user));

    equal(err.message, "the catalog is down");
    equal(calls, 2);
    equal(linesWith(oven), 0);
    equal(cartsOf(user), 0);
  });

  test("a resolveLines hook that rejects inside a claim leaves both carts as they were", () => {
    setUp();

    const user = userId();
    const oven = variant();
    const own = addLine(null, oven, 1, user);
    const guest = addLine(null, oven, 2);

    setUp({
      resolveLines: async (): Promise<ResolvedLine[]> => {
        throw new Error("the catalog is down");
      },
    });

    const err = throws(() => claimCart(guest.token, user));

    equal(err.message, "the catalog is down");

    setUp();

    equal(readCart(guest.token).lines[0].quantity, 2);
    equal(readCart(null, user).id, own.id);
    equal(readCart(null, user).lines[0].quantity, 1);
  });

  test("the user of an rpc comes from the currentUserId hook, which may be async", () => {
    const user = userId();
    const oven = variant();

    setUp({ currentUserId: async () => user });

    const cart = cartAdd(null, oven, 1);

    equal(cartsOf(user), 1);
    equal(cartRead(null).id, cart.id);
    equal(cartSetQuantity(null, oven, 3).count, 3);
    equal(cartRemove(null, oven).count, 0);

    setUp({ currentUserId: () => null });

    equal(cartRead(cart.token).id, null);
  });

  test("with no resolveLines hook a cart with a line cannot be read, and the error says what to pass", () => {
    setUp({ resolveLines: undefined });

    equal(readCart(null).id, null);

    const err = throws(() => addLine(null, variant(), 1));

    assert(err.message.includes("resolveLines"), `got ${err}`);
  });
});
