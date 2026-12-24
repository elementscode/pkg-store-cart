import { test, equal } from "@elements/app";
import {
  Cart,
  CartLine,
  changeError,
  cookieValue,
  countOf,
  emptyCart,
  formatMoney,
  isLimited,
  itemCount,
  limitNote,
  mergeCart,
  subtotalOf,
  toCartLine,
} from "./models";

function line(variantId: string, requested: number, available: number = 10): CartLine {
  return toCartLine(
    {
      variantId,
      title: "Dutch Oven",
      variantTitle: "Moss",
      href: "/products/dutch-oven",
      photoUrl: null,
      photoWidth: null,
      photoHeight: null,
      photoAlt: "",
      unitPriceCents: 12500,
      compareAtCents: null,
      available,
      sku: "DO",
      weightGrams: 5200,
    },
    requested,
  );
}

function cartOf(lines: CartLine[]): Cart {
  return {
    id: "c1",
    token: "c1.sig",
    lines,
    subtotalCents: subtotalOf(lines),
    count: countOf(lines),
    cookie: "cart",
  };
}

test("models", () => {
  test("a line's quantity is what was asked for, limited to what is available", () => {
    equal(line("a", 2).quantity, 2);
    equal(line("a", 2).amountCents, 25000);
    equal(line("a", 6, 4).quantity, 4);
    equal(line("a", 6, 4).requestedQuantity, 6);
    equal(line("a", 6, 4).amountCents, 50000);
    equal(line("a", 3, 0).quantity, 0);
    equal(line("a", 3, -2).quantity, 0);
  });

  test("the subtotal and the count add up the lines", () => {
    const lines = [line("a", 2), line("b", 6, 4), line("c", 1, 0)];

    equal(subtotalOf(lines), 75000);
    equal(countOf(lines), 6);
    equal(subtotalOf([]), 0);
    equal(countOf([]), 0);
  });

  test("a limited line has a note, and a line that is not limited has none", () => {
    equal(isLimited(line("a", 2)), false);
    equal(limitNote(line("a", 2)), "");
    equal(isLimited(line("a", 6, 4)), true);
    equal(limitNote(line("a", 6, 4)), "Only 4 available");
    equal(limitNote(line("a", 6, 0)), "Sold out");
  });

  test("mergeCart keeps the object of a line that stays, and takes the new values", () => {
    const first = line("a", 1);
    const second = line("b", 1);
    const shown = cartOf([first, second]);
    const next = cartOf([line("a", 3), line("c", 2)]);

    next.id = "c2";
    next.token = "c2.sig";

    mergeCart(shown, next);

    equal(shown.lines.length, 2);
    equal(shown.lines[0] === first, true);
    equal(first.quantity, 3);
    equal(first.amountCents, 37500);
    equal(shown.lines[1].variantId, "c");
    equal(shown.count, 5);
    equal(shown.subtotalCents, 62500);
    equal(shown.id, "c2");
    equal(shown.token, "c2.sig");
  });

  test("mergeCart with an empty cart clears the lines and keeps the cookie's name", () => {
    const shown = cartOf([line("a", 1)]);

    mergeCart(shown, emptyCart());

    equal(shown.lines, []);
    equal(shown.id, null);
    equal(shown.token, null);
    equal(shown.count, 0);
    equal(shown.cookie, "cart");
  });

  test("money is written with its currency, and a count with its noun", () => {
    equal(formatMoney(125000), "$1,250.00");
    equal(formatMoney(5), "$0.05");
    equal(formatMoney(1999, "EUR"), "€19.99");
    equal(itemCount(0), "0 items");
    equal(itemCount(1), "1 item");
    equal(itemCount(12), "12 items");
  });

  test("a failed change says the error's own words, or a plain sentence with none", () => {
    equal(changeError(new Error("This item is sold out.")), "This item is sold out.");
    equal(changeError(new Error("")), "The cart could not be changed. Try again.");
    equal(changeError("gone"), "The cart could not be changed. Try again.");
  });

  test("cookieValue finds one cookie by its whole name", () => {
    equal(cookieValue("a=1; cart=abc.def; b=2", "cart"), "abc.def");
    equal(cookieValue("mycart=x; cart=y", "cart"), "y");
    equal(cookieValue("cart=a=b", "cart"), "a=b");
    equal(cookieValue("a=1", "cart"), null);
    equal(cookieValue("", "cart"), null);
  });
});
