# Running the Supabase schema

`schema.sql` is idempotent and safe to re-run on an existing Supabase project.

It uses:

- `create table if not exists`
- `alter table ... add column if not exists`
- `drop trigger if exists`
- `drop policy if exists`
- conditional static product seeding only when `public.products.id` is text

## What the schema provides

- Products, profiles, wishlist, addresses, reviews, refunds.
- Checkout sessions, orders, order items, payment events.
- Loyalty ledger and inventory movement ledger.
- Contact tickets and newsletter/customer consent storage.
- `api_rate_limits` plus `check_api_rate_limit(...)` for DB-backed public API throttling.
- `finalize_commerce_order(...)` for atomic checkout finalisation.
- Staff/customer RLS policies and service-role-only mutation functions.

## Recommended order

1. Run `supabase/schema.sql` in Supabase SQL Editor.
2. On a test project only: run `supabase/seed_test_data.sql` for demo data. It creates
   accounts that can sign in and refuses to run until you follow the steps in its header.
   If it was ever run on production, run `supabase/purge_seeded_test_accounts.sql` there.
3. Set `SUPABASE_SERVICE_ROLE_KEY`, Razorpay keys, and `RAZORPAY_WEBHOOK_SECRET` in Vercel.
4. Redeploy the app.

## Existing UUID product tables

If your existing `products.id` column is `uuid`, the script preserves it and skips static text-ID product seeding. The app checkout API uses Supabase product IDs as the authoritative source for prices and order totals.

## Updating an existing project

Apply new files in `supabase/migrations/` before you deploy the matching code. The
`schema-drift` job compares them with the linked project and fails until they are applied.

## Closing refunds and returns

- When the money is returned, set `refunds.status` to `completed`. The database then sets
  the order to `Refunded` and takes back its loyalty points.
- `rejected` closes a request without a refund and allows the order to be shipped again.
- An order set to `Cancelled` or `Refunded` before dispatch, or to `Returned`, puts its
  stock back once. Do not change `products.stock` by hand for it.
