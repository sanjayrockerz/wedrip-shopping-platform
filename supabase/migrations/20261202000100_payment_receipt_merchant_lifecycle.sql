-- Payment lifecycle correction: no checkout acknowledgement, one payment
-- submission receipt, and automatic default-merchant fulfilment assignment.

drop trigger if exists checkouts_acknowledgement_outbox on public.checkouts;

alter table public.payment_submissions
  add column if not exists reported_amount_paise bigint
  check (reported_amount_paise is null or reported_amount_paise > 0);

drop function if exists public.submit_payment_claim(uuid, text, text, text, text, text, text, bigint);

create or replace function public.submit_payment_claim(
  p_checkout_id uuid,
  p_payer_name text,
  p_payer_vpa text,
  p_utr text,
  p_reported_amount_paise bigint,
  p_note text,
  p_storage_key text,
  p_mime_type text,
  p_size_bytes bigint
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
  v_attempt integer;
  v_items jsonb;
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  select * into v_checkout from public.checkouts
   where id = p_checkout_id and customer_id = v_user for update;
  if not found or v_checkout.status not in ('READY_FOR_PAYMENT', 'REJECTED') then
    raise exception 'Checkout is not accepting payment evidence';
  end if;
  if v_checkout.expires_at <= now() then raise exception 'Checkout has expired'; end if;
  if p_storage_key is null or p_storage_key not like v_user::text || '/' || p_checkout_id::text || '/%' then
    raise exception 'Payment evidence path is invalid';
  end if;
  if p_mime_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'Unsupported payment evidence type';
  end if;
  if p_size_bytes is null or p_size_bytes <= 0 or p_size_bytes > 10 * 1024 * 1024 then
    raise exception 'Payment evidence size is invalid';
  end if;
  if coalesce(length(trim(p_payer_name)), 0) < 1
     or coalesce(length(trim(p_payer_vpa)), 0) < 3
     or coalesce(length(trim(p_utr)), 0) < 4 then
    raise exception 'Payment claim details are invalid';
  end if;
  if p_reported_amount_paise is null or p_reported_amount_paise <= 0 then
    raise exception 'Reported payment amount is invalid';
  end if;

  select coalesce(max(attempt_no), 0) + 1 into v_attempt
    from public.payment_submissions where checkout_id = p_checkout_id;
  insert into public.payment_submissions(
    checkout_id, claimed_payer_name, claimed_payer_vpa, claimed_utr,
    reported_amount_paise, note, attempt_no
  ) values (
    p_checkout_id, left(trim(p_payer_name), 160), left(trim(p_payer_vpa), 160),
    left(trim(p_utr), 120), p_reported_amount_paise,
    left(nullif(trim(p_note), ''), 1000), v_attempt
  ) returning * into v_submission;
  insert into public.payment_evidence(payment_submission_id, storage_key, mime_type, size_bytes)
  values (v_submission.id, p_storage_key, p_mime_type, p_size_bytes);
  update public.checkouts set status = 'PAYMENT_SUBMITTED', version = version + 1, updated_at = now()
   where id = p_checkout_id;

  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', product_name, 'size', selected_size, 'quantity', quantity,
    'image_url', image_url, 'unit_price_paise', unit_price_paise,
    'line_total_paise', line_total_paise
  ) order by id), '[]'::jsonb) into v_items
  from public.checkout_items where checkout_id = p_checkout_id;

  insert into public.notification_outbox(
    business_event_id, recipient_user_id, recipient_scope, channel, payload, idempotency_key
  ) values
  (
    'PAYMENT_CLAIM_SUBMITTED:' || v_submission.id, null, 'ADMIN', 'IN_APP',
    jsonb_build_object('submission_id', v_submission.id, 'checkout_id', v_checkout.id,
      'checkout_reference', v_checkout.checkout_reference, 'amount_paise', v_checkout.final_amount_paise),
    'PAYMENT_CLAIM_SUBMITTED:' || v_submission.id
  ),
  (
    'BUYER_PAYMENT_SUBMITTED:' || v_submission.id, v_checkout.customer_id, 'BUYER', 'EMAIL',
    jsonb_build_object(
      'template', 'PAYMENT_SUBMITTED', 'checkout_id', v_checkout.id,
      'checkout_reference', v_checkout.checkout_reference, 'customer_snapshot', v_checkout.customer_snapshot,
      'amount_paise', v_checkout.final_amount_paise,
      'reported_amount_paise', v_submission.reported_amount_paise,
      'payment_method', 'UPI', 'payment_reference', right(trim(p_utr), 4),
      'submitted_at', v_submission.submitted_at, 'items', v_items
    ),
    'BUYER_PAYMENT_SUBMITTED:' || v_submission.id
  ) on conflict do nothing;
  return v_submission;
end;
$$;

revoke all on function public.submit_payment_claim(uuid, text, text, text, bigint, text, text, text, bigint) from public;
grant execute on function public.submit_payment_claim(uuid, text, text, text, bigint, text, text, text, bigint) to authenticated;

-- The default merchant is an assignment, not a second notification system. If
-- no eligible default exists, no merchant event is created and the order stays
-- recoverable in the confirmed-awaiting-assignment view.
create or replace function public.assign_default_merchant_after_order()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare v_shipper public.shippers;
begin
  if new.status = 'CONFIRMED' and new.payment_status = 'PAID' then
    select * into v_shipper from public.shippers
     where is_default and is_active and contact_status = 'VERIFIED'
     order by updated_at desc limit 1;
    if found then
      insert into public.order_shipper_assignments(
        order_id, shipper_id, shipper_name, shipper_email, shipper_whatsapp, assigned_by
      ) values (
        new.id, v_shipper.id, v_shipper.name, v_shipper.email, v_shipper.whatsapp_number, auth.uid()
      ) on conflict (order_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_default_merchant_assignment on public.orders;
create trigger orders_default_merchant_assignment
after insert on public.orders
for each row execute function public.assign_default_merchant_after_order();
revoke all on function public.assign_default_merchant_after_order() from public;

