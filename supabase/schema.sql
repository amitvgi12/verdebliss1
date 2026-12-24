-- ════════════════════════════════════════════════════
--  VerdeBliss — Idempotent Production Supabase Schema
--  Run this in: Supabase Dashboard → SQL Editor
--
--  Safe to run multiple times on an existing project.
--  It uses CREATE TABLE IF NOT EXISTS, ALTER TABLE ADD COLUMN IF NOT EXISTS,
--  DROP POLICY IF EXISTS, and DROP TRIGGER IF EXISTS to avoid duplicate-object
--  failures such as: relation "products" already exists.
-- ════════════════════════════════════════════════════

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- ── Core tables ─────────────────────────────────────
-- New installs use text product IDs to match static route/cart IDs.
-- Existing projects with uuid product IDs are preserved; the app checkout API
-- supports both uuid DB product IDs and static text fallback IDs.
create table if not exists public.products (
  id            text primary key,
  slug          text unique,
  name          text not null,
  description   text,
  price         numeric(10,2) not null check (price >= 0),
  mrp           numeric(10,2),
  price_valid_until timestamptz,
  category      text not null,
  skin_types    text[] default '{}',
  badges        text[] default '{}',
  ingredient    text,
  emoji         text,
  bg_color      text default '#EBF0E9',
  image_url     text,
  rating        numeric(3,2) check (rating between 0 and 5),
  review_count  int default 0 check (review_count >= 0),
  stock         int default 100 check (stock >= 0),
  active           boolean default true,
  created_at       timestamptz default now(),
  updated_at       timestamptz default now(),
  compliance_flags text[] default '{}',
  net_quantity     text,
  constraint products_mrp_gt_price_check check (mrp is null or mrp > price)
);

alter table public.products add column if not exists slug text;
alter table public.products add column if not exists description text;
alter table public.products add column if not exists price numeric(10,2);
alter table public.products add column if not exists mrp numeric(10,2);
alter table public.products add column if not exists price_valid_until timestamptz;
alter table public.products add column if not exists category text;
alter table public.products add column if not exists skin_types text[] default '{}';
alter table public.products add column if not exists badges text[] default '{}';
alter table public.products add column if not exists ingredient text;
alter table public.products add column if not exists emoji text;
alter table public.products add column if not exists bg_color text default '#EBF0E9';
alter table public.products add column if not exists image_url text;
alter table public.products add column if not exists rating numeric(3,2);
alter table public.products alter column rating drop default;
alter table public.products add column if not exists review_count int default 0;
alter table public.products add column if not exists stock int default 100;
alter table public.products add column if not exists active boolean default true;
alter table public.products add column if not exists created_at timestamptz default now();
alter table public.products add column if not exists updated_at timestamptz default now();
alter table public.products add column if not exists compliance_flags text[] default '{}';
-- Declared net content (Legal Metrology). Null until catalogue data is entered;
-- the PDP and Product JSON-LD omit the size rather than guess.
alter table public.products add column if not exists net_quantity text;

-- Existing projects may have had ad hoc MRP values added before the schema
-- owned the column. Keep invalid reference prices from blocking constraint
-- validation or leaking into storefront discount displays.
update public.products
   set mrp = null,
       price_valid_until = null,
       updated_at = now()
 where mrp is not null
   and mrp <= price;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.products'::regclass
      and conname = 'products_mrp_gt_price_check'
  ) then
    alter table public.products
      add constraint products_mrp_gt_price_check
      check (mrp is null or mrp > price)
      not valid;
  end if;
end $$;

alter table public.products validate constraint products_mrp_gt_price_check;

create unique index if not exists products_slug_unique_idx on public.products (slug) where slug is not null;
create index if not exists products_active_idx on public.products (active);

create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  full_name   text,
  avatar_url  text,
  skin_type   text,
  points      int default 0 check (points >= 0),
  tier        text default 'Green Leaf',
  is_staff    boolean default false,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

alter table public.profiles add column if not exists full_name text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists skin_type text;
alter table public.profiles add column if not exists points int default 0;
alter table public.profiles add column if not exists tier text default 'Green Leaf';
alter table public.profiles add column if not exists is_staff boolean default false;
alter table public.profiles add column if not exists created_at timestamptz default now();
alter table public.profiles add column if not exists updated_at timestamptz default now();

create table if not exists public.orders (
  id                uuid primary key default uuid_generate_v4(),
  user_id           uuid references public.profiles on delete set null,
  status            text default 'Processing',
  subtotal          numeric(10,2) not null default 0,
  shipping          numeric(10,2) not null default 0,
  total             numeric(10,2) not null check (total >= 0),
  points_earned     int default 0 check (points_earned >= 0),
  items             jsonb not null default '[]'::jsonb,
  address           jsonb,
  payment_id        text,
  payment_order_id  text,
  payment_method    text,
  payment_status    text default 'pending',
  created_at        timestamptz default now(),
  updated_at        timestamptz default now()
);

alter table public.orders add column if not exists user_id uuid references public.profiles on delete set null;
alter table public.orders add column if not exists status text default 'Processing';
alter table public.orders add column if not exists subtotal numeric(10,2) not null default 0;
alter table public.orders add column if not exists shipping numeric(10,2) not null default 0;
alter table public.orders add column if not exists total numeric(10,2) not null default 0;
alter table public.orders add column if not exists points_earned int default 0;
alter table public.orders add column if not exists items jsonb not null default '[]'::jsonb;
alter table public.orders add column if not exists address jsonb;
alter table public.orders add column if not exists payment_id text;
alter table public.orders add column if not exists payment_order_id text;
alter table public.orders add column if not exists payment_method text;
alter table public.orders add column if not exists payment_status text default 'pending';
alter table public.orders add column if not exists created_at timestamptz default now();
alter table public.orders add column if not exists updated_at timestamptz default now();

-- Delivery tracking fields (courier integration)
alter table public.orders add column if not exists tracking_id text;
alter table public.orders add column if not exists courier_partner text;
alter table public.orders add column if not exists tracking_url text;
alter table public.orders add column if not exists estimated_delivery date;
alter table public.orders add column if not exists shipped_at timestamptz;
alter table public.orders add column if not exists out_for_delivery_at timestamptz;
alter table public.orders add column if not exists delivered_at timestamptz;


-- Pending checkout session created before opening Razorpay. Verification and
-- webhooks use this server-owned snapshot instead of trusting browser cart data.
create table if not exists public.checkout_sessions (
  id                  uuid primary key default uuid_generate_v4(),
  user_id             uuid references public.profiles on delete set null,
  status              text not null default 'pending',
  razorpay_order_id   text not null,
  receipt             text,
  subtotal            numeric(10,2) not null default 0,
  shipping            numeric(10,2) not null default 0,
  total               numeric(10,2) not null default 0,
  amount_paise        int not null default 0,
  currency            text not null default 'INR',
  cart_snapshot       jsonb not null default '[]'::jsonb,
  address             jsonb not null default '{}'::jsonb,
  expires_at          timestamptz,
  completed_order_id  uuid references public.orders on delete set null,
  payment_id          text,
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);

alter table public.checkout_sessions add column if not exists user_id uuid references public.profiles on delete set null;
alter table public.checkout_sessions add column if not exists status text not null default 'pending';
alter table public.checkout_sessions add column if not exists razorpay_order_id text;
alter table public.checkout_sessions add column if not exists receipt text;
alter table public.checkout_sessions add column if not exists subtotal numeric(10,2) not null default 0;
alter table public.checkout_sessions add column if not exists shipping numeric(10,2) not null default 0;
alter table public.checkout_sessions add column if not exists total numeric(10,2) not null default 0;
alter table public.checkout_sessions add column if not exists amount_paise int not null default 0;
alter table public.checkout_sessions add column if not exists currency text not null default 'INR';
alter table public.checkout_sessions add column if not exists cart_snapshot jsonb not null default '[]'::jsonb;
alter table public.checkout_sessions add column if not exists address jsonb not null default '{}'::jsonb;
alter table public.checkout_sessions add column if not exists expires_at timestamptz;
alter table public.checkout_sessions add column if not exists completed_order_id uuid references public.orders on delete set null;
alter table public.checkout_sessions add column if not exists payment_id text;
alter table public.checkout_sessions add column if not exists created_at timestamptz default now();
alter table public.checkout_sessions add column if not exists updated_at timestamptz default now();

create unique index if not exists checkout_sessions_razorpay_order_unique_idx
  on public.checkout_sessions (razorpay_order_id)
  where razorpay_order_id is not null;
create unique index if not exists checkout_sessions_payment_id_unique_idx
  on public.checkout_sessions (payment_id)
  where payment_id is not null;
create index if not exists checkout_sessions_status_idx on public.checkout_sessions (status);

create unique index if not exists orders_payment_id_unique_idx
  on public.orders (payment_id)
  where payment_id is not null;
create unique index if not exists orders_payment_order_id_unique_idx
  on public.orders (payment_order_id)
  where payment_order_id is not null and payment_status = 'paid';

create table if not exists public.order_items (
  id            uuid primary key default uuid_generate_v4(),
  order_id      uuid not null references public.orders on delete cascade,
  product_id    text,
  product_name  text not null,
  quantity      int not null check (quantity > 0),
  unit_price    numeric(10,2) not null check (unit_price >= 0),
  line_total    numeric(10,2) not null check (line_total >= 0),
  created_at    timestamptz default now()
);

-- If an older order_items.product_id was created as uuid or with a product FK,
-- make it flexible enough to store either DB uuid IDs or static text fallback IDs.
do $$
declare
  fk record;
begin
  for fk in
    select conname
    from pg_constraint
    where conrelid = 'public.order_items'::regclass
      and contype = 'f'
      and pg_get_constraintdef(oid) ilike '%product_id%'
  loop
    execute format('alter table public.order_items drop constraint if exists %I', fk.conname);
  end loop;
end $$;

alter table public.order_items add column if not exists product_id text;
alter table public.order_items alter column product_id type text using product_id::text;
alter table public.order_items add column if not exists product_name text;
alter table public.order_items add column if not exists quantity int default 1;
alter table public.order_items add column if not exists unit_price numeric(10,2) default 0;
alter table public.order_items add column if not exists line_total numeric(10,2) default 0;
alter table public.order_items add column if not exists created_at timestamptz default now();

create table if not exists public.payment_events (
  id                   uuid primary key default uuid_generate_v4(),
  order_id             uuid references public.orders on delete cascade,
  provider             text not null,
  provider_order_id    text,
  provider_payment_id  text,
  event_type           text not null,
  amount               numeric(10,2),
  currency             text default 'INR',
  verified             boolean default false,
  payload              jsonb default '{}',
  created_at           timestamptz default now()
);


create index if not exists payment_events_provider_order_idx on public.payment_events (provider_order_id);
create index if not exists payment_events_provider_payment_idx on public.payment_events (provider_payment_id);
create unique index if not exists payment_events_unique_event_idx
  on public.payment_events (provider, provider_order_id, provider_payment_id, event_type)
  where provider_order_id is not null and provider_payment_id is not null;

create table if not exists public.loyalty_ledger (
  id            uuid primary key default uuid_generate_v4(),
  user_id       uuid not null references public.profiles on delete cascade,
  order_id      uuid references public.orders on delete set null,
  event_type    text not null,
  points_delta  int not null,
  reason        text,
  created_at    timestamptz default now()
);

create unique index if not exists loyalty_ledger_order_event_unique_idx
  on public.loyalty_ledger (order_id, event_type)
  where order_id is not null;


create table if not exists public.inventory_movements (
  id          uuid primary key default uuid_generate_v4(),
  order_id    uuid references public.orders on delete set null,
  product_id  text not null,
  quantity    int not null,
  movement    text not null,
  reason      text,
  created_at  timestamptz default now()
);

create index if not exists inventory_movements_order_idx on public.inventory_movements (order_id);
create index if not exists inventory_movements_product_idx on public.inventory_movements (product_id);

create table if not exists public.wishlist (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid references public.profiles on delete cascade,
  product_id  text not null,
  created_at  timestamptz default now(),
  unique(user_id, product_id)
);

create table if not exists public.reviews (
  id                 uuid primary key default uuid_generate_v4(),
  product_id         text not null,
  user_id            uuid references public.profiles on delete set null,
  order_item_id      uuid references public.order_items on delete set null,
  verified_purchase  boolean default false,
  review_source      text default 'organic' not null,
  source_disclosure  text,
  rating             int check (rating between 1 and 5),
  title              text,
  body               text,
  approved           boolean default false,
  created_at         timestamptz default now(),
  updated_at         timestamptz default now()
);

alter table public.reviews add column if not exists title text;
alter table public.reviews add column if not exists approved boolean default false;
alter table public.reviews add column if not exists updated_at timestamptz default now();
alter table public.reviews add column if not exists order_item_id uuid references public.order_items on delete set null;
alter table public.reviews add column if not exists verified_purchase boolean default false;
alter table public.reviews add column if not exists review_source text default 'organic';
alter table public.reviews add column if not exists source_disclosure text;
update public.reviews
   set review_source = case
     when verified_purchase is true then 'verified_purchase'
     else 'organic'
   end
 where review_source is null
    or trim(review_source) = ''
    or review_source not in ('verified_purchase', 'organic', 'sampling', 'pr_unit');
alter table public.reviews alter column review_source set default 'organic';
alter table public.reviews alter column review_source set not null;
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.reviews'::regclass
      and conname = 'reviews_review_source_check'
  ) then
    alter table public.reviews
      add constraint reviews_review_source_check
      check (review_source in ('verified_purchase', 'organic', 'sampling', 'pr_unit'))
      not valid;
  end if;
end $$;
alter table public.reviews validate constraint reviews_review_source_check;
create unique index if not exists reviews_one_per_user_product_idx
  on public.reviews (user_id, product_id)
  where user_id is not null;
create index if not exists reviews_approved_product_source_idx
  on public.reviews (product_id, review_source)
  where approved = true;

create table if not exists public.addresses (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid references public.profiles on delete cascade,
  label       text default 'Home',
  line1       text not null,
  line2       text,
  city        text not null,
  state       text not null,
  pincode     text not null,
  is_default  boolean default false,
  created_at  timestamptz default now()
);

create table if not exists public.refunds (
  id          uuid primary key default uuid_generate_v4(),
  user_id     uuid references public.profiles on delete set null,
  order_id    uuid references public.orders on delete set null,
  reason      text not null,
  details     jsonb default '{}',
  status      text default 'requested',
  response    text,
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

alter table public.refunds add column if not exists details jsonb default '{}';
alter table public.refunds add column if not exists response text;
alter table public.refunds add column if not exists updated_at timestamptz default now();


create unique index if not exists refunds_one_open_request_per_order_idx
  on public.refunds (order_id)
  where order_id is not null and status in ('requested','reviewing','approved');

-- Public reviewer name (first name + initial), stored with the review. Profile
-- names are private, so the storefront must not read them.
alter table public.reviews add column if not exists display_name text;
update public.reviews r
   set display_name = left(parts[1], 30)
     || case when array_length(parts, 1) > 1
          then ' ' || upper(left(parts[array_length(parts, 1)], 1)) || '.' else '' end
  from (
    select id, regexp_split_to_array(trim(full_name), '\s+') as parts
    from public.profiles
    where trim(coalesce(full_name, '')) <> '' and full_name !~ '[@0-9]'
  ) p
 where r.user_id = p.id
   and r.display_name is null;

-- Length limits for text that customers write straight through the REST API.
-- Profile names are shortened first: every loyalty update rewrites the profile
-- row, so an over-long old value would make a paid order fail. The other limits
-- stay NOT VALID on purpose: they bind new writes and leave old rows alone.
update public.profiles
   set full_name = left(full_name, 120),
       avatar_url = left(avatar_url, 2048),
       skin_type = left(skin_type, 60)
 where char_length(full_name) > 120
    or char_length(avatar_url) > 2048
    or char_length(skin_type) > 60;

alter table public.reviews drop constraint if exists reviews_display_name_length_check;
alter table public.reviews add constraint reviews_display_name_length_check
  check (char_length(display_name) <= 60);
alter table public.profiles drop constraint if exists profiles_text_length_check;
alter table public.profiles add constraint profiles_text_length_check check (
  char_length(coalesce(full_name, '')) <= 120
  and char_length(coalesce(avatar_url, '')) <= 2048
  and char_length(coalesce(skin_type, '')) <= 60
);
alter table public.addresses drop constraint if exists addresses_text_length_check;
alter table public.addresses add constraint addresses_text_length_check check (
  char_length(coalesce(label, '')) <= 60
  and char_length(line1) <= 200
  and char_length(coalesce(line2, '')) <= 200
  and char_length(city) <= 100
  and char_length(state) <= 100
  and char_length(pincode) <= 12
) not valid;
alter table public.wishlist drop constraint if exists wishlist_product_id_length_check;
alter table public.wishlist add constraint wishlist_product_id_length_check
  check (char_length(product_id) <= 64) not valid;

create table if not exists public.contact_tickets (
  id          uuid primary key default uuid_generate_v4(),
  name        text not null,
  email       text not null,
  topic       text default 'Other',
  message     text not null,
  source      text default 'website_contact_form',
  status      text default 'new',
  created_at  timestamptz default now(),
  updated_at  timestamptz default now()
);

create table if not exists public.customer_consents (
  id            uuid primary key default uuid_generate_v4(),
  email         text not null,
  consent_type  text not null,
  source        text,
  consented     boolean default false,
  consented_at  timestamptz,
  revoked_at    timestamptz,
  confirmation_token_hash text,
  confirmation_sent_at timestamptz,
  confirmation_expires_at timestamptz,
  confirmed_at  timestamptz,
  created_at    timestamptz default now(),
  unique(email, consent_type)
);

alter table public.customer_consents add column if not exists source text;
alter table public.customer_consents add column if not exists consented boolean default false;
alter table public.customer_consents alter column consented set default false;
alter table public.customer_consents add column if not exists consented_at timestamptz;
alter table public.customer_consents alter column consented_at drop default;
alter table public.customer_consents add column if not exists revoked_at timestamptz;
alter table public.customer_consents add column if not exists confirmation_token_hash text;
alter table public.customer_consents add column if not exists confirmation_sent_at timestamptz;
alter table public.customer_consents add column if not exists confirmation_expires_at timestamptz;
alter table public.customer_consents add column if not exists confirmed_at timestamptz;

create index if not exists customer_consents_confirmation_token_idx
  on public.customer_consents (confirmation_token_hash)
  where confirmation_token_hash is not null;


create table if not exists public.api_rate_limits (
  key         text primary key,
  count       int not null default 0,
  reset_at    timestamptz not null,
  updated_at  timestamptz default now()
);

-- Webhook reconciliation DLQ. Razorpay sends a webhook, signature verifies, and
-- recordPaymentEvent succeeds — but completing the order fails (e.g. session
-- already completed, stock changed, transient DB error). The event is durably
-- captured here so an ops cron / admin UI can retry or investigate without
-- racing Razorpay's retry behaviour.
create table if not exists public.payment_reconciliation_failures (
  id                   uuid primary key default uuid_generate_v4(),
  provider             text not null default 'razorpay',
  event_type           text not null,
  provider_order_id    text,
  provider_payment_id  text,
  payload              jsonb default '{}',
  failure_reason       text,
  resolved             boolean default false,
  resolved_at          timestamptz,
  resolved_by          text,
  retry_count          int default 0,
  last_retry_at        timestamptz,
  created_at           timestamptz default now()
);

create index if not exists payment_reconciliation_failures_unresolved_idx
  on public.payment_reconciliation_failures (created_at)
  where resolved = false;
create index if not exists payment_reconciliation_failures_provider_payment_idx
  on public.payment_reconciliation_failures (provider_payment_id);



create or replace function public.check_api_rate_limit(
  p_key text,
  p_limit int,
  p_window_seconds int
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_allowed boolean;
begin
  if p_limit <= 0 then
    return false;
  end if;

  insert into public.api_rate_limits (key, count, reset_at, updated_at)
  values (p_key, 1, now() + make_interval(secs => greatest(p_window_seconds, 1)), now())
  on conflict (key) do update set
    count = case
      when public.api_rate_limits.reset_at <= now() then 1
      else public.api_rate_limits.count + 1
    end,
    reset_at = case
      when public.api_rate_limits.reset_at <= now()
        then now() + make_interval(secs => greatest(p_window_seconds, 1))
      else public.api_rate_limits.reset_at
    end,
    updated_at = now()
  returning count <= p_limit into v_allowed;

  return coalesce(v_allowed, false);
end;
$$;

revoke all on function public.check_api_rate_limit(text, int, int) from public, anon, authenticated;
grant execute on function public.check_api_rate_limit(text, int, int) to service_role;

-- ── Helper functions ────────────────────────────────
create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and is_staff = true
  );
$$;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ── Triggers: dropped first so schema.sql is re-runnable ────────────
drop trigger if exists trg_products_updated_at on public.products;
create trigger trg_products_updated_at before update on public.products
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at before update on public.profiles
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_orders_updated_at on public.orders;
create trigger trg_orders_updated_at before update on public.orders
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_checkout_sessions_updated_at on public.checkout_sessions;
create trigger trg_checkout_sessions_updated_at before update on public.checkout_sessions
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_reviews_updated_at on public.reviews;
create trigger trg_reviews_updated_at before update on public.reviews
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_refunds_updated_at on public.refunds;
create trigger trg_refunds_updated_at before update on public.refunds
  for each row execute procedure public.touch_updated_at();

drop trigger if exists trg_contact_tickets_updated_at on public.contact_tickets;
create trigger trg_contact_tickets_updated_at before update on public.contact_tickets
  for each row execute procedure public.touch_updated_at();

-- ── Auto-create profile on signup ────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, avatar_url, skin_type)
  values (
    new.id,
    -- Sign-up metadata is chosen by the visitor: keep it within the column limits.
    left(new.raw_user_meta_data->>'full_name', 120),
    left(new.raw_user_meta_data->>'avatar_url', 2048),
    left(new.raw_user_meta_data->>'skin_type', 60)
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ── Loyalty: tier rules in ONE place ─────────────────
-- Mirrored in lib/loyalty.ts (TS side). When you change a threshold here,
-- update the TS helper too. There's a regression test in tests/loyalty.test.ts.
create or replace function public.tier_for_points(p_points int)
returns text
language sql
immutable
as $$
  select case
    when coalesce(p_points, 0) >= 1500 then 'Platinum Alchemist'
    when coalesce(p_points, 0) >= 500 then 'Gold Botanist'
    else 'Green Leaf'
  end;
$$;

grant execute on function public.tier_for_points(int) to public, anon, authenticated, service_role;

create or replace function public.apply_loyalty_points(
  p_user_id uuid,
  p_points int
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_points <= 0 then
    return;
  end if;

  update public.profiles
  set points = points + p_points,
      tier = public.tier_for_points(points + p_points),
      updated_at = now()
  where id = p_user_id;
end;
$$;

revoke all on function public.apply_loyalty_points(uuid, int) from public, anon, authenticated;
grant execute on function public.apply_loyalty_points(uuid, int) to service_role;


-- Keep customer-editable profile fields separate from loyalty/staff fields.
-- Recognise the service role via the legacy GUC *or* the request.jwt.claims JSON
-- (PostgREST v10+ sets only the JSON). Direct DB sessions (dashboard/SQL editor)
-- are trusted. See migrations/20260923001000_order_lifecycle_loyalty.sql.
create or replace function public.protect_profile_privileged_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_request_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    ''
  );
begin
  if (old.points is distinct from new.points)
     or (old.tier is distinct from new.tier)
     or (old.is_staff is distinct from new.is_staff) then
    if session_user not in ('postgres', 'supabase_admin')
       and v_request_role <> 'service_role'
       and not public.is_staff() then
      raise exception 'Direct updates to profile points, tier, or staff status are not allowed';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_profiles_protect_privileged_fields on public.profiles;
create trigger trg_profiles_protect_privileged_fields
  before update on public.profiles
  for each row execute procedure public.protect_profile_privileged_fields();

create or replace function public.update_profile_basics(
  p_full_name text,
  p_avatar_url text,
  p_skin_type text
) returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  updated_profile public.profiles;
begin
  update public.profiles
  set full_name = nullif(left(trim(p_full_name), 120), ''),
      avatar_url = nullif(left(trim(p_avatar_url), 2048), ''),
      skin_type = nullif(left(trim(p_skin_type), 60), ''),
      updated_at = now()
  where id = auth.uid()
  returning * into updated_profile;

  if updated_profile.id is null then
    raise exception 'Profile not found';
  end if;

  return updated_profile;
end;
$$;

revoke all on function public.update_profile_basics(text, text, text) from public, anon;
grant execute on function public.update_profile_basics(text, text, text) to authenticated;

-- Atomic stock reservation used by the service-role checkout API. Product IDs
-- are compared as text so existing UUID product tables and text-ID installs are
-- both supported.
create or replace function public.reserve_inventory_for_order(
  p_order_id uuid,
  p_items jsonb
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  item jsonb;
  affected int;
begin
  -- Fixed order: two carts with the same products must lock rows the same way.
  for item in select value from jsonb_array_elements(p_items) order by value->>'id'
  loop
    update public.products
    set stock = stock - greatest((item->>'qty')::int, 0),
        updated_at = now()
    where id::text = item->>'id'
      and stock >= greatest((item->>'qty')::int, 0);

    get diagnostics affected = row_count;
    if affected = 0 then
      raise exception 'Insufficient stock for product %', item->>'id';
    end if;

    insert into public.inventory_movements (order_id, product_id, quantity, movement, reason)
    values (p_order_id, item->>'id', -greatest((item->>'qty')::int, 0), 'reserve', 'checkout');
  end loop;
end;
$$;

revoke all on function public.reserve_inventory_for_order(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.reserve_inventory_for_order(uuid, jsonb) to service_role;


-- Atomic order finalisation used by the service-role checkout API. This keeps
-- payment reconciliation, stock reservation, order line items, and loyalty
-- points inside one database transaction. If any step fails, Postgres rolls back
-- the entire function call.
create or replace function public.finalize_commerce_order(
  p_user_id uuid,
  p_status text,
  p_payment_status text,
  p_payment_method text,
  p_payment_id text,
  p_payment_order_id text,
  p_address jsonb,
  p_items jsonb,
  p_subtotal numeric,
  p_shipping numeric,
  p_total numeric,
  p_points_to_earn int,
  p_award_points boolean,
  p_raw_payment_payload jsonb
) returns table(order_id uuid, points_awarded boolean, idempotent boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order_id uuid;
  v_existing record;
  v_item jsonb;
  v_qty int;
  v_line_total numeric;
  v_provider text;
  v_points int := greatest(coalesce(p_points_to_earn, 0), 0);
  v_stock_rows int;
  v_ledger_rows int;
begin
  if coalesce(trim(p_payment_id), '') = '' then
    raise exception 'Payment id is required';
  end if;

  select id, coalesce(points_earned, 0) as points_earned
  into v_existing
  from public.orders
  where payment_id = p_payment_id
  limit 1;

  if v_existing.id is not null then
    order_id := v_existing.id;
    points_awarded := v_existing.points_earned > 0;
    idempotent := true;
    return next;
    return;
  end if;

  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Order items are required';
  end if;

  insert into public.orders (
    user_id, status, subtotal, shipping, total, points_earned, items, address,
    payment_id, payment_order_id, payment_method, payment_status
  ) values (
    p_user_id,
    coalesce(nullif(trim(p_status), ''), 'Processing'),
    round(coalesce(p_subtotal, 0), 2),
    round(coalesce(p_shipping, 0), 2),
    round(coalesce(p_total, 0), 2),
    case when coalesce(p_award_points, false) and p_user_id is not null then v_points else 0 end,
    p_items,
    coalesce(p_address, '{}'::jsonb),
    p_payment_id,
    nullif(trim(coalesce(p_payment_order_id, '')), ''),
    nullif(trim(coalesce(p_payment_method, '')), ''),
    coalesce(nullif(trim(p_payment_status), ''), 'pending')
  ) returning id into v_order_id;

  -- Fixed order: two carts with the same products must lock rows the same way,
  -- or concurrent checkouts can deadlock and one paid order fails.
  for v_item in select value from jsonb_array_elements(p_items) order by value->>'id'
  loop
    v_qty := greatest(coalesce((v_item->>'qty')::int, 0), 0);
    if v_qty <= 0 then
      raise exception 'Invalid quantity for product %', v_item->>'id';
    end if;

    update public.products
    set stock = stock - v_qty,
        updated_at = now()
    where id::text = v_item->>'id'
      and stock >= v_qty;

    get diagnostics v_stock_rows = row_count;
    if v_stock_rows = 0 then
      raise exception 'Insufficient stock for product %', v_item->>'id';
    end if;

    v_line_total := round(coalesce((v_item->>'price')::numeric, 0) * v_qty, 2);

    insert into public.order_items (order_id, product_id, product_name, quantity, unit_price, line_total)
    values (
      v_order_id,
      v_item->>'id',
      coalesce(nullif(v_item->>'name', ''), 'Product'),
      v_qty,
      round(coalesce((v_item->>'price')::numeric, 0), 2),
      v_line_total
    );

    insert into public.inventory_movements (order_id, product_id, quantity, movement, reason)
    values (v_order_id, v_item->>'id', -v_qty, 'reserve', 'checkout_finalised');
  end loop;

  v_provider := case when lower(coalesce(p_payment_method, '')) = 'cash on delivery' then 'cod' else 'razorpay' end;

  insert into public.payment_events (
    order_id, provider, provider_order_id, provider_payment_id, event_type,
    amount, currency, verified, payload
  ) values (
    v_order_id,
    v_provider,
    nullif(trim(coalesce(p_payment_order_id, '')), ''),
    p_payment_id,
    coalesce(nullif(trim(p_payment_status), ''), 'pending'),
    round(coalesce(p_total, 0), 2),
    'INR',
    p_payment_status = 'paid',
    coalesce(p_raw_payment_payload, '{}'::jsonb)
  ) on conflict do nothing;

  points_awarded := false;
  if coalesce(p_award_points, false) and p_user_id is not null and v_points > 0 then
    insert into public.loyalty_ledger (user_id, order_id, event_type, points_delta, reason)
    values (p_user_id, v_order_id, 'order_payment_verified', v_points, 'Verified payment ' || p_payment_id)
    on conflict do nothing;

    -- Credit the balance ONLY when the ledger row was actually written. The
    -- insert above suppresses conflicts; incrementing points regardless let
    -- profiles.points drift above the sum of the ledger with no way to
    -- reconcile the difference.
    get diagnostics v_ledger_rows = row_count;
    if v_ledger_rows > 0 then
      update public.profiles
      set points = points + v_points,
          tier = public.tier_for_points(points + v_points),
          updated_at = now()
      where id = p_user_id;

      points_awarded := true;
    end if;
  end if;

  order_id := v_order_id;
  idempotent := false;
  return next;
end;
$$;

revoke all on function public.finalize_commerce_order(uuid, text, text, text, text, text, jsonb, jsonb, numeric, numeric, numeric, int, boolean, jsonb) from public, anon, authenticated;
grant execute on function public.finalize_commerce_order(uuid, text, text, text, text, text, jsonb, jsonb, numeric, numeric, numeric, int, boolean, jsonb) to service_role;

-- ── COD velocity (RTO abuse control) ────────────────────────────────
-- assessCodRisk() in lib/cod-risk.ts is pure and stateless, so it cannot see
-- order history. This is the DB half: recent COD count, still-open COD count,
-- and prior failed/returned deliveries for a phone or email. The API routes
-- repeat and previously-failed buyers to manual verification instead of
-- auto-accepting every COD order.
create index if not exists orders_cod_phone_created_idx
  on public.orders ((address->>'phone'), created_at desc)
  where payment_method = 'Cash on Delivery';

create index if not exists orders_cod_email_created_idx
  on public.orders ((address->>'email'), created_at desc)
  where payment_method = 'Cash on Delivery';

-- The phone and email on an order are not verified, so anyone can type somebody
-- else's. With p_own_orders_only (the buyer is signed in with that confirmed
-- email) open and recent orders count only when they belong to the buyer.
-- A failed order is a parcel that shipped and came back. An order cancelled
-- before dispatch cost nothing and must not lock a customer out of COD.
drop function if exists public.check_cod_velocity(text, text, int);
create or replace function public.check_cod_velocity(
  p_phone text,
  p_email text,
  p_window_days int default 30,
  p_user_id uuid default null,
  p_own_orders_only boolean default false
) returns table(
  recent_orders int,
  open_orders int,
  failed_orders int
)
language sql
stable
security definer
set search_path = public
as $$
  with scoped as (
    select
      lower(coalesce(status, '')) as status,
      shipped_at,
      (p_user_id is not null and user_id = p_user_id)
        or not coalesce(p_own_orders_only, false) as counts_as_buyer
    from public.orders
    where payment_method = 'Cash on Delivery'
      and created_at > now() - make_interval(days => greatest(coalesce(p_window_days, 30), 1))
      and (
        (p_user_id is not null and user_id = p_user_id)
        or
        (nullif(trim(coalesce(p_phone, '')), '') is not null
          and address->>'phone' = trim(p_phone))
        or
        (nullif(trim(coalesce(p_email, '')), '') is not null
          and lower(address->>'email') = lower(trim(p_email)))
      )
  )
  select
    count(*) filter (where counts_as_buyer)::int as recent_orders,
    count(*) filter (
      where counts_as_buyer
        and status not in ('delivered', 'cancelled', 'returned', 'refunded')
    )::int as open_orders,
    count(*) filter (
      where status in ('returned', 'rto', 'delivery failed')
         or (status = 'cancelled' and shipped_at is not null)
    )::int as failed_orders
  from scoped;
$$;

revoke all on function public.check_cod_velocity(text, text, int, uuid, boolean) from public, anon, authenticated;
grant execute on function public.check_cod_velocity(text, text, int, uuid, boolean) to service_role;

-- ── Restock on cancellation (mirrors migrations/20260610000000) ─────────────
create or replace function public.restock_order_inventory(p_order_id uuid)
returns table(restocked boolean, lines int)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item record;
  v_lines int := 0;
begin
  if p_order_id is null then
    raise exception 'Order id is required';
  end if;

  -- Already restocked → no-op (idempotent under webhook/route retries).
  if exists (
    select 1 from public.inventory_movements
    where order_id = p_order_id and movement = 'restock'
  ) then
    return query select false, 0;
    return;
  end if;

  for v_item in
    select product_id, quantity
    from public.order_items
    where order_id = p_order_id
    order by product_id -- same lock order as finalize_commerce_order
  loop
    update public.products
    set stock = stock + v_item.quantity,
        updated_at = now()
    where id::text = v_item.product_id;

    insert into public.inventory_movements (order_id, product_id, quantity, movement, reason)
    values (p_order_id, v_item.product_id, v_item.quantity, 'restock', 'order_cancelled');

    v_lines := v_lines + 1;
  end loop;

  return query select v_lines > 0, v_lines;
end;
$$;

revoke all on function public.restock_order_inventory(uuid) from public, anon, authenticated;
grant execute on function public.restock_order_inventory(uuid) to service_role;

-- ── Order lifecycle ──────────────────────────────────────────────────────────
create or replace function public.apply_order_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_points int;
  v_ledger_rows int;
  v_balance int;
begin
  -- 0) Record when the parcel left, whoever writes the status. The restock rule
  --    below depends on it.
  if new.status is distinct from old.status
     and new.status in ('Shipped', 'Out for Delivery') then
    new.shipped_at := coalesce(new.shipped_at, now());
  end if;

  -- 1) Delivery.
  if new.status is distinct from old.status and new.status = 'Delivered' then
    new.delivered_at := coalesce(new.delivered_at, now());
    if new.payment_method = 'Cash on Delivery'
       and new.payment_status in ('cod_pending', 'cod_review') then
      new.payment_status := 'paid';
    end if;
  end if;

  -- 2) Award points when payment is confirmed after placement.
  if new.payment_status = 'paid'
     and old.payment_status is distinct from 'paid'
     and new.user_id is not null
     and coalesce(new.points_earned, 0) = 0
     and coalesce(new.status, '') not in ('Cancelled', 'Refunded', 'Returned') then
    v_points := greatest(floor(coalesce(new.subtotal, 0) / 20)::int, 0);
    if v_points > 0 then
      insert into public.loyalty_ledger (user_id, order_id, event_type, points_delta, reason)
      values (
        new.user_id,
        new.id,
        'order_payment_verified',
        v_points,
        'Payment confirmed after ' || coalesce(old.payment_status, 'placement')
      )
      on conflict do nothing;

      -- Credit only when the ledger row was written (mirrors VB-11).
      get diagnostics v_ledger_rows = row_count;
      if v_ledger_rows > 0 then
        update public.profiles
        set points = points + v_points,
            tier = public.tier_for_points(points + v_points),
            updated_at = now()
        where id = new.user_id;
        new.points_earned := v_points;
      end if;
    end if;
  end if;

  -- 3) Reverse credited points on cancellation / refund / return.
  if new.status is distinct from old.status
     and new.status in ('Cancelled', 'Refunded', 'Returned')
     and new.user_id is not null
     and coalesce(new.points_earned, 0) > 0 then
    insert into public.loyalty_ledger (user_id, order_id, event_type, points_delta, reason)
    values (
      new.user_id,
      new.id,
      'order_points_reversed',
      -new.points_earned,
      'Order ' || lower(new.status)
    )
    on conflict do nothing;

    get diagnostics v_ledger_rows = row_count;
    if v_ledger_rows > 0 then
      select greatest(points - new.points_earned, 0) into v_balance
      from public.profiles
      where id = new.user_id;

      update public.profiles
      set points = coalesce(v_balance, 0),
          tier = public.tier_for_points(coalesce(v_balance, 0)),
          updated_at = now()
      where id = new.user_id;
    end if;
  end if;

  -- 4) Return the stock in the same transaction as the status change, so a
  --    crash between two calls cannot lose it. Goods that left the warehouse come
  --    back only as 'Returned'. restock_order_inventory() is idempotent.
  if new.status is distinct from old.status
     and (
       new.status = 'Returned'
       or (
         new.status in ('Cancelled', 'Refunded')
         and new.shipped_at is null
         and new.delivered_at is null
         and coalesce(old.status, '') not in ('Shipped', 'Out for Delivery', 'Delivered')
       )
     ) then
    perform public.restock_order_inventory(new.id);
  end if;

  return new;
end;
$$;

revoke all on function public.apply_order_lifecycle() from public, anon, authenticated;

drop trigger if exists trg_orders_lifecycle on public.orders;
create trigger trg_orders_lifecycle
  before update of status, payment_status on public.orders
  for each row execute procedure public.apply_order_lifecycle();

-- ── Refund completed → order Refunded ────────────────────────────────────────
-- Staff finish a refund by setting refunds.status to 'completed'. Closing the
-- order here (and through it the points reversal above) means nobody has to
-- remember a second step, and the order cannot be shipped or refunded again.
create or replace function public.apply_refund_completion()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.order_id is not null and new.status in ('completed', 'refunded') then
    if tg_op = 'UPDATE' and old.status in ('completed', 'refunded') then
      return null;
    end if;
    update public.orders
    set status = 'Refunded'
    where id = new.order_id
      and status is distinct from 'Refunded';
  end if;
  return null;
end;
$$;

revoke all on function public.apply_refund_completion() from public, anon, authenticated;

drop trigger if exists trg_refunds_completion on public.refunds;
create trigger trg_refunds_completion
  after insert or update of status on public.refunds
  for each row execute procedure public.apply_refund_completion();

-- ── Row limits for customer-written tables ───────────────────────────────────
-- Customers write these tables straight through the REST API, so the database is
-- the only place that can stop one account from filling them.
create or replace function public.enforce_user_row_limit()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_limit int := tg_argv[0]::int;
  v_count int;
begin
  if new.user_id is null then
    return new;
  end if;
  -- One insert at a time per account and table, or parallel requests all pass.
  perform pg_advisory_xact_lock(hashtextextended(tg_table_name || new.user_id::text, 0));
  execute format('select count(*) from public.%I where user_id = $1', tg_table_name)
    into v_count using new.user_id;
  if v_count >= v_limit then
    raise exception 'Limit of % rows reached for %', v_limit, tg_table_name;
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_user_row_limit() from public, anon, authenticated;

drop trigger if exists trg_addresses_row_limit on public.addresses;
create trigger trg_addresses_row_limit before insert on public.addresses
  for each row execute procedure public.enforce_user_row_limit('20');
drop trigger if exists trg_wishlist_row_limit on public.wishlist;
create trigger trg_wishlist_row_limit before insert on public.wishlist
  for each row execute procedure public.enforce_user_row_limit('200');

-- Removed unsafe legacy RPCs and trigger helpers from prior versions.
drop function if exists public.increment_points(uuid, int);
drop function if exists public.add_loyalty_points(uuid, int);

do $$
declare
  legacy_trigger record;
begin
  for legacy_trigger in
    select tgname
    from pg_trigger
    where tgrelid = 'public.refunds'::regclass
      and tgfoid = to_regprocedure('public.set_refunds_updated_at()')
      and not tgisinternal
  loop
    execute format('drop trigger if exists %I on public.refunds', legacy_trigger.tgname);
  end loop;
end $$;

drop function if exists public.set_refunds_updated_at();

-- ── Row Level Security ───────────────────────────────
alter table public.products enable row level security;
alter table public.profiles enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.checkout_sessions enable row level security;
alter table public.payment_events enable row level security;
alter table public.loyalty_ledger enable row level security;
alter table public.inventory_movements enable row level security;
alter table public.wishlist enable row level security;
alter table public.reviews enable row level security;
alter table public.addresses enable row level security;
alter table public.refunds enable row level security;
alter table public.contact_tickets enable row level security;
alter table public.customer_consents enable row level security;
alter table public.api_rate_limits enable row level security;
alter table public.payment_reconciliation_failures enable row level security;

-- Drop previous and unsafe policy names before recreating hardened policies.
drop policy if exists "Anyone can view products" on public.products;
drop policy if exists "Anyone can read active products" on public.products;
drop policy if exists "Owner can read own profile" on public.profiles;
drop policy if exists "Owner can update own profile basics" on public.profiles;
drop policy if exists "Owner can update own permitted profile fields" on public.profiles;
drop policy if exists "Authenticated users can create orders" on public.orders;
drop policy if exists "Authenticated users can view their own orders" on public.orders;
drop policy if exists "Owner can read own orders" on public.orders;
drop policy if exists "Owner can read own order items" on public.order_items;
drop policy if exists "Owner can read own loyalty ledger" on public.loyalty_ledger;
drop policy if exists "Owner can manage wishlist" on public.wishlist;
drop policy if exists "Owner can manage addresses" on public.addresses;
drop policy if exists "Anyone can view reviews" on public.reviews;
drop policy if exists "Anyone can read approved reviews" on public.reviews;
drop policy if exists "Authenticated users can create reviews" on public.reviews;
drop policy if exists "Owner can insert pending review" on public.reviews;
drop policy if exists "Service role can insert verified pending reviews" on public.reviews;
drop policy if exists "Staff can moderate reviews" on public.reviews;
drop policy if exists "Owner can read refunds" on public.refunds;
drop policy if exists "Owner can insert refund requests" on public.refunds;
drop policy if exists "Owner can update refunds status by staff" on public.refunds;
drop policy if exists "Staff can update refund workflow" on public.refunds;

-- Public catalogue reads
create policy "Anyone can read active products" on public.products
  for select using (coalesce(active, true) = true);

-- Profiles: owner only; staff can read/update operationally
create policy "Owner can read own profile" on public.profiles
  for select using (auth.uid() = id or public.is_staff());
-- Customers may update only columns granted below; privileged fields are also protected by trigger.
create policy "Owner can update own permitted profile fields" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id and is_staff = false);

revoke update on public.profiles from anon, authenticated;
grant update(full_name, avatar_url, skin_type, updated_at) on public.profiles to authenticated;

-- Orders/order items: customers can read their own orders only. Inserts happen through service-role API.
create policy "Owner can read own orders" on public.orders
  for select using (auth.uid() = user_id or public.is_staff());
create policy "Owner can read own order items" on public.order_items
  for select using (exists (
    select 1 from public.orders o where o.id = order_items.order_id and (o.user_id = auth.uid() or public.is_staff())
  ));

-- Payment events are service-role only. Customers can read their own loyalty ledger entries.
create policy "Owner can read own loyalty ledger" on public.loyalty_ledger
  for select using (auth.uid() = user_id or public.is_staff());

-- Wishlist and addresses: owner only
create policy "Owner can manage wishlist" on public.wishlist
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Owner can manage addresses" on public.addresses
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Reviews: only approved reviews are public. Review submissions go through
-- /api/reviews so the server can verify a matching order_item before insert.
create policy "Anyone can read approved reviews" on public.reviews
  for select using (approved = true or auth.uid() = user_id or public.is_staff());
create policy "Staff can moderate reviews" on public.reviews
  for update using (public.is_staff()) with check (public.is_staff());

-- Refunds: customers read their own requests. There is deliberately NO client
-- INSERT policy — refund creation goes through /api/refunds/request, which
-- verifies order ownership and eligibility with the service role.
--
-- The previous policy (`auth.uid() = user_id and status = 'requested'`) checked
-- the requester but never that order_id belonged to them, so a signed-in
-- customer could open a refund against an arbitrary order straight from
-- PostgREST — skipping ownership, eligibility, rate limiting and CSRF, and
-- (via refunds_one_open_request_per_order_idx) locking the real owner out of
-- refunding their own order. Mirrors how `reviews` is handled.
create policy "Owner can read refunds" on public.refunds
  for select using (auth.uid() = user_id or public.is_staff());
create policy "Staff can update refund workflow" on public.refunds
  for update using (public.is_staff()) with check (public.is_staff());

-- Contact and consent tables are service-role managed by API routes.

-- ── Seed: only for fresh/text-ID product tables ─────────────────────
-- Existing projects with uuid product IDs are intentionally not overwritten.
do $$
declare
  product_id_type text;
begin
  select data_type into product_id_type
  from information_schema.columns
  where table_schema = 'public'
    and table_name = 'products'
    and column_name = 'id';

  if product_id_type in ('text', 'character varying') then
    insert into public.products (id, slug, name, description, price, mrp, price_valid_until, category, skin_types, badges, ingredient, emoji, bg_color, image_url, rating, review_count, stock, compliance_flags) values
    ('1', 'bakuchiol-renewal-serum', 'Bakuchiol Renewal Serum', 'Plant-based retinol alternative for a smoother-looking night ritual.', 1495, null, null, 'Serum', array['Dry','Combination'], array['Vegan-Friendly','Organic Botanicals'], 'Bakuchiol', '🌿', '#EBF0E9', '/images/products/serum.webp', null, 0, 100, array[]::text[]),
    ('2', 'rose-hip-glow-moisturiser', 'Rose Hip Glow Moisturiser', 'Rich cloud-like hydration with rosehip oil and ceramides for lasting softness.', 1095, null, null, 'Moisturiser', array['Dry','Sensitive'], array['Cruelty-free*','Vegan-Friendly'], 'Rose Hip', '🌹', '#F6EDE8', '/images/products/moisturiser.webp', null, 0, 100, array[]::text[]),
    ('3', 'green-tea-clarity-toner', 'Green Tea Clarity Toner', 'Helps oily and combination skin feel balanced with green tea extract and 0.5% salicylic acid (BHA). Recommended for ages 12+.', 795, null, null, 'Toner', array['Oily','Combination'], array['Vegan-Friendly','Organic Botanicals'], 'Green Tea', '🍃', '#E8F2EA', '/images/products/toner.webp', null, 0, 100, array['contains_bha','age_restricted_12plus','pregnancy_caution']),
    ('4', 'turmeric-brightening-cleanser', 'Turmeric Brightening Cleanser', 'Gentle foam cleanser with turmeric and neem for a fresh-looking complexion.', 695, null, null, 'Cleanser', array['All Types'], array['Cruelty-free*','Organic Botanicals'], 'Turmeric', '✨', '#F5F0E4', '/images/products/cleanser.webp', null, 0, 100, array[]::text[]),
    ('5', 'botanical-mineral-sun-shield', 'Botanical Mineral Sun Shield', 'Mineral daily sun-care shield with zinc oxide and soothing aloe vera. SPF-rating evidence is in review.', 795, null, null, 'SPF', array['All Types'], array['Vegan-Friendly','Cruelty-free*'], 'Zinc Oxide', '☀️', '#FFF8E8', '/images/products/spf.webp', null, 0, 100, array[]::text[]),
    ('6', 'wild-berry-lip-elixir', 'Wild Berry Lip Elixir', 'Nourishing lip treatment with berry extract and shea for soft-feeling lips.', 595, null, null, 'Lip Care', array['All Types'], array['Organic Botanicals'], 'Acai Berry', '🫐', '#F0E8F5', '/images/products/lip-elixir.webp', null, 0, 100, array[]::text[]),
    ('7', 'niacinamide-pore-serum', 'Niacinamide Pore Serum', 'Refines the look of pores and helps skin feel balanced with niacinamide.', 895, null, null, 'Serum', array['Oily','Combination'], array['Vegan-Friendly','Cruelty-free*'], 'Niacinamide', '💧', '#E8EFF5', '/images/products/niacinamide-serum.webp', null, 0, 100, array[]::text[]),
    ('8', 'shea-butter-night-cream', 'Shea Butter Night Cream', 'Cushiony overnight cream with shea butter and vitamin E for a rested-looking glow.', 1595, null, null, 'Moisturiser', array['Dry','Sensitive'], array['Organic Botanicals','Cruelty-free*'], 'Shea Butter', '🌙', '#F5EBF0', '/images/products/night-cream.webp', null, 0, 100, array[]::text[])
    on conflict (id) do update set
      slug = excluded.slug,
      name = excluded.name,
      description = excluded.description,
      price = excluded.price,
      mrp = excluded.mrp,
      price_valid_until = excluded.price_valid_until,
      category = excluded.category,
      skin_types = excluded.skin_types,
      badges = excluded.badges,
      ingredient = excluded.ingredient,
      emoji = excluded.emoji,
      bg_color = excluded.bg_color,
      image_url = excluded.image_url,
      rating = excluded.rating,
      review_count = excluded.review_count,
      stock = excluded.stock,
      compliance_flags = excluded.compliance_flags,
      active = true,
      updated_at = now();
  else
    raise notice 'Skipping static product seed because public.products.id is %, not text. Existing uuid products are preserved.', product_id_type;
  end if;
end $$;

-- ════════════════════════════════════════════════════
--  Seller configuration — single canonical row
--
--  Authoritative source of seller identity for GST invoice generation.
--  Populate once after GST registration; keep updated if details change.
--  The invoice trigger reads this table at order-time.
--  Missing row or empty state_name/gstin → order INSERT is rejected.
--
--  To seed (run in Supabase SQL editor after GST registration):
--    insert into public.seller_config (id, legal_name, gstin, state_name,
--      address_line1, address_city, address_pincode)
--    values (1, 'Your Legal Name Pvt Ltd', '05XXXXX0000X1Z5', 'Uttarakhand',
--      '123 Example Road', 'Dehradun', '248001')
--    on conflict (id) do update set
--      legal_name = excluded.legal_name, gstin = excluded.gstin,
--      state_name = excluded.state_name, updated_at = now();
-- ════════════════════════════════════════════════════

create table if not exists public.seller_config (
  id              int         primary key default 1,
  legal_name      text        not null,
  gstin           text        not null,
  state_name      text        not null,  -- e.g. 'Uttarakhand' — drives CGST/SGST vs IGST
  address_line1   text,
  address_city    text,
  address_pincode text,
  updated_at      timestamptz default now(),
  constraint seller_config_singleton check (id = 1)
);

-- Idempotent column additions
alter table public.seller_config add column if not exists legal_name text;
alter table public.seller_config add column if not exists gstin text;
alter table public.seller_config add column if not exists state_name text;
alter table public.seller_config add column if not exists address_line1 text;
alter table public.seller_config add column if not exists address_city text;
alter table public.seller_config add column if not exists address_pincode text;
alter table public.seller_config add column if not exists updated_at timestamptz default now();

-- Only service_role may read/write seller config — no public exposure
alter table public.seller_config enable row level security;

-- ════════════════════════════════════════════════════
--  Invoices — sequential TAX invoices with GST breakdown
--
--  One invoice is auto-created per order via trigger.
--  GST at 18% (standard rate, HSN 33 cosmetics/personal care).
--  Seller state comes from seller_config — NOT hard-coded.
--  Same state as buyer → CGST+SGST (intra-state).
--  Different state from buyer → IGST (inter-state).
-- ════════════════════════════════════════════════════

-- Monotonically increasing counter — never reset, never reused.
-- Invoice numbers are VB-YYYYMM-NNNN (e.g. VB-202605-0001).
create sequence if not exists public.invoice_number_seq
  start with 1
  increment by 1
  no maxvalue
  no cycle
  cache 1;

create table if not exists public.invoices (
  id                  uuid        primary key default uuid_generate_v4(),
  order_id            uuid        not null references public.orders on delete cascade,
  invoice_number      text        not null,
  invoice_date        timestamptz not null default now(),

  -- Financial snapshot (all amounts are tax-inclusive, matching storefront)
  subtotal            numeric(10,2) not null default 0,
  tax_amount          numeric(10,2) not null default 0,  -- back-calculated GST
  shipping            numeric(10,2) not null default 0,
  total               numeric(10,2) not null default 0,

  -- GST breakdown as an ordered array of tax line objects.
  -- Intra-state example:
  --   [{"type":"CGST","rate":9,"amount":40.50},{"type":"SGST","rate":9,"amount":40.50}]
  -- Inter-state example:
  --   [{"type":"IGST","rate":18,"amount":81.00}]
  tax_lines           jsonb       not null default '[]'::jsonb,

  -- Seller identity — snapshotted from seller_config at invoice-creation time.
  -- Snapshot is intentional: historical invoices stay accurate even if seller
  -- details (GSTIN, address) change in future.
  seller_gstin        text,
  seller_legal_name   text,
  seller_state        text,        -- seller GST state at invoice time (drives CGST/SGST vs IGST)

  buyer_gstin         text,        -- for B2B orders; null for B2C
  supply_type         text        not null default 'intra_state',  -- 'intra_state' | 'inter_state'
  place_of_supply     text,        -- customer state (from order address)

  -- Lifecycle
  status              text        not null default 'issued',  -- 'issued' | 'cancelled' | 'revised'

  -- Delivery audit
  email_sent_at       timestamptz,
  download_count      int         not null default 0 check (download_count >= 0),
  last_downloaded_at  timestamptz,

  notes               text,
  created_at          timestamptz default now(),
  updated_at          timestamptz default now()
);

-- Idempotent column additions for existing installs
alter table public.invoices add column if not exists order_id uuid references public.orders on delete cascade;
alter table public.invoices add column if not exists invoice_number text;
alter table public.invoices add column if not exists invoice_date timestamptz default now();
alter table public.invoices add column if not exists subtotal numeric(10,2) default 0;
alter table public.invoices add column if not exists tax_amount numeric(10,2) default 0;
alter table public.invoices add column if not exists shipping numeric(10,2) default 0;
alter table public.invoices add column if not exists total numeric(10,2) default 0;
alter table public.invoices add column if not exists tax_lines jsonb default '[]'::jsonb;
alter table public.invoices add column if not exists seller_gstin text;
alter table public.invoices add column if not exists seller_legal_name text;
alter table public.invoices add column if not exists seller_state text;
alter table public.invoices add column if not exists buyer_gstin text;
alter table public.invoices add column if not exists supply_type text default 'intra_state';
alter table public.invoices add column if not exists place_of_supply text;
alter table public.invoices add column if not exists status text default 'issued';
alter table public.invoices add column if not exists email_sent_at timestamptz;
alter table public.invoices add column if not exists download_count int default 0;
alter table public.invoices add column if not exists last_downloaded_at timestamptz;
alter table public.invoices add column if not exists notes text;
alter table public.invoices add column if not exists created_at timestamptz default now();
alter table public.invoices add column if not exists updated_at timestamptz default now();

-- One invoice per order; invoice numbers are globally unique
create unique index if not exists invoices_order_id_unique_idx     on public.invoices (order_id);
create unique index if not exists invoices_invoice_number_unique_idx on public.invoices (invoice_number);
create index        if not exists invoices_status_idx               on public.invoices (status);
create index        if not exists invoices_email_sent_idx           on public.invoices (email_sent_at) where email_sent_at is null;

-- ── Updated-at trigger ───────────────────────────────
drop trigger if exists trg_invoices_updated_at on public.invoices;
create trigger trg_invoices_updated_at before update on public.invoices
  for each row execute procedure public.touch_updated_at();

-- ── Invoice number generator ─────────────────────────
-- Format: VB-YYYYMM-NNNN  e.g. VB-202605-0001
create or replace function public.generate_invoice_number()
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_number text := nextval('public.invoice_number_seq')::text;
begin
  -- lpad() also cuts: with a fixed width of 4, invoice 10000 becomes '1000', a
  -- number already used, and the unique index then rejects the order.
  return 'VB-' || to_char(now(), 'YYYYMM') || '-'
    || lpad(v_number, greatest(4, length(v_number)), '0');
end;
$$;

revoke all on function public.generate_invoice_number() from public, anon, authenticated;
grant execute on function public.generate_invoice_number() to service_role;

-- ── Auto-create invoice on order insert ──────────────
-- Fires AFTER INSERT on public.orders.  The trigger shares the same
-- transaction as finalize_commerce_order, so a failed order rolls back
-- the invoice too — no orphan invoice records possible.
create or replace function public.create_invoice_for_order()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tax_rate        constant numeric := 18;   -- 18% GST, HSN 33 cosmetics/personal care
  v_seller          record;
  v_place_of_supply text;
  v_supply_type     text;
  v_tax_amount      numeric;
  v_half_tax        numeric;
  v_tax_lines       jsonb;
begin
  -- ── 1. Load seller identity — fail closed if missing or incomplete ───
  select * into v_seller from public.seller_config where id = 1;

  if not found then
    raise exception
      'Invoice generation failed: seller_config has no row. '
      'Populate seller identity (legal name, GSTIN, state) before accepting orders.';
  end if;

  if coalesce(trim(v_seller.state_name), '') = '' then
    raise exception
      'Invoice generation failed: seller_config.state_name is empty. '
      'Set the seller GST registration state before accepting orders.';
  end if;

  if coalesce(trim(v_seller.gstin), '') = '' then
    raise exception
      'Invoice generation failed: seller_config.gstin is empty. '
      'Set the seller GSTIN before accepting orders.';
  end if;

  -- ── 2. Determine supply type from seller vs buyer state ─────────────
  -- Intra-state (same state) → CGST + SGST
  -- Inter-state (different state) → IGST
  v_place_of_supply := coalesce(new.address->>'state', '');

  v_supply_type := case
    when lower(trim(v_place_of_supply)) = lower(trim(v_seller.state_name)) then 'intra_state'
    else 'inter_state'
  end;

  -- ── 3. Back-calculate GST from tax-inclusive storefront price ────────
  -- Formula: tax = inclusive_price × rate / (100 + rate)
  v_tax_amount := round(new.subtotal * v_tax_rate / (100 + v_tax_rate), 2);

  if v_supply_type = 'intra_state' then
    v_half_tax  := round(v_tax_amount / 2, 2);
    v_tax_lines := jsonb_build_array(
      jsonb_build_object('type', 'CGST', 'rate', v_tax_rate / 2, 'amount', v_half_tax),
      jsonb_build_object('type', 'SGST', 'rate', v_tax_rate / 2, 'amount', v_tax_amount - v_half_tax)
    );
  else
    v_tax_lines := jsonb_build_array(
      jsonb_build_object('type', 'IGST', 'rate', v_tax_rate, 'amount', v_tax_amount)
    );
  end if;

  -- ── 4. Insert invoice with full seller identity snapshot ─────────────
  insert into public.invoices (
    order_id, invoice_number, invoice_date,
    subtotal, tax_amount, shipping, total,
    tax_lines, supply_type, place_of_supply,
    seller_gstin, seller_legal_name, seller_state,
    status
  ) values (
    new.id,
    public.generate_invoice_number(),
    coalesce(new.created_at, now()),
    new.subtotal,
    v_tax_amount,
    new.shipping,
    new.total,
    v_tax_lines,
    v_supply_type,
    nullif(trim(v_place_of_supply), ''),
    v_seller.gstin,
    v_seller.legal_name,
    v_seller.state_name,
    'issued'
  )
  on conflict (order_id) do nothing;  -- safe for schema re-runs

  return new;
end;
$$;

revoke all on function public.create_invoice_for_order() from public, anon, authenticated;
grant execute on function public.create_invoice_for_order() to service_role;

drop trigger if exists trg_create_invoice_on_order on public.orders;
create trigger trg_create_invoice_on_order
  after insert on public.orders
  for each row execute procedure public.create_invoice_for_order();

-- ── RPC: record invoice download ─────────────────────
-- Called from the browser (authenticated) when a user opens the invoice page.
create or replace function public.record_invoice_download(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.invoices
  set download_count     = download_count + 1,
      last_downloaded_at = now(),
      updated_at         = now()
  where order_id = p_order_id
    and exists (
      select 1 from public.orders o
      where o.id = p_order_id
        and o.user_id = auth.uid()
    );
end;
$$;

revoke all on function public.record_invoice_download(uuid) from public, anon;
grant execute on function public.record_invoice_download(uuid) to authenticated, service_role;

-- ── RLS for invoices ─────────────────────────────────
alter table public.invoices enable row level security;

drop policy if exists "Owner can read own invoices" on public.invoices;
create policy "Owner can read own invoices" on public.invoices
  for select using (
    exists (
      select 1 from public.orders o
      where o.id = invoices.order_id
        and (o.user_id = auth.uid() or public.is_staff())
    )
  );

-- Kept last: a grant fails when its table does not exist yet.
-- ── Base table privileges (Supabase default roles) ──────────────────
-- These are the standard table-level grants the Supabase platform applies to
-- its base roles (anon, authenticated, service_role). They are declared here so
-- `supabase db diff` matches the linked project; they do NOT widen access.
--
-- Security is enforced by Row Level Security (enabled on every table above) plus
-- the policies above — NOT by withholding these grants. PostgREST requires the
-- base role to hold the table grant before RLS is even evaluated; without it the
-- API can't run the query at all. With it, RLS still decides which rows are
-- visible:
--   * Owner-scoped tables (orders, addresses, loyalty_ledger, invoices, …): every
--     policy keys on auth.uid(); anon has no auth.uid() and matches zero rows.
--   * Service-role-only tables (payment_events, checkout_sessions,
--     inventory_movements, contact_tickets, customer_consents, api_rate_limits,
--     payment_reconciliation_failures, seller_config): no permissive policy
--     exists, so anon/authenticated reach nothing; service_role bypasses RLS.
-- Privileges are listed explicitly (select/insert/update/delete) rather than
-- `grant all`, which would also grant truncate/references/trigger (new drift) and
-- re-grant the profiles UPDATE that is intentionally column-scoped below.
grant select, insert, update, delete on public.products to anon, authenticated, service_role;
grant select, insert, update, delete on public.orders to anon, authenticated, service_role;
grant select, insert, update, delete on public.order_items to anon, authenticated, service_role;
grant select, insert, update, delete on public.checkout_sessions to anon, authenticated, service_role;
grant select, insert, update, delete on public.payment_events to anon, authenticated, service_role;
grant select, insert, update, delete on public.payment_reconciliation_failures to anon, authenticated, service_role;
grant select, insert, update, delete on public.loyalty_ledger to anon, authenticated, service_role;
grant select, insert, update, delete on public.inventory_movements to anon, authenticated, service_role;
grant select, insert, update, delete on public.invoices to anon, authenticated, service_role;
grant select, insert, update, delete on public.wishlist to anon, authenticated, service_role;
grant select, insert, update, delete on public.addresses to anon, authenticated, service_role;
-- reviews: the browser reads display columns only (never user_id or
-- order_item_id) and staff may change only the approval flag.
revoke select, update on public.reviews from anon, authenticated;
grant select (
  id, product_id, rating, title, body, approved, created_at,
  verified_purchase, review_source, source_disclosure, display_name
) on public.reviews to anon, authenticated;
grant update (approved) on public.reviews to authenticated;
grant insert, delete on public.reviews to anon, authenticated;
grant select, insert, update, delete on public.reviews to service_role;
-- refunds: anon/authenticated get NO INSERT — refund creation is service-role
-- only, via /api/refunds/request, which checks order ownership first.
-- UPDATE covers the workflow columns only, so a refund cannot be moved to
-- another order or customer.
revoke update on public.refunds from anon, authenticated;
grant update (status, response) on public.refunds to authenticated;
grant select, delete on public.refunds to anon, authenticated;
grant select, insert, update, delete on public.refunds to service_role;
grant select, insert, update, delete on public.contact_tickets to anon, authenticated, service_role;
grant select, insert, update, delete on public.customer_consents to anon, authenticated, service_role;
grant select, insert, update, delete on public.api_rate_limits to anon, authenticated, service_role;
grant select, insert, update, delete on public.seller_config to anon, authenticated, service_role;
-- profiles: anon/authenticated get NO table-level UPDATE — that stays column-scoped
-- via the revoke + grant update(...) above (line ~949). Only service_role gets
-- table UPDATE here. This matches the live project exactly.
grant select, insert, delete on public.profiles to anon, authenticated, service_role;
grant update on public.profiles to service_role;
