-- VerdeBliss production cleanup: remove the accounts of seed_test_data.sql.
--
-- Older copies of that script gave its three accounts a password that is public
-- in this repository. If it was ever run on production, anyone can sign in to
-- them. Check first (read-only):
--
--   select id, email, created_at, last_sign_in_at
--   from auth.users where email like '%@verdebliss.test';
--
-- Rows returned: run this file once in the Supabase SQL editor.
--
-- Seeded orders (payment id 'pay_test_...') go together with their invoices. An
-- order that somebody really placed from one of these accounts is kept, without
-- its account, and listed at the end so you can decide what to do with it.
-- Invoice numbers that the seeded orders used are not reused.

begin;

create temporary table purge_users on commit drop as
  select id from auth.users where email like '%@verdebliss.test';
create temporary table purge_orders on commit drop as
  select id from public.orders where payment_id like 'pay\_test\_%';

delete from public.refunds
 where order_id in (select id from purge_orders) or user_id in (select id from purge_users);
delete from public.reviews where user_id in (select id from purge_users);
delete from public.inventory_movements where order_id in (select id from purge_orders);
delete from public.loyalty_ledger where order_id in (select id from purge_orders);
-- Order lines, payment events and invoices are removed with the order.
delete from public.orders where id in (select id from purge_orders);
delete from public.contact_tickets where email like '%@verdebliss.test';
delete from public.customer_consents where email like '%@verdebliss.test';
-- Profile, addresses, wishlist, points and sessions are removed with the user.
delete from auth.users where id in (select id from purge_users);

commit;

select
  (select count(*) from auth.users where email like '%@verdebliss.test') as test_accounts_left,
  (select count(*) from public.orders where payment_id like 'pay\_test\_%') as seeded_orders_left;

select id, status, payment_method, total, created_at
from public.orders
where address->>'email' like '%@verdebliss.test'
order by created_at;
