import { AuthError, ForbiddenError, session, test, assert, equal, throws } from "@elements/app";
import { authorize, configure } from "./configure";
import { SECRET } from "./fixtures";
import { StoreCartAction } from "./models";

/* The roles each user holds, as an app's users table has them. */
const ROLES = new Map<string, string[]>();

/*
 * A stand-in for `@elements/auth`, which this package does not import.
 * requireRoles throws an AuthError when nobody is signed in and a
 * ForbiddenError when the signed-in user lacks a role, as the package's
 * does.
 */
const auth = {
  requireRoles(roles: string[]): void {
    if (!session.isLoggedIn()) {
      throw new AuthError();
    }

    const held = ROLES.get(session.userId()) ?? [];

    if (!roles.every((role) => held.includes(role))) {
      throw new ForbiddenError();
    }
  },
};

/* The authorize hook of the README's Setup, as it is written there. */
function readmeAuthorize(action: StoreCartAction): boolean {
  switch (action) {
    case StoreCartAction.Shop:
      return true;

    case StoreCartAction.Read:
      auth.requireRoles(["staff"]);

      return true;

    default:
      return false;
  }
}

function signIn(roles: string[]): void {
  const userId = crypto.randomUUID();

  ROLES.set(userId, roles);
  session.login(userId);
}

test("the readme's authorize example", () => {
  test("nobody is refused Read and allowed Shop", () => {
    configure({ secret: SECRET }, { authorize: readmeAuthorize });

    assert(throws(() => authorize(StoreCartAction.Read)) instanceof AuthError);
    authorize(StoreCartAction.Shop);
  });

  test("a signed-in user with no role is refused Read and allowed Shop", () => {
    configure({ secret: SECRET }, { authorize: readmeAuthorize });
    signIn([]);

    assert(throws(() => authorize(StoreCartAction.Read)) instanceof ForbiddenError);
    authorize(StoreCartAction.Shop);
  });

  test("a user who holds the staff role is allowed, and an action the example does not name is refused", () => {
    configure({ secret: SECRET }, { authorize: readmeAuthorize });
    signIn(["staff"]);

    authorize(StoreCartAction.Read);
    authorize(StoreCartAction.Shop);

    equal(readmeAuthorize(99 as StoreCartAction), false);
    assert(throws(() => authorize(99 as StoreCartAction)) instanceof ForbiddenError);
  });
});
