import { db, test, assert, equal, throws } from "@elements/app";
import { CART_STATUSES, CartStatus } from "./models";

function openCart(userId: string | null = null): string {
  return db.query<{ id: string }>`
    insert into storeCart.carts (
      userId
    ) values (
      ${userId}
    )
    returning id
  `.firstOrThrow().id;
}

function addLine(cartId: string, variantId: string, quantity: number): void {
  db.query`
    insert into storeCart.lines (
      cartId,
      variantId,
      quantity
    ) values (
      ${cartId},
      ${variantId},
      ${quantity}
    )
  `;
}

function order(cartId: string): void {
  db.query`
    update storeCart.carts
    set
      status = 'ordered',
      orderedAt = now()
    where id = ${cartId}
  `;
}

function lineCount(cartId: string): number {
  return db.query<{ n: number }>`
    select count(*)::integer as n
    from storeCart.lines
    where cartId = ${cartId}
  `.firstOrThrow().n;
}

/* Checks that a statement is refused and that the database named the reason. */
function refused(call: () => unknown, reason: string): void {
  const err = throws(call);

  assert(err.message.toLowerCase().includes(reason.toLowerCase()), `expected "${reason}", got ${err}`);
}

/*
 * Each column that holds one of a list of values: the column, its check
 * constraint under the name Postgres stores, which is the migration's name
 * in snake_case, and the TypeScript enum that is the list.
 */
const VALUE_COLUMNS = [
  {
    column: "storeCart.carts.status",
    constraint: "carts_status_check",
    values: Object.values(CartStatus) as string[],
  },
];

/*
 * The values each check constraint of the package's tables allows, by the
 * constraint's stored name, in the order the migration lists them. The
 * tables are named in the query, because Elements converts a name written
 * in the SQL and passes a ${} value as it is.
 */
function allowedValues(): Record<string, string[]> {
  const rows = db.query<{ name: string; definition: string }>`
    select
      held.conname as name,
      pg_get_constraintdef(held.oid) as definition
    from pg_constraint as held
    where
      held.contype = 'c'
      and held.conrelid in (
        'storeCart.carts'::regclass
      )
  `.all();

  const allowed: Record<string, string[]> = {};

  for (const row of rows) {
    allowed[row.name] = [...row.definition.matchAll(/'((?:[^']|'')*)'::text/g)].map((found) => found[1]);
  }

  return allowed;
}

test("schema", () => {
  test("each check constraint allows exactly the values of its TypeScript enum", () => {
    const constraints = allowedValues();

    for (const each of VALUE_COLUMNS) {
      const allowed = constraints[each.constraint] ?? [];
      const where = `${each.column} (${each.constraint})`;

      for (const value of each.values) {
        equal(allowed.includes(value), true, `${where} does not allow "${value}", a value of the enum`);
      }

      for (const value of allowed) {
        equal(each.values.includes(value), true, `${where} allows "${value}", which the enum does not have`);
      }

      equal(allowed, each.values, `${where} lists its values in another order than the enum`);
    }
  });

  test("every cart status is stored and read back as written", () => {
    for (const status of CART_STATUSES) {
      const orderedAt = status === CartStatus.Ordered ? new Date(Date.now() + 1000) : null;

      const row = db.query<{ status: CartStatus }>`
        insert into storeCart.carts (
          status,
          orderedAt
        ) values (
          ${status},
          ${orderedAt}
        )
        returning status
      `.firstOrThrow();

      equal(row.status, status);
    }
  });

  test("a status outside the list is refused", () => {
    refused(() => db.query`
      insert into storeCart.carts (
        status
      ) values (
        'abandoned'
      )
    `, "carts_status_check");
  });

  test("an ordered cart says when, and an open cart has no such time", () => {
    refused(() => db.query`
      insert into storeCart.carts (
        status
      ) values (
        'ordered'
      )
    `, "carts_ordered_at");

    refused(() => db.query`
      insert into storeCart.carts (
        status,
        orderedAt
      ) values (
        'open',
        now()
      )
    `, "carts_ordered_at");
  });

  test("a cart is not ordered before it was made", () => {
    const cartId = openCart();

    refused(() => db.query`
      update storeCart.carts
      set
        status = 'ordered',
        orderedAt = createdAt - interval '1 second'
      where id = ${cartId}
    `, "carts_ordered_after_created");
  });

  test("a user has one open cart, and any number of ordered ones", () => {
    const userId = crypto.randomUUID();
    const first = openCart(userId);

    refused(() => openCart(userId), "carts_open_user");

    order(first);

    const second = openCart(userId);

    order(second);
    openCart(userId);
    openCart();
    openCart();
  });

  test("a line has a quantity above zero", () => {
    const cartId = openCart();

    refused(() => addLine(cartId, crypto.randomUUID(), 0), "lines_quantity");
    refused(() => addLine(cartId, crypto.randomUUID(), -2), "lines_quantity");
    equal(lineCount(cartId), 0);
  });

  test("a variant is one line of a cart", () => {
    const cartId = openCart();
    const variantId = crypto.randomUUID();

    addLine(cartId, variantId, 1);

    refused(() => addLine(cartId, variantId, 2), "lines_cart_variant");

    addLine(openCart(), variantId, 2);

    equal(lineCount(cartId), 1);
  });

  test("a line belongs to a cart that exists", () => {
    refused(() => addLine(crypto.randomUUID(), crypto.randomUUID(), 1), "foreign key");
  });

  test("the lines of an ordered cart cannot be added, changed or removed", () => {
    const cartId = openCart();
    const variantId = crypto.randomUUID();

    addLine(cartId, variantId, 2);
    order(cartId);

    refused(() => addLine(cartId, crypto.randomUUID(), 1), "was ordered");

    refused(() => db.query`
      update storeCart.lines
      set quantity = 5
      where cartId = ${cartId}
    `, "was ordered");

    refused(() => db.query`
      delete from storeCart.lines
      where cartId = ${cartId}
    `, "was ordered");

    equal(lineCount(cartId), 1);
  });

  test("an ordered cart does not open again, move to another user or change its time", () => {
    const cartId = openCart(crypto.randomUUID());

    order(cartId);

    refused(() => db.query`
      update storeCart.carts
      set
        status = 'open',
        orderedAt = null
      where id = ${cartId}
    `, "was ordered");

    refused(() => db.query`
      update storeCart.carts
      set userId = ${crypto.randomUUID()}
      where id = ${cartId}
    `, "was ordered");

    refused(() => db.query`
      update storeCart.carts
      set orderedAt = orderedAt + interval '1 day'
      where id = ${cartId}
    `, "was ordered");
  });

  test("deleting a cart removes its lines, ordered or not", () => {
    const open = openCart();
    const ordered = openCart();

    addLine(open, crypto.randomUUID(), 1);
    addLine(ordered, crypto.randomUUID(), 1);
    order(ordered);

    db.query`
      delete from storeCart.carts
      where id in (${open}, ${ordered})
    `;

    equal(lineCount(open), 0);
    equal(lineCount(ordered), 0);
  });
});
