import { AuthError, ForbiddenError, session, test, assert, equal, throws } from "@elements/app";
import * as rpcs from "./rpc";
import { configure } from "./configure";
import { RESPONSE, SECRET, linesWith, request, resolveFromCatalog, variant } from "./fixtures";
import { StoreCartAction } from "./models";
import load from "./pages/cart";
import { cartAdd, cartCookie, cartOf, cartRead, cartRemove, cartSetQuantity } from "./rpc";
import { cartFacts } from "./services";

const NO_ID = "00000000-0000-4000-8000-000000000000";

const ACTIONS = [StoreCartAction.Shop, StoreCartAction.Read];

/* Every function a browser can reach, under the action it passes to the authorize hook. */
const GUARDED: Record<StoreCartAction, Record<string, () => unknown>> = {
  [StoreCartAction.Shop]: {
    "cart load": () => load(request(""), RESPONSE),
    cartOf: () => cartOf(request("")),
    cartCookie: () => cartCookie(),
    cartRead: () => cartRead(null),
    cartAdd: () => cartAdd(null, NO_ID, 1),
    cartSetQuantity: () => cartSetQuantity(null, NO_ID, 1),
    cartRemove: () => cartRemove(null, NO_ID),
  },

  [StoreCartAction.Read]: {
    cartFacts: () => cartFacts("2001-01-01", "2001-01-02"),
  },
};

/* One call of each action that returns when the hook allows it. */
const ALLOWED: Record<StoreCartAction, () => unknown> = {
  [StoreCartAction.Shop]: () => cartRead(null),
  [StoreCartAction.Read]: () => cartFacts("2001-01-01", "2001-01-02"),
};

/* Configures the cart with a hook that refuses one action and allows the other. */
function refuse(refused: StoreCartAction): void {
  session.login(crypto.randomUUID());

  configure({ secret: SECRET }, {
    resolveLines: resolveFromCatalog,
    authorize: (action) => {
      if (action === refused) {
        throw new ForbiddenError();
      }

      return true;
    },
  });
}

/* Checks that a hook which refuses one action refuses every function of
   that action, and no function of the other. */
function refusesOnly(refused: StoreCartAction): void {
  refuse(refused);

  for (const [name, call] of Object.entries(GUARDED[refused])) {
    const err = throws(call);

    assert(err instanceof ForbiddenError, `${name} threw ${err}`);
  }

  for (const action of ACTIONS) {
    if (action !== refused) {
      ALLOWED[action]();
    }
  }
}

test("authorize", () => {
  test("a hook that refuses Shop refuses the page, cartOf and every cart rpc, and not cartFacts", () => {
    refusesOnly(StoreCartAction.Shop);
  });

  test("a hook that refuses Read refuses cartFacts and nothing else", () => {
    refusesOnly(StoreCartAction.Read);
  });

  test("with nobody signed in and a hook that allows everyone, cartFacts refuses and the hook is not asked about it", () => {
    const asked: StoreCartAction[] = [];

    configure({ secret: SECRET }, {
      resolveLines: resolveFromCatalog,
      authorize: (action) => {
        asked.push(action);

        return true;
      },
    });

    const named = ACTIONS.flatMap((action) => Object.keys(GUARDED[action]));

    // Every @rpc function of the package is in the table, so a new one
    // cannot be left out of this test.
    for (const name of Object.keys(rpcs)) {
      assert(named.includes(name), `${name} is an rpc this test does not call`);
    }

    for (const [name, call] of Object.entries(GUARDED[StoreCartAction.Read])) {
      const err = throws(call);

      assert(err instanceof AuthError, `${name} threw ${err}`);
    }

    equal(asked, []);

    // A shopper with no account still has a cart.
    equal(cartRead(null).count, 0);
    equal(asked, [StoreCartAction.Shop]);
  });

  test("with no hook, every function of every action refuses", () => {
    session.login(crypto.randomUUID());
    configure({ secret: SECRET });

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(GUARDED[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
        assert(err.message.includes("pass an authorize function"), `${name} said ${err.message}`);
      }
    }
  });

  test("a refused add writes no line", () => {
    const oven = variant();

    refuse(StoreCartAction.Shop);

    assert(throws(() => cartAdd(null, oven, 1)) instanceof ForbiddenError, "the add is refused");
    equal(linesWith(oven), 0);
  });

  test("a hook that returns nothing is refused, and nothing is written", () => {
    const oven = variant();
    const nothing = (() => undefined) as unknown as () => boolean;

    session.login(crypto.randomUUID());
    configure({ secret: SECRET }, { resolveLines: resolveFromCatalog, authorize: nothing });

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(GUARDED[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }

    assert(throws(() => cartAdd(null, oven, 1)) instanceof ForbiddenError, "the add is refused");
    equal(linesWith(oven), 0);
  });

  test("an async hook that returns true is allowed", () => {
    const oven = variant();

    session.login(crypto.randomUUID());
    configure({ secret: SECRET }, { resolveLines: resolveFromCatalog, authorize: async () => true });

    equal(cartAdd(null, oven, 2).count, 2);
    equal(linesWith(oven), 1);

    for (const action of ACTIONS) {
      ALLOWED[action]();
    }
  });

  test("an async hook that returns false is refused, and nothing is written", () => {
    const oven = variant();

    session.login(crypto.randomUUID());
    configure({ secret: SECRET }, { resolveLines: resolveFromCatalog, authorize: async () => false });

    for (const action of ACTIONS) {
      for (const [name, call] of Object.entries(GUARDED[action])) {
        const err = throws(call);

        assert(err instanceof ForbiddenError, `${name} threw ${err}`);
      }
    }

    assert(throws(() => cartAdd(null, oven, 1)) instanceof ForbiddenError, "the add is refused");
    equal(linesWith(oven), 0);
  });

  test("an AuthError the hook throws is thrown on unchanged", () => {
    configure({ secret: SECRET }, {
      resolveLines: resolveFromCatalog,
      authorize: async () => {
        throw new AuthError();
      },
    });

    const err = throws(() => cartRead(null));

    assert(err instanceof AuthError, `got ${err}`);
  });

  test("a hook that takes no argument and returns true allows every action", () => {
    let asked = 0;

    session.login(crypto.randomUUID());

    configure({ secret: SECRET }, {
      resolveLines: resolveFromCatalog,
      authorize: () => {
        asked += 1;

        return true;
      },
    });

    for (const action of ACTIONS) {
      ALLOWED[action]();
    }

    equal(asked, ACTIONS.length);
  });
});
