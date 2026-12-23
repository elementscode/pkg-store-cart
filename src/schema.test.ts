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

test("schema", () => {
  test("every cart status is stored and read back as written", () => {
    for (const status of CART_STATUSES) {
      const orderedAt = status === CartStatus.Ordered ? new Date(Date.now() + 1000) : null;

      const row = db.query<{ status: CartStatus }>`
        insert into storeCart.carts (
          status,
          orderedAt
        ) values (
          ${status}::storeCart.cartStatus,
          ${orderedAt}
        )
        returning status
      `.firstOrThrow();

      equal(row.status, status);
    }
  });

  test("a status that is not a label of the enum is refused", () => {
    refused(() => db.query`
      insert into storeCart.carts (
        status
      ) values (
        'abandoned'
      )
    `, "cart_status");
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
