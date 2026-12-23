-- create store cart
--
-- A shopper's cart in its own schema. A row of storeCart.carts is one cart,
-- open while the shopper fills it and ordered once an order was placed from
-- it. Its storeCart.lines name a variant and a quantity. No price, title or
-- photo is stored: the app resolves a variant when the cart is read, so a
-- price change shows in every cart.
--
-- Every statement can run twice without error, and names only the storeCart
-- schema.

create schema if not exists storeCart;

-- open is a cart the shopper can still change. ordered is a cart an order
-- was placed from. It is kept so carts can be counted against orders.
do $$
begin
  create type storeCart.cartStatus as enum ('open', 'ordered');
exception
  when duplicate_object then null;
end;
$$;

create or replace function storeCart.touchUpdatedAt()
returns trigger
language plpgsql
as $$
begin
  new.updatedAt = now();
  return new;
end;
$$;

create table if not exists storeCart.carts (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),

  -- The id of the app's user the cart belongs to, such as an
  -- identity.users.id. It is null for a signed-out shopper, whose browser
  -- holds the cart's signed token. No foreign key, because the user is a
  -- row of another package.
  userId uuid,
  status storeCart.cartStatus not null default 'open',
  orderedAt timestamptz,

  -- An ordered cart says when, and an open cart has no such time.
  constraint cartsOrderedAt check ((status = 'ordered') = (orderedAt is not null)),
  constraint cartsOrderedAfterCreated check (orderedAt is null or orderedAt >= createdAt)
);

-- A user has one open cart. Signing in with a second one merges the two.
create unique index if not exists cartsOpenUser
  on storeCart.carts (userId)
  where status = 'open' and userId is not null;

create index if not exists cartsUserId on storeCart.carts (userId);

create index if not exists cartsCreatedAt on storeCart.carts (createdAt);

create or replace trigger cartsTouchUpdatedAt
  before update on storeCart.carts
  for each row execute function storeCart.touchUpdatedAt();

-- An ordered cart is a record of what was ordered from it. It never opens
-- again and never moves to another user.
create or replace function storeCart.checkCartKept()
returns trigger
language plpgsql
as $$
begin
  if old.status = 'ordered' and (
    new.status <> 'ordered'
    or new.orderedAt <> old.orderedAt
    or new.userId is distinct from old.userId
  ) then
    raise exception 'storeCart: cart % was ordered and cannot change', old.id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create or replace trigger cartsKept
  before update on storeCart.carts
  for each row execute function storeCart.checkCartKept();

create table if not exists storeCart.lines (
  id uuid primary key default uuidGenerateV7(),
  createdAt timestamptz not null default now(),
  updatedAt timestamptz not null default now(),
  cartId uuid not null references storeCart.carts (id) on delete cascade,

  -- The id of the variant in the app's catalog, such as a
  -- storeCatalog.variants.id. No foreign key, because the variant is a row
  -- of another package.
  variantId uuid not null,
  quantity integer not null,

  constraint linesQuantity check (quantity > 0),

  -- A variant is one line of a cart. Adding it again raises the quantity.
  constraint linesCartVariant unique (cartId, variantId)
);

create index if not exists linesCartId on storeCart.lines (cartId);

create index if not exists linesVariantId on storeCart.lines (variantId);

create or replace trigger linesTouchUpdatedAt
  before update on storeCart.lines
  for each row execute function storeCart.touchUpdatedAt();

-- Refuses a new or changed line on a cart that was ordered. The cart row is
-- locked for the check, so a line cannot be written while the cart is being
-- marked ordered.
create or replace function storeCart.checkCartOpen()
returns trigger
language plpgsql
as $$
declare
  cartStatus storeCart.cartStatus;
begin
  select status
  into cartStatus
  from storeCart.carts
  where id = new.cartId
  for update;

  if cartStatus = 'ordered' then
    raise exception 'storeCart: cart % was ordered and its lines cannot change', new.cartId
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

create or replace trigger linesCartOpen
  before insert or update on storeCart.lines
  for each row execute function storeCart.checkCartOpen();

-- Refuses removing a line from a cart that was ordered. Deleting the cart
-- itself still removes its lines, because the cart row is gone by then.
create or replace function storeCart.checkLineKept()
returns trigger
language plpgsql
as $$
begin
  if exists (
    select 1
    from storeCart.carts
    where
      id = old.cartId
      and status = 'ordered'
  ) then
    raise exception 'storeCart: cart % was ordered and its lines cannot change', old.cartId
      using errcode = 'check_violation';
  end if;

  return old;
end;
$$;

create or replace trigger linesKept
  before delete on storeCart.lines
  for each row execute function storeCart.checkLineKept();
