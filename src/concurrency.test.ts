/**
 * These tests commit for real, because they run several database
 * transactions at once on separate connections: inside a test's own
 * transaction there is one connection, and the calls would run one after
 * the other. The file runs while no other test file is running, and each
 * test deletes the cart it committed.
 *
 * @test tx=false
 */
import { db, test, equal } from "@elements/app";
import { setUp, variant } from "./fixtures";
import { addLine, readCart, setQuantity } from "./services";

const RACERS = 8;

function removeCart(cartId: string | null): void {
  db.query`
    delete from storeCart.carts
    where id = ${cartId}
  `;
}

/* Runs a racer and returns the error it threw, or null. */
async function errorOf(racer: () => Promise<unknown>): Promise<string | null> {
  try {
    await racer();
  } catch (error) {
    return String(error);
  }

  return null;
}

test("store cart under concurrency", () => {
  test("adding a variant and setting its quantity in one cart at once all finish", async () => {
    setUp();

    const variantId = variant({ available: 10 });
    const cart = addLine(null, variantId, 1);

    try {
      // Adding a variant that is already a line locks the cart's row and
      // then the line's row. Setting a quantity that locked the line's row
      // and then the cart's would wait for an add that holds the cart and
      // waits for the line.
      const errors = await Promise.all(Array.from({ length: RACERS }, (unused, at) => {
        return errorOf(async () => {
          return at % 2 === 0 ? setQuantity(cart.token, variantId, 2) : addLine(cart.token, variantId, 1);
        });
      }));

      const after = readCart(cart.token);

      equal(errors.filter((error) => error !== null), []);
      equal(after.lines.length, 1);
      equal(after.lines[0].quantity >= 2 && after.lines[0].quantity <= 2 + RACERS / 2, true, String(after.lines[0].quantity));
    } finally {
      removeCart(cart.id);
    }
  });
});
