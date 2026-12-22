-- Security and checkout integrity fixes:
-- 1. Restrict payment_submissions, payment_evidence, bank_verifications, payment_exceptions, and storage.objects to payment admins (ADMIN/SUPER_ADMIN) and owning customers.
-- 2. Enforce atomic promo reservations across concurrent checkouts, retries, and approvals.
-- 3. Harden audit_logs and record_audit_event against forged payment/financial events.
-- 4. Enforce product.is_active and variant.active across checkout creation, payment submission, and payment approval.
-- 5. Update default shipper email to gettharama@gmail.com in PENDING_TEST state (preserving historical order_shipper_assignments).

-- =====================================================================
-- 1. PAYMENT DATA PRIVACY (RLS, GRANTS, STORAGE)
-- =====================================================================

drop policy if exists "Admins read payment submissions" on public.payment_submissions;
drop policy if exists "Payment admins read payment submissions" on public.payment_submissions;
create policy "Payment admins read payment submissions" on public.payment_submissions
  for select using (public.user_can_verify_payments());

drop policy if exists "Admins read payment evidence metadata" on public.payment_evidence;
drop policy if exists "Payment admins read payment evidence metadata" on public.payment_evidence;
create policy "Payment admins read payment evidence metadata" on public.payment_evidence
  for select using (public.user_can_verify_payments());

drop policy if exists "Customers read own payment evidence metadata" on public.payment_evidence;
create policy "Customers read own payment evidence metadata" on public.payment_evidence
  for select using (
    exists (
      select 1
      from public.payment_submissions ps
      join public.checkouts c on c.id = ps.checkout_id
      where ps.id = payment_submission_id and c.customer_id = auth.uid()
    )
  );

revoke all on public.payment_submissions, public.payment_evidence from anon, authenticated;
grant select on public.payment_submissions, public.payment_evidence to authenticated;

update storage.buckets set public = false where id = 'payment-evidence';

drop policy if exists "Admins read payment evidence" on storage.objects;
drop policy if exists "Payment admins read payment evidence" on storage.objects;
create policy "Payment admins read payment evidence" on storage.objects
  for select to authenticated
  using (bucket_id = 'payment-evidence' and public.user_can_verify_payments());

drop policy if exists "Admins manage bank verifications" on public.bank_verifications;
drop policy if exists "Payment admins read bank verifications" on public.bank_verifications;
create policy "Payment admins read bank verifications" on public.bank_verifications
  for select using (public.user_can_verify_payments());

drop policy if exists "Admins manage payment exceptions" on public.payment_exceptions;
drop policy if exists "Payment admins read payment exceptions" on public.payment_exceptions;
create policy "Payment admins read payment exceptions" on public.payment_exceptions
  for select using (public.user_can_verify_payments());

revoke all on public.bank_verifications, public.payment_exceptions from anon, authenticated;
grant select on public.bank_verifications, public.payment_exceptions to authenticated;

-- =====================================================================
-- 2. AUDIT LOG INTEGRITY
-- =====================================================================

revoke insert, update, delete on public.audit_logs from anon, authenticated;

create or replace function public._internal_record_audit_event(
  p_actor_user_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
begin
  insert into public.audit_logs(actor_user_id, action, entity_type, entity_id, metadata)
  values (
    p_actor_user_id,
    left(trim(p_action), 120),
    left(trim(p_entity_type), 80),
    p_entity_id,
    coalesce(p_metadata, '{}')
  )
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public._internal_record_audit_event(uuid, text, text, uuid, jsonb) from public, anon, authenticated;

create or replace function public.record_audit_event(
  p_action text,
  p_entity_type text,
  p_entity_id uuid,
  p_metadata jsonb default '{}'
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_action text := upper(left(trim(coalesce(p_action, '')), 120));
  v_is_order_staff boolean;
  v_is_catalog_staff boolean;
  v_is_settings_admin boolean;
begin
  if v_user is null then
    raise exception 'Unauthorized';
  end if;

  -- Reserved payment/financial audit events can only be emitted inside trusted database transactions.
  if v_action in (
    'PAYMENT_VERIFIED',
    'PAYMENT_HELD',
    'PAYMENT_REJECTED',
    'PAYMENT_BANK_RECEIPT_ATTESTED',
    'ORDER_CONFIRMED',
    'PAYMENT_REFUNDED'
  ) then
    raise exception 'Forbidden: reserved audit action';
  end if;

  v_is_order_staff := public.user_can_manage_orders();
  v_is_catalog_staff := public.user_can_manage_catalog();
  v_is_settings_admin := public.user_can_manage_settings();

  if not (v_is_order_staff or v_is_catalog_staff or v_is_settings_admin) then
    if v_action not in ('DESIGN_UPLOADED', 'DESIGN_REVISION_REQUESTED', 'DESIGN_APPROVED') then
      raise exception 'Forbidden';
    end if;
  end if;

  return public._internal_record_audit_event(v_user, v_action, p_entity_type, p_entity_id, p_metadata);
end;
$$;

revoke all on function public.record_audit_event(text, text, uuid, jsonb) from public, anon;
grant execute on function public.record_audit_event(text, text, uuid, jsonb) to authenticated;

-- =====================================================================
-- 3. ATOMIC PROMO RESERVATIONS & DEACTIVATED PRODUCT CHECKS
-- =====================================================================

alter table public.checkouts
  add column if not exists promo_id uuid references public.promos(id);

update public.checkouts
set promo_id = (coupon_snapshot->>'id')::uuid
where promo_id is null
  and coupon_snapshot is not null
  and (coupon_snapshot->>'id') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

create index if not exists checkouts_promo_active_idx
  on public.checkouts(promo_id, status, expires_at)
  where promo_id is not null;

-- Ensure duplicate promo redemptions for the same order are impossible.
create unique index if not exists promo_redemptions_order_unique_idx
  on public.promo_redemptions(order_id);

create or replace function public.create_checkout_from_cart(p_address_id uuid, p_discount_code text, p_idempotency_key text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_cart uuid;
  v_checkout public.checkouts;
  v_address public.addresses;
  v_profile public.profiles;
  v_promo public.promos;
  v_item record;
  v_sub bigint := 0;
  v_discount bigint := 0;
  v_code text;
  v_ref text;
  v_fingerprint text;
  v_global_used bigint := 0;
  v_customer_used bigint := 0;
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 or length(trim(p_idempotency_key)) > 100 then
    raise exception 'Invalid checkout request';
  end if;

  select id into v_cart from public.carts where user_id = v_user for update;
  if v_cart is null or not exists(select 1 from public.cart_items where cart_id = v_cart) then
    raise exception 'Your bag is empty';
  end if;

  select md5(concat_ws('|',
    v_user::text,
    p_address_id::text,
    upper(trim(coalesce(p_discount_code, ''))),
    coalesce((
      select string_agg(ci.product_id::text || ':' || ci.variant_id::text || ':' || ci.quantity::text, ',' order by ci.product_id, ci.variant_id)
      from public.cart_items ci where ci.cart_id = v_cart
    ), '')
  )) into v_fingerprint;

  select * into v_checkout from public.checkouts where customer_id = v_user and idempotency_key = trim(p_idempotency_key);
  if found then
    if v_checkout.request_fingerprint is not null and v_checkout.request_fingerprint <> v_fingerprint then
      raise exception 'Payload does not match the existing idempotency key';
    end if;
    return jsonb_build_object('checkout', to_jsonb(v_checkout), 'reused', true);
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = v_user;
  if not found then raise exception 'Shipping address is invalid'; end if;
  select * into v_profile from public.profiles where id = v_user;

  for v_item in
    select
      ci.*,
      p.name,
      p.slug,
      p.primary_image_url,
      p.is_active as product_is_active,
      pv.size,
      pv.color,
      pv.sku,
      coalesce(pv.price_paise, p.price_paise) as authoritative_price,
      pv.stock_quantity,
      pv.active as variant_is_active,
      pv.product_id as variant_product_id
    from public.cart_items ci
    join public.products p on p.id = ci.product_id
    join public.product_variants pv on pv.id = ci.variant_id
    where ci.cart_id = v_cart
    for update of p, pv
  loop
    if not v_item.product_is_active or not v_item.variant_is_active or v_item.variant_product_id <> v_item.product_id then
      raise exception 'Item "%" is no longer available', v_item.name;
    end if;
    if v_item.stock_quantity is null or v_item.quantity > v_item.stock_quantity then
      raise exception 'Item "%" is out of stock for the requested quantity', v_item.name;
    end if;
    if v_item.authoritative_price is null or v_item.authoritative_price < 0 then
      raise exception 'A cart item has no valid price';
    end if;
    v_sub := v_sub + (v_item.authoritative_price::bigint * v_item.quantity);
  end loop;

  if p_discount_code is not null and trim(p_discount_code) <> '' then
    v_code := upper(trim(p_discount_code));
    -- Lock the promo row to serialize concurrent reservations across connections.
    select * into v_promo
    from public.promos
    where upper(code) = v_code
      and active
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
    for update;

    if not found or v_sub < v_promo.minimum_order_paise then
      raise exception 'Promo code is invalid or expired';
    end if;

    select
      (select count(*) from public.promo_redemptions pr where pr.promo_id = v_promo.id)
      + (
        select count(*) from public.checkouts c
        where c.promo_id = v_promo.id
          and c.status in ('READY_FOR_PAYMENT', 'PAYMENT_SUBMITTED', 'UNDER_REVIEW', 'HOLD')
          and c.expires_at > now()
      )
    into v_global_used;

    if v_promo.usage_limit is not null and v_global_used >= v_promo.usage_limit then
      raise exception 'Promo usage limit reached';
    end if;

    select
      (select count(*) from public.promo_redemptions pr where pr.promo_id = v_promo.id and pr.user_id = v_user)
      + (
        select count(*) from public.checkouts c
        where c.promo_id = v_promo.id
          and c.customer_id = v_user
          and c.status in ('READY_FOR_PAYMENT', 'PAYMENT_SUBMITTED', 'UNDER_REVIEW', 'HOLD')
          and c.expires_at > now()
      )
    into v_customer_used;

    if v_promo.per_customer_limit is not null and v_customer_used >= v_promo.per_customer_limit then
      raise exception 'Promo customer limit reached';
    end if;

    if v_promo.discount_type = 'PERCENTAGE' then
      v_discount := floor(v_sub * v_promo.discount_value / 100);
    else
      v_discount := v_promo.discount_value;
    end if;
    v_discount := least(v_discount, coalesce(v_promo.maximum_discount_paise, v_discount), v_sub);
  end if;

  v_ref := 'WD-Q-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.checkouts(
    customer_id, idempotency_key, request_fingerprint, checkout_reference,
    subtotal_paise, discount_paise, shipping_paise, final_amount_paise,
    promo_id, coupon_snapshot, customer_snapshot, delivery_address_snapshot, expires_at
  )
  values (
    v_user, trim(p_idempotency_key), v_fingerprint, v_ref,
    v_sub, v_discount, 0, v_sub - v_discount,
    v_promo.id,
    case when v_promo.id is null then null else jsonb_build_object(
      'id', v_promo.id,
      'code', v_promo.code,
      'percentage', case when v_promo.discount_type = 'PERCENTAGE' then v_promo.discount_value else null end,
      'discount_value', v_promo.discount_value
    ) end,
    jsonb_build_object(
      'id', v_user,
      'email', (select email from auth.users where id = v_user),
      'full_name', coalesce(v_profile.first_name || ' ' || v_profile.last_name, v_profile.full_name),
      'phone', v_profile.phone
    ),
    to_jsonb(v_address),
    now() + interval '48 hours'
  ) returning * into v_checkout;

  for v_item in
    select ci.*, p.name, p.slug, p.primary_image_url, pv.size, pv.color, pv.sku, coalesce(pv.price_paise, p.price_paise) as authoritative_price
    from public.cart_items ci
    join public.products p on p.id = ci.product_id
    join public.product_variants pv on pv.id = ci.variant_id
    where ci.cart_id = v_cart
  loop
    insert into public.checkout_items(
      checkout_id, product_id, variant_id, product_name, product_slug, image_url,
      selected_size, quantity, unit_price_paise, line_total_paise, snapshot
    ) values (
      v_checkout.id, v_item.product_id, v_item.variant_id, v_item.name, v_item.slug, v_item.primary_image_url,
      v_item.size, v_item.quantity, v_item.authoritative_price, v_item.authoritative_price * v_item.quantity,
      jsonb_build_object('color', v_item.color, 'sku', v_item.sku, 'size', v_item.size, 'slug', v_item.slug, 'image', v_item.primary_image_url)
    );
  end loop;

  return jsonb_build_object('checkout', to_jsonb(v_checkout), 'reused', false);
exception when unique_violation then
  select * into v_checkout from public.checkouts where customer_id = v_user and idempotency_key = trim(p_idempotency_key);
  if found and (v_checkout.request_fingerprint is null or v_checkout.request_fingerprint = v_fingerprint) then
    return jsonb_build_object('checkout', to_jsonb(v_checkout), 'reused', true);
  end if;
  raise exception 'Checkout idempotency conflict';
end;
$$;

revoke all on function public.create_checkout_from_cart(uuid, text, text) from public;
grant execute on function public.create_checkout_from_cart(uuid, text, text) to authenticated;

create or replace function public.submit_payment_claim_idempotent(
  p_checkout_id uuid, p_payer_name text, p_payer_vpa text, p_utr text,
  p_reported_amount_paise bigint, p_note text, p_storage_key text,
  p_mime_type text, p_size_bytes bigint, p_idempotency_key text,
  p_request_fingerprint text
)
returns public.payment_submissions
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  v_checkout public.checkouts;
  v_submission public.payment_submissions;
  v_promo public.promos;
  v_item record;
  v_items jsonb;
  v_doc_ref text;
  v_global_used bigint := 0;
  v_customer_used bigint := 0;
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  if p_idempotency_key is null or length(trim(p_idempotency_key)) < 16 or length(trim(p_idempotency_key)) > 100 then
    raise exception 'Invalid payment idempotency key';
  end if;

  select * into v_checkout from public.checkouts where id = p_checkout_id and customer_id = v_user for update;
  if not found then raise exception 'Checkout not found'; end if;

  select * into v_submission from public.payment_submissions where checkout_id = p_checkout_id and idempotency_key = trim(p_idempotency_key);
  if found then
    if v_submission.request_fingerprint is not null and v_submission.request_fingerprint <> p_request_fingerprint then
      raise exception 'Payload does not match the existing idempotency key';
    end if;
    return v_submission;
  end if;

  if v_checkout.status not in ('READY_FOR_PAYMENT', 'REJECTED') then
    raise exception 'Payment evidence is already submitted for this checkout';
  end if;
  if v_checkout.expires_at <= now() then raise exception 'Checkout has expired'; end if;

  -- Recheck product and variant eligibility before accepting payment evidence.
  for v_item in
    select ci.product_name, ci.quantity, p.is_active as product_is_active, pv.active as variant_is_active, pv.stock_quantity
    from public.checkout_items ci
    join public.products p on p.id = ci.product_id
    join public.product_variants pv on pv.id = ci.variant_id
    where ci.checkout_id = v_checkout.id
    for update of p, pv
  loop
    if not v_item.product_is_active or not v_item.variant_is_active then
      raise exception 'Item "%" is no longer available. Please start a new checkout.', v_item.product_name;
    end if;
    if v_item.stock_quantity is null or v_item.quantity > v_item.stock_quantity then
      raise exception 'Item "%" is out of stock. Please start a new checkout.', v_item.product_name;
    end if;
  end loop;

  -- If retrying after REJECTED, re-reserve promo capacity atomically.
  if v_checkout.status = 'REJECTED' and coalesce(v_checkout.promo_id, (v_checkout.coupon_snapshot->>'id')::uuid) is not null then
    select * into v_promo
    from public.promos
    where id = coalesce(v_checkout.promo_id, (v_checkout.coupon_snapshot->>'id')::uuid)
      and active
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at >= now())
    for update;
    if not found then raise exception 'Promo code is no longer valid'; end if;

    select
      (select count(*) from public.promo_redemptions pr where pr.promo_id = v_promo.id)
      + (
        select count(*) from public.checkouts c
        where c.promo_id = v_promo.id
          and c.id <> v_checkout.id
          and c.status in ('READY_FOR_PAYMENT', 'PAYMENT_SUBMITTED', 'UNDER_REVIEW', 'HOLD')
          and c.expires_at > now()
      )
    into v_global_used;
    if v_promo.usage_limit is not null and v_global_used >= v_promo.usage_limit then
      raise exception 'Promo usage limit reached';
    end if;

    select
      (select count(*) from public.promo_redemptions pr where pr.promo_id = v_promo.id and pr.user_id = v_user)
      + (
        select count(*) from public.checkouts c
        where c.promo_id = v_promo.id
          and c.customer_id = v_user
          and c.id <> v_checkout.id
          and c.status in ('READY_FOR_PAYMENT', 'PAYMENT_SUBMITTED', 'UNDER_REVIEW', 'HOLD')
          and c.expires_at > now()
      )
    into v_customer_used;
    if v_promo.per_customer_limit is not null and v_customer_used >= v_promo.per_customer_limit then
      raise exception 'Promo customer limit reached';
    end if;
  end if;

  if p_storage_key is null or p_storage_key not like v_user::text || '/' || p_checkout_id::text || '/%' then
    raise exception 'Payment evidence path is invalid';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Unsupported payment evidence type';
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10 * 1024 * 1024 then
    raise exception 'Payment evidence size is invalid';
  end if;
  if coalesce(length(trim(p_payer_name)), 0) < 1 or coalesce(length(trim(p_payer_vpa)), 0) < 3 or coalesce(length(trim(p_utr)), 0) < 4 then
    raise exception 'Payment claim details are invalid';
  end if;
  if p_reported_amount_paise is null or p_reported_amount_paise <= 0 then
    raise exception 'Reported payment amount is invalid';
  end if;

  insert into public.payment_submissions(
    checkout_id, claimed_payer_name, claimed_payer_vpa, claimed_utr,
    reported_amount_paise, note, attempt_no, idempotency_key, request_fingerprint
  )
  values (
    p_checkout_id, left(trim(p_payer_name), 160), left(trim(p_payer_vpa), 160), left(trim(p_utr), 120),
    p_reported_amount_paise, left(nullif(trim(p_note), ''), 1000),
    coalesce((select max(attempt_no) + 1 from public.payment_submissions where checkout_id = p_checkout_id), 1),
    trim(p_idempotency_key), p_request_fingerprint
  )
  returning * into v_submission;

  insert into public.payment_evidence(payment_submission_id, storage_key, mime_type, size_bytes)
  values (v_submission.id, p_storage_key, p_mime_type, p_size_bytes);

  update public.checkouts set status = 'PAYMENT_SUBMITTED', version = version + 1, updated_at = now() where id = p_checkout_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', product_name, 'size', selected_size, 'quantity', quantity,
    'image_url', image_url, 'unit_price_paise', unit_price_paise, 'line_total_paise', line_total_paise
  ) order by id), '[]'::jsonb) into v_items
  from public.checkout_items where checkout_id = p_checkout_id;

  v_doc_ref := 'WD-RC-' || to_char(v_submission.submitted_at, 'YYYYMMDD') || '-' || upper(substr(replace(v_submission.id::text, '-', ''), 1, 8));
  insert into public.billing_documents(document_reference, document_type, user_id, checkout_id, payment_submission_id, snapshot)
  values (
    v_doc_ref, 'PROVISIONAL_RECEIPT', v_user, v_checkout.id, v_submission.id,
    jsonb_build_object(
      'document_reference', v_doc_ref, 'document_type', 'PROVISIONAL_RECEIPT',
      'checkout_reference', v_checkout.checkout_reference,
      'customer_name', v_checkout.customer_snapshot->>'full_name',
      'customer_email', v_checkout.customer_snapshot->>'email',
      'document_date', v_submission.submitted_at, 'items', v_items,
      'subtotal_paise', v_checkout.subtotal_paise, 'discount_paise', v_checkout.discount_paise,
      'shipping_paise', v_checkout.shipping_paise, 'tax_paise', 0, 'total_paise', v_checkout.final_amount_paise,
      'reported_amount_paise', v_submission.reported_amount_paise, 'payment_method', 'UPI',
      'payment_status', 'VERIFICATION_PENDING', 'shipping_address', v_checkout.delivery_address_snapshot
    )
  )
  on conflict (payment_submission_id) do update set snapshot = public.billing_documents.snapshot;

  insert into public.notification_outbox(business_event_id, recipient_user_id, recipient_scope, channel, payload, idempotency_key)
  values
    ('PAYMENT_CLAIM_SUBMITTED:' || v_submission.id, null, 'ADMIN', 'IN_APP', jsonb_build_object('submission_id', v_submission.id, 'checkout_id', v_checkout.id, 'checkout_reference', v_checkout.checkout_reference, 'amount_paise', v_checkout.final_amount_paise), 'PAYMENT_CLAIM_SUBMITTED:' || v_submission.id),
    ('BUYER_PAYMENT_SUBMITTED:' || v_submission.id, v_checkout.customer_id, 'BUYER', 'EMAIL', jsonb_build_object('template', 'PAYMENT_SUBMITTED', 'checkout_id', v_checkout.id, 'checkout_reference', v_checkout.checkout_reference, 'customer_snapshot', v_checkout.customer_snapshot, 'amount_paise', v_checkout.final_amount_paise, 'reported_amount_paise', v_submission.reported_amount_paise, 'payment_method', 'UPI', 'payment_reference', right(trim(p_utr), 4), 'submitted_at', v_submission.submitted_at, 'items', v_items), 'BUYER_PAYMENT_SUBMITTED:' || v_submission.id)
  on conflict do nothing;

  return v_submission;
exception when unique_violation then
  select * into v_submission from public.payment_submissions where checkout_id = p_checkout_id and idempotency_key = trim(p_idempotency_key);
  if found and (v_submission.request_fingerprint is null or v_submission.request_fingerprint = p_request_fingerprint) then
    return v_submission;
  end if;
  raise exception 'Payment idempotency conflict';
end;
$$;

revoke all on function public.submit_payment_claim_idempotent(uuid, text, text, text, bigint, text, text, text, bigint, text, text) from public;
grant execute on function public.submit_payment_claim_idempotent(uuid, text, text, text, bigint, text, text, text, bigint, text, text) to authenticated;

create or replace function public.approve_payment_submission(
  p_submission_id uuid,
  p_receiving_account_ref text,
  p_verified_transaction_ref text,
  p_actual_amount_paise bigint,
  p_bank_credit_at timestamptz,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin uuid := auth.uid();
  v_submission public.payment_submissions;
  v_checkout public.checkouts;
  v_order public.orders;
  v_promo public.promos;
  v_promo_id uuid;
  v_item record;
  v_items jsonb;
  v_audit uuid;
  v_attest_audit uuid;
  v_bank uuid;
  v_doc_ref text;
  v_global_used bigint := 0;
  v_customer_used bigint := 0;
begin
  if v_admin is null or not public.user_can_verify_payments() then raise exception 'Forbidden'; end if;

  select * into v_submission from public.payment_submissions where id = p_submission_id for update;
  if not found then raise exception 'Payment submission not found'; end if;

  select * into v_checkout from public.checkouts where id = v_submission.checkout_id for update;
  if v_checkout.status = 'VERIFIED' then
    select * into v_order from public.orders where checkout_id = v_checkout.id;
    return jsonb_build_object('order_id', v_order.id, 'idempotent', true);
  end if;
  if v_checkout.status in ('EXPIRED', 'CANCELLED', 'REJECTED') then
    raise exception 'Checkout is not eligible for approval';
  end if;

  if p_receiving_account_ref is null or trim(p_receiving_account_ref) = '' or p_verified_transaction_ref is null or trim(p_verified_transaction_ref) = '' then
    raise exception 'Bank account and transaction reference are required';
  end if;
  if p_actual_amount_paise <> v_checkout.final_amount_paise then
    raise exception 'Credited amount does not exactly match checkout amount';
  end if;
  if p_bank_credit_at is null then
    raise exception 'Bank credit time is required';
  end if;

  -- Recheck promo capacity atomically at approval time.
  v_promo_id := coalesce(v_checkout.promo_id, (v_checkout.coupon_snapshot->>'id')::uuid);
  if v_promo_id is not null then
    select * into v_promo from public.promos where id = v_promo_id for update;
    if not found then raise exception 'Promo record not found'; end if;
    select count(*) into v_global_used from public.promo_redemptions where promo_id = v_promo_id;
    if v_promo.usage_limit is not null and v_global_used >= v_promo.usage_limit then
      raise exception 'Promo usage limit reached';
    end if;
    select count(*) into v_customer_used from public.promo_redemptions where promo_id = v_promo_id and user_id = v_checkout.customer_id;
    if v_promo.per_customer_limit is not null and v_customer_used >= v_promo.per_customer_limit then
      raise exception 'Promo customer limit reached';
    end if;
  end if;

  -- Recheck product and variant active status before confirming order and deducting stock.
  for v_item in
    select ci.*, p.is_active as product_is_active, pv.active as variant_is_active, pv.stock_quantity
    from public.checkout_items ci
    join public.products p on p.id = ci.product_id
    join public.product_variants pv on pv.id = ci.variant_id
    where ci.checkout_id = v_checkout.id
    for update of p, pv
  loop
    if not v_item.product_is_active or not v_item.variant_is_active then
      raise exception 'Item "%" was deactivated after checkout. Hold or reject with finance reconciliation.', v_item.product_name;
    end if;
    if v_item.stock_quantity is null or v_item.stock_quantity < v_item.quantity then
      raise exception 'Inventory changed before approval';
    end if;
  end loop;

  insert into public.bank_verifications(
    payment_submission_id, receiving_account_ref, verified_transaction_ref,
    actual_credit_amount_paise, bank_credit_at, verifier_admin_id, decision, reason
  )
  values (
    p_submission_id, trim(p_receiving_account_ref), trim(p_verified_transaction_ref),
    p_actual_amount_paise, p_bank_credit_at, v_admin, 'VERIFIED', p_reason
  )
  returning id into v_bank;

  update public.payment_submissions set status = 'VERIFIED', updated_at = now() where id = p_submission_id;
  update public.checkouts set status = 'VERIFIED', version = version + 1, updated_at = now() where id = v_checkout.id;

  insert into public.orders(
    order_number, user_id, status, payment_status, subtotal_paise, discount_paise,
    shipping_paise, tax_paise, total_paise, shipping_address, promo_id, discount_code,
    checkout_id, verified_payment_reference, confirmed_at
  )
  values (
    'WD-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    v_checkout.customer_id, 'CONFIRMED', 'PAID', v_checkout.subtotal_paise, v_checkout.discount_paise,
    0, 0, v_checkout.final_amount_paise, v_checkout.delivery_address_snapshot,
    v_promo_id, v_checkout.coupon_snapshot->>'code',
    v_checkout.id, trim(p_verified_transaction_ref), now()
  )
  returning * into v_order;

  for v_item in select * from public.checkout_items where checkout_id = v_checkout.id loop
    insert into public.order_items(order_id, product_id, product_name, size, quantity, unit_price_paise, variant_id, variant_snapshot)
    values (v_order.id, v_item.product_id, v_item.product_name, v_item.selected_size, v_item.quantity, v_item.unit_price_paise, v_item.variant_id, v_item.snapshot);
    update public.product_variants set stock_quantity = stock_quantity - v_item.quantity, updated_at = now()
    where id = v_item.variant_id and stock_quantity >= v_item.quantity;
    if not found then raise exception 'Inventory changed before approval'; end if;
  end loop;

  if v_promo_id is not null then
    insert into public.promo_redemptions(promo_id, user_id, order_id)
    values (v_promo_id, v_checkout.customer_id, v_order.id)
    on conflict (order_id) do nothing;
  end if;

  insert into public.order_status_history(order_id, new_status, actor_user_id, reason)
  values (v_order.id, 'CONFIRMED', v_admin, 'Manual bank credit verified');

  insert into public.monetary_events(order_id, checkout_id, payment_submission_id, event_type, amount_paise, trusted_actor_id, source)
  values (v_order.id, v_checkout.id, p_submission_id, 'PAYMENT_VERIFIED', p_actual_amount_paise, v_admin, 'HUMAN_BANK_REVIEW');

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', product_name, 'size', size, 'quantity', quantity,
    'unit_price_paise', unit_price_paise, 'line_total_paise', unit_price_paise * quantity
  ) order by id), '[]'::jsonb) into v_items
  from public.order_items where order_id = v_order.id;

  v_doc_ref := 'WD-INV-' || to_char(now(), 'YYYYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
  insert into public.billing_documents(document_reference, document_type, user_id, checkout_id, order_id, payment_submission_id, snapshot)
  values (
    v_doc_ref, 'FINAL_INVOICE', v_order.user_id, v_checkout.id, v_order.id, null,
    jsonb_build_object(
      'document_reference', v_doc_ref, 'document_type', 'FINAL_INVOICE',
      'checkout_reference', v_checkout.checkout_reference, 'order_number', v_order.order_number,
      'customer_name', v_checkout.customer_snapshot->>'full_name', 'customer_email', v_checkout.customer_snapshot->>'email',
      'document_date', v_order.confirmed_at, 'items', v_items,
      'subtotal_paise', v_order.subtotal_paise, 'discount_paise', v_order.discount_paise,
      'shipping_paise', v_order.shipping_paise, 'tax_paise', v_order.tax_paise, 'total_paise', v_order.total_paise,
      'payment_method', 'UPI', 'payment_status', 'VERIFIED', 'shipping_address', v_order.shipping_address
    )
  )
  on conflict (order_id, document_type) do nothing;

  v_audit := public._internal_record_audit_event(
    v_admin, 'PAYMENT_VERIFIED', 'payment_submission', p_submission_id,
    jsonb_build_object('order_id', v_order.id, 'amount_paise', p_actual_amount_paise, 'bank_verification_id', v_bank, 'invoice_reference', v_doc_ref)
  );
  v_attest_audit := public._internal_record_audit_event(
    v_admin, 'PAYMENT_BANK_RECEIPT_ATTESTED', 'payment_submission', p_submission_id,
    jsonb_build_object('order_id', v_order.id, 'actual_amount_paise', p_actual_amount_paise, 'bank_credit_at', p_bank_credit_at, 'attested', true)
  );

  insert into public.notification_outbox(business_event_id, recipient_user_id, order_id, recipient_scope, channel, payload, idempotency_key)
  values ('ORDER_CONFIRMED:' || v_order.id, v_checkout.customer_id, v_order.id, 'BUYER', 'EMAIL', jsonb_build_object('template', 'ORDER_CONFIRMED', 'order_number', v_order.order_number), 'ORDER_CONFIRMED:' || v_order.id)
  on conflict do nothing;

  insert into public.notification_outbox(business_event_id, recipient_user_id, channel, payload, idempotency_key)
  values ('ORDER_CONFIRMED_IN_APP:' || v_order.id, v_checkout.customer_id, 'IN_APP', jsonb_build_object('order_id', v_order.id), 'ORDER_CONFIRMED_IN_APP:' || v_order.id)
  on conflict do nothing;

  return jsonb_build_object('order_id', v_order.id, 'invoice_reference', v_doc_ref, 'idempotent', false, 'audit_id', v_audit, 'attestation_audit_id', v_attest_audit);
end;
$$;

revoke all on function public.approve_payment_submission(uuid, text, text, bigint, timestamptz, text) from public;
grant execute on function public.approve_payment_submission(uuid, text, text, bigint, timestamptz, text) to authenticated;

create or replace function public.review_payment_submission(p_submission_id uuid, p_decision text, p_reason text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_admin uuid := auth.uid();
  v_submission public.payment_submissions;
  v_checkout public.checkouts;
  v_event text;
begin
  if v_admin is null or not public.user_can_verify_payments() then raise exception 'Forbidden'; end if;
  if p_decision not in ('HOLD', 'REJECTED') or coalesce(length(trim(p_reason)), 0) < 3 then
    raise exception 'A decision and reason are required';
  end if;
  select * into v_submission from public.payment_submissions where id = p_submission_id for update;
  if not found then raise exception 'Payment submission not found'; end if;
  select * into v_checkout from public.checkouts where id = v_submission.checkout_id for update;
  if v_submission.status = 'VERIFIED' or v_checkout.status = 'VERIFIED' then
    raise exception 'Verified payment cannot be changed';
  end if;
  update public.payment_submissions set status = p_decision, updated_at = now() where id = p_submission_id;
  update public.checkouts set status = p_decision, version = version + 1, updated_at = now() where id = v_checkout.id;
  insert into public.payment_exceptions(checkout_id, payment_submission_id, reason_category, review_state, assigned_reviewer, resolution_notes)
  values (v_checkout.id, p_submission_id, p_reason, 'OPEN', v_admin, p_reason);
  v_event := case when p_decision = 'HOLD' then 'PAYMENT_HELD' else 'PAYMENT_REJECTED' end;
  perform public._internal_record_audit_event(v_admin, v_event, 'payment_submission', p_submission_id, jsonb_build_object('reason', left(trim(p_reason), 500)));
end;
$$;

revoke all on function public.review_payment_submission(uuid, text, text) from public;
grant execute on function public.review_payment_submission(uuid, text, text) to authenticated;

-- =====================================================================
-- 4. SHIPPER EMAIL UPDATE (HISTORICAL SNAPSHOTS PRESERVED, UNVERIFIED)
-- =====================================================================

update public.shippers
set email = 'gettharama@gmail.com',
    contact_status = 'PENDING_TEST',
    updated_at = now()
where is_default = true
  and email = 'motisanjay04@gmail.com';
