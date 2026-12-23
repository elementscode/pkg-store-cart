import { Request, Response, db } from "@elements/app";
import { StoreCartHooks, StoreCartOptions, configure } from "./configure";
import { ResolvedLine } from "./models";

export const SECRET = "a secret only the tests know";

export const RESPONSE = {} as unknown as Response;

/* What the tests' resolveLines hook answers from: one entry per variant the store sells. */
const catalog = new Map<string, ResolvedLine>();

/* Adds a variant to the tests' catalog and returns its id. */
export function variant(fields: Partial<ResolvedLine> = {}): string {
  const variantId = fields.variantId ?? crypto.randomUUID();

  catalog.set(variantId, {
    variantId,
    title: "Dutch Oven",
    variantTitle: "5.5 qt / Moss",
    href: "/products/dutch-oven",
    photoUrl: "/photos/1?v=abc",
    photoWidth: 1600,
    photoHeight: 2000,
    photoAlt: "A green dutch oven",
    unitPriceCents: 12500,
    compareAtCents: null,
    available: 10,
    sku: "DO-55-MOSS",
    weightGrams: 5200,
    ...fields,
  });

  return variantId;
}

/* Changes what the catalog says about a variant, as a price or stock change would. */
export function change(variantId: string, fields: Partial<ResolvedLine>): void {
  const current = catalog.get(variantId);

  if (current) {
    catalog.set(variantId, { ...current, ...fields });
  }
}

/* Takes a variant out of the catalog, as archiving its product would. */
export function unlist(variantId: string): void {
  catalog.delete(variantId);
}

export function resolveFromCatalog(variantIds: string[]): ResolvedLine[] {
  const resolved: ResolvedLine[] = [];

  for (const variantId of variantIds) {
    const line = catalog.get(variantId);

    if (line) {
      resolved.push(line);
    }
  }

  return resolved;
}

/* Configures the cart as a store would: every action allowed, lines from the catalog. */
export function setUp(hooks: StoreCartHooks = {}, options: StoreCartOptions = {}): void {
  configure(
    { secret: SECRET, ...options },
    {
      authorize: () => undefined,
      resolveLines: resolveFromCatalog,
      ...hooks,
    },
  );
}

export function userId(): string {
  return crypto.randomUUID();
}

/* A request with a Cookie header, and nothing else a load function reads. */
export function request(cookie: string = "", query: Record<string, string> = {}): Request {
  return { params: {}, query, headers: { cookie } } as unknown as Request;
}

/* How many lines name a variant, in every cart. */
export function linesWith(variantId: string): number {
  return db.query<{ n: number }>`
    select count(*)::integer as n
    from storeCart.lines
    where variantId = ${variantId}
  `.firstOrThrow().n;
}

/* How many carts a user has, open or ordered. */
export function cartsOf(user: string): number {
  return db.query<{ n: number }>`
    select count(*)::integer as n
    from storeCart.carts
    where userId = ${user}
  `.firstOrThrow().n;
}
