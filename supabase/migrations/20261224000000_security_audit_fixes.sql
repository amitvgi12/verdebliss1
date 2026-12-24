-- Security audit fixes, December 2026. Mirrors supabase/schema.sql.
--
-- Apply BEFORE deploying the matching application code: the new code reads
-- reviews.display_name and calls check_cod_velocity with two more arguments.
-- The code that is live today keeps working with this migration applied.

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

-- UPDATE covers the workflow columns only, so a refund cannot be moved to
-- another order or customer.
revoke update on public.refunds from anon, authenticated;
grant update (status, response) on public.refunds to authenticated;
grant select, delete on public.refunds to anon, authenticated;
