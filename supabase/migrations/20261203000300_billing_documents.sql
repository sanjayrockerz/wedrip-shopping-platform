-- Immutable provisional and confirmed billing documents for the payment lifecycle.
alter table public.notification_outbox add column if not exists recipient_address text;

create table if not exists public.billing_documents (
  id uuid primary key default gen_random_uuid(),
  document_reference text not null unique,
  document_type text not null check (document_type in ('PROVISIONAL_RECEIPT', 'FINAL_INVOICE')),
  user_id uuid not null references auth.users(id) on delete cascade,
  checkout_id uuid not null references public.checkouts(id) on delete cascade,
  order_id uuid references public.orders(id) on delete cascade,
  payment_submission_id uuid references public.payment_submissions(id) on delete cascade,
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  unique(payment_submission_id),
  unique(order_id, document_type)
);
create index if not exists billing_documents_user_created_idx on public.billing_documents(user_id, created_at desc);
create index if not exists billing_documents_checkout_idx on public.billing_documents(checkout_id, created_at desc);
alter table public.billing_documents enable row level security;
drop policy if exists "Customers read own billing documents" on public.billing_documents;
create policy "Customers read own billing documents" on public.billing_documents for select to authenticated using (auth.uid() = user_id);
drop policy if exists "Admins read billing documents" on public.billing_documents;
create policy "Admins read billing documents" on public.billing_documents for select to authenticated using (public.user_is_admin());
revoke all on public.billing_documents from anon, authenticated;
grant select on public.billing_documents to authenticated;

create or replace function public.submit_payment_claim(
  p_checkout_id uuid, p_payer_name text, p_payer_vpa text, p_utr text,
  p_reported_amount_paise bigint, p_note text, p_storage_key text,
  p_mime_type text, p_size_bytes bigint
)
returns public.payment_submissions
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_user uuid := auth.uid(); v_checkout public.checkouts; v_submission public.payment_submissions;
  v_attempt integer; v_items jsonb;
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  select * into v_checkout from public.checkouts where id = p_checkout_id and customer_id = v_user for update;
  if not found or v_checkout.status not in ('READY_FOR_PAYMENT', 'REJECTED') then raise exception 'Checkout is not accepting payment evidence'; end if;
  if v_checkout.expires_at <= now() then raise exception 'Checkout has expired'; end if;
  if p_storage_key is null or p_storage_key not like v_user::text || '/' || p_checkout_id::text || '/%' then raise exception 'Payment evidence path is invalid'; end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp') then raise exception 'Unsupported payment evidence type'; end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10 * 1024 * 1024 then raise exception 'Payment evidence size is invalid'; end if;
  if coalesce(length(trim(p_payer_name)), 0) < 1 or coalesce(length(trim(p_payer_vpa)), 0) < 3 or coalesce(length(trim(p_utr)), 0) < 4 then raise exception 'Payment claim details are invalid'; end if;
  if p_reported_amount_paise is null or p_reported_amount_paise <= 0 then raise exception 'Reported payment amount is invalid'; end if;
  select coalesce(max(attempt_no), 0) + 1 into v_attempt from public.payment_submissions where checkout_id = p_checkout_id;
  insert into public.payment_submissions(checkout_id, claimed_payer_name, claimed_payer_vpa, claimed_utr, reported_amount_paise, note, attempt_no)
  values (p_checkout_id, left(trim(p_payer_name), 160), left(trim(p_payer_vpa), 160), left(trim(p_utr), 120), p_reported_amount_paise, left(nullif(trim(p_note), ''), 1000), v_attempt)
  returning * into v_submission;
  insert into public.payment_evidence(payment_submission_id, storage_key, mime_type, size_bytes) values (v_submission.id, p_storage_key, p_mime_type, p_size_bytes);
  update public.checkouts set status = 'PAYMENT_SUBMITTED', version = version + 1, updated_at = now() where id = p_checkout_id;
  select coalesce(jsonb_agg(jsonb_build_object('product_name', product_name, 'size', selected_size, 'quantity', quantity, 'unit_price_paise', unit_price_paise, 'line_total_paise', line_total_paise) order by id), '[]'::jsonb) into v_items from public.checkout_items where checkout_id = p_checkout_id;
  insert into public.billing_documents(document_reference, document_type, user_id, checkout_id, payment_submission_id, snapshot)
  values ('WD-RC-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), 'PROVISIONAL_RECEIPT', v_user, v_checkout.id, v_submission.id,
    jsonb_build_object('document_reference', 'pending', 'document_type', 'PROVISIONAL_RECEIPT', 'checkout_reference', v_checkout.checkout_reference, 'customer_name', v_checkout.customer_snapshot->>'full_name', 'customer_email', v_checkout.customer_snapshot->>'email', 'document_date', v_submission.submitted_at, 'items', v_items, 'subtotal_paise', v_checkout.subtotal_paise, 'discount_paise', v_checkout.discount_paise, 'shipping_paise', v_checkout.shipping_paise, 'tax_paise', 0, 'total_paise', v_checkout.final_amount_paise, 'reported_amount_paise', v_submission.reported_amount_paise, 'payment_method', 'UPI', 'payment_status', 'VERIFICATION_PENDING', 'shipping_address', v_checkout.delivery_address_snapshot))
  on conflict (payment_submission_id) do nothing;
  update public.billing_documents set snapshot = jsonb_set(snapshot, '{document_reference}', to_jsonb(document_reference)) where payment_submission_id = v_submission.id;
  insert into public.notification_outbox(business_event_id, recipient_user_id, recipient_scope, channel, payload, idempotency_key)
  values
    ('PAYMENT_CLAIM_SUBMITTED:' || v_submission.id, null, 'ADMIN', 'IN_APP', jsonb_build_object('submission_id', v_submission.id, 'checkout_id', v_checkout.id, 'checkout_reference', v_checkout.checkout_reference, 'amount_paise', v_checkout.final_amount_paise), 'PAYMENT_CLAIM_SUBMITTED:' || v_submission.id),
    ('BUYER_PAYMENT_SUBMITTED:' || v_submission.id, v_checkout.customer_id, 'BUYER', 'EMAIL', jsonb_build_object('template', 'PAYMENT_SUBMITTED', 'checkout_id', v_checkout.id, 'checkout_reference', v_checkout.checkout_reference, 'customer_snapshot', v_checkout.customer_snapshot, 'amount_paise', v_checkout.final_amount_paise, 'reported_amount_paise', v_submission.reported_amount_paise, 'payment_method', 'UPI', 'payment_reference', right(trim(p_utr), 4), 'submitted_at', v_submission.submitted_at, 'items', v_items), 'BUYER_PAYMENT_SUBMITTED:' || v_submission.id)
  on conflict do nothing;
  return v_submission;
end;
$$;
revoke all on function public.submit_payment_claim(uuid, text, text, text, bigint, text, text, text, bigint) from public;
grant execute on function public.submit_payment_claim(uuid, text, text, text, bigint, text, text, text, bigint) to authenticated;

create or replace function public.approve_payment_submission(p_submission_id uuid, p_receiving_account_ref text, p_verified_transaction_ref text, p_actual_amount_paise bigint, p_bank_credit_at timestamptz, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_admin uuid := auth.uid(); v_submission public.payment_submissions; v_checkout public.checkouts; v_order public.orders; v_item record; v_items jsonb; v_audit uuid; v_bank uuid; v_doc_ref text;
begin
  if v_admin is null or not public.user_can_verify_payments() then raise exception 'Forbidden'; end if;
  select * into v_submission from public.payment_submissions where id = p_submission_id for update;
  if not found then raise exception 'Payment submission not found'; end if;
  select * into v_checkout from public.checkouts where id = v_submission.checkout_id for update;
  if v_checkout.status = 'VERIFIED' then select * into v_order from public.orders where checkout_id = v_checkout.id; return jsonb_build_object('order_id', v_order.id, 'idempotent', true); end if;
  if v_checkout.status in ('EXPIRED', 'CANCELLED', 'REJECTED') then raise exception 'Checkout is not eligible for approval'; end if;
  if p_receiving_account_ref is null or trim(p_receiving_account_ref) = '' or p_verified_transaction_ref is null or trim(p_verified_transaction_ref) = '' then raise exception 'Bank account and transaction reference are required'; end if;
  if p_actual_amount_paise <> v_checkout.final_amount_paise then raise exception 'Credited amount does not exactly match checkout amount'; end if;
  if p_bank_credit_at is null then raise exception 'Bank credit time is required'; end if;
  insert into public.bank_verifications(payment_submission_id, receiving_account_ref, verified_transaction_ref, actual_credit_amount_paise, bank_credit_at, verifier_admin_id, decision, reason) values (p_submission_id, trim(p_receiving_account_ref), trim(p_verified_transaction_ref), p_actual_amount_paise, p_bank_credit_at, v_admin, 'VERIFIED', p_reason) returning id into v_bank;
  update public.payment_submissions set status = 'VERIFIED', updated_at = now() where id = p_submission_id;
  update public.checkouts set status = 'VERIFIED', version = version + 1, updated_at = now() where id = v_checkout.id;
  insert into public.orders(order_number, user_id, status, payment_status, subtotal_paise, discount_paise, shipping_paise, tax_paise, total_paise, shipping_address, promo_id, discount_code, checkout_id, verified_payment_reference, confirmed_at)
  values ('WD-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)), v_checkout.customer_id, 'CONFIRMED', 'PAID', v_checkout.subtotal_paise, v_checkout.discount_paise, 0, 0, v_checkout.final_amount_paise, v_checkout.delivery_address_snapshot, (v_checkout.coupon_snapshot->>'id')::uuid, v_checkout.coupon_snapshot->>'code', v_checkout.id, trim(p_verified_transaction_ref), now()) returning * into v_order;
  for v_item in select * from public.checkout_items where checkout_id = v_checkout.id loop
    insert into public.order_items(order_id, product_id, product_name, size, quantity, unit_price_paise, variant_id, variant_snapshot) values (v_order.id, v_item.product_id, v_item.product_name, v_item.selected_size, v_item.quantity, v_item.unit_price_paise, v_item.variant_id, v_item.snapshot);
    update public.product_variants set stock_quantity = stock_quantity - v_item.quantity, updated_at = now() where id = v_item.variant_id and stock_quantity >= v_item.quantity;
    if not found then raise exception 'Inventory changed before approval'; end if;
  end loop;
  if v_checkout.coupon_snapshot is not null then insert into public.promo_redemptions(promo_id, user_id, order_id) values ((v_checkout.coupon_snapshot->>'id')::uuid, v_checkout.customer_id, v_order.id); end if;
  insert into public.order_status_history(order_id, new_status, actor_user_id, reason) values (v_order.id, 'CONFIRMED', v_admin, 'Manual bank credit verified');
  insert into public.monetary_events(order_id, checkout_id, payment_submission_id, event_type, amount_paise, trusted_actor_id, source) values (v_order.id, v_checkout.id, p_submission_id, 'PAYMENT_VERIFIED', p_actual_amount_paise, v_admin, 'HUMAN_BANK_REVIEW');
  select coalesce(jsonb_agg(jsonb_build_object('product_name', product_name, 'size', size, 'quantity', quantity, 'unit_price_paise', unit_price_paise, 'line_total_paise', unit_price_paise * quantity) order by id), '[]'::jsonb) into v_items from public.order_items where order_id = v_order.id;
  v_doc_ref := 'WD-INV-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.billing_documents(document_reference, document_type, user_id, checkout_id, order_id, payment_submission_id, snapshot)
  values (v_doc_ref, 'FINAL_INVOICE', v_order.user_id, v_checkout.id, v_order.id, v_submission.id, jsonb_build_object('document_reference', v_doc_ref, 'document_type', 'FINAL_INVOICE', 'checkout_reference', v_checkout.checkout_reference, 'order_number', v_order.order_number, 'customer_name', v_checkout.customer_snapshot->>'full_name', 'customer_email', v_checkout.customer_snapshot->>'email', 'document_date', v_order.confirmed_at, 'items', v_items, 'subtotal_paise', v_order.subtotal_paise, 'discount_paise', v_order.discount_paise, 'shipping_paise', v_order.shipping_paise, 'tax_paise', v_order.tax_paise, 'total_paise', v_order.total_paise, 'payment_method', 'UPI', 'payment_status', 'VERIFIED', 'shipping_address', v_order.shipping_address))
  on conflict (order_id, document_type) do nothing;
  v_audit := public.record_audit_event('PAYMENT_VERIFIED', 'payment_submission', p_submission_id, jsonb_build_object('order_id', v_order.id, 'amount_paise', p_actual_amount_paise, 'bank_verification_id', v_bank, 'invoice_reference', v_doc_ref));
  insert into public.notification_outbox(business_event_id, recipient_user_id, order_id, recipient_scope, channel, payload, idempotency_key) values ('ORDER_CONFIRMED:' || v_order.id, v_checkout.customer_id, v_order.id, 'BUYER', 'EMAIL', jsonb_build_object('template', 'ORDER_CONFIRMED', 'order_number', v_order.order_number), 'ORDER_CONFIRMED:' || v_order.id) on conflict do nothing;
  insert into public.notification_outbox(business_event_id, recipient_user_id, channel, payload, idempotency_key) values ('ORDER_CONFIRMED_IN_APP:' || v_order.id, v_checkout.customer_id, 'IN_APP', jsonb_build_object('order_id', v_order.id), 'ORDER_CONFIRMED_IN_APP:' || v_order.id) on conflict do nothing;
  return jsonb_build_object('order_id', v_order.id, 'invoice_reference', v_doc_ref, 'idempotent', false, 'audit_id', v_audit);
end;
$$;
revoke all on function public.approve_payment_submission(uuid, text, text, bigint, timestamptz, text) from public;
grant execute on function public.approve_payment_submission(uuid, text, text, bigint, timestamptz, text) to authenticated;
