import { test, assert, equal, throws } from "@elements/app";
import { createHmac } from "#crypto";
import { configure } from "./configure";
import { SECRET, request, setUp } from "./fixtures";
import { cartIdOf, signToken, tokenOf } from "./tokens";

const CART = "0193e0a0-1111-7222-8333-444455556666";

test("tokens", () => {
  test("a token is the cart id, a dot and a signature, and names its cart", () => {
    setUp();

    const token = signToken(CART);

    assert(token.startsWith(`${CART}.`), `got ${token}`);
    equal(token.split(".").length, 2);
    equal(cartIdOf(token), CART);
  });

  test("a changed id, a changed signature and a missing token name no cart", () => {
    setUp();

    const token = signToken(CART);
    const signature = token.slice(CART.length + 1);
    const other = "0193e0a0-1111-7222-8333-444455557777";

    equal(cartIdOf(`${other}.${signature}`), null);
    equal(cartIdOf(`${CART}.${signature.slice(0, -1)}A`), null);
    equal(cartIdOf(`${CART}.`), null);
    equal(cartIdOf(CART), null);
    equal(cartIdOf("not-an-id.abc"), null);
    equal(cartIdOf(""), null);
    equal(cartIdOf(null), null);
    equal(cartIdOf(undefined), null);
  });

  test("a token signed with another secret names no cart", () => {
    setUp();

    const token = signToken(CART);

    configure({ secret: "another secret" });

    equal(cartIdOf(token), null);
  });

  test("signing throws while the app passed no secret", () => {
    configure();

    const err = throws(() => signToken(CART));

    assert(err.message.includes("secret"), `got ${err}`);
  });

  test("with no secret, or one of only spaces, a token signed with that key is never read as a cart", () => {
    for (const secret of ["", "   ", undefined]) {
      const forged = `${CART}.${createHmac("sha256", secret ?? "").update(CART).digest("base64url")}`;

      configure({ secret }, { authorize: () => true });

      assert(throws(() => signToken(CART)).message.includes("secret"), `signToken with ${JSON.stringify(secret)}`);
      assert(throws(() => cartIdOf(forged)).message.includes("secret"), `cartIdOf with ${JSON.stringify(secret)}`);
      assert(throws(() => tokenOf(request(`cart=${forged}`))).message.includes("secret"), "tokenOf");
      assert(throws(() => cartIdOf(`${CART}.`)).message.includes("secret"), "a token with an empty signature");
      equal(cartIdOf(""), null);
      equal(tokenOf(request("")), null);

      // The same token is not a cart's once the app has a secret.
      setUp();

      equal(cartIdOf(forged), null);
      equal(tokenOf(request(`cart=${forged}`)), null);
      equal(cartIdOf(signToken(CART)), CART);
    }
  });

  test("tokenOf reads the token from the request's cookie, among other cookies", () => {
    setUp();

    const token = signToken(CART);

    equal(tokenOf(request(`theme=dark; cart=${token}; session=abc`)), token);
    equal(tokenOf(request(`cart=${token}`)), token);
    equal(tokenOf(request("theme=dark")), null);
    equal(tokenOf(request("")), null);
    equal(tokenOf(request(`cart=${CART}.forged`)), null);
    equal(tokenOf(request(`mycart=${token}`)), null);
  });

  test("tokenOf reads the cookie the app named", () => {
    setUp({}, { cookie: "basket", secret: SECRET });

    const token = signToken(CART);

    equal(tokenOf(request(`basket=${token}`)), token);
    equal(tokenOf(request(`cart=${token}`)), null);
  });
});
