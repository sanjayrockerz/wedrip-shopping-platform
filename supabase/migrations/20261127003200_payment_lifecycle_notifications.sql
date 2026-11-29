-- Complete the durable notification edges for payment submission and rejection.
-- Delivery remains disabled until the release flags and provider are configured.

create or replace function public.submit_payment_claim(
  p_checkout_id uuid,
  p_payer_name text,
  p_payer_vpa text,
  p_utr text,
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
begin
  if v_user is null then raise exception 'Unauthorized'; end if;
  select * into v_checkout
    from public.checkouts
   where id = p_checkout_id and customer_id = v_user
   for update;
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

  select coalesce(max(attempt_no), 0) + 1 into v_attempt
    from public.payment_submissions
   where checkout_id = p_checkout_id;

  insert into public.payment_submissions(
    checkout_id, claimed_payer_name, claimed_payer_vpa, claimed_utr, note, attempt_no
  ) values (
    p_checkout_id, left(trim(p_payer_name), 160), left(trim(p_payer_vpa), 160),
    left(trim(p_utr), 120), left(nullif(trim(p_note), ''), 1000), v_attempt
  ) returning * into v_submission;

  insert into public.payment_evidence(payment_submission_id, storage_key, mime_type, size_bytes)
  values (v_submission.id, p_storage_key, p_mime_type, p_size_bytes);

  update public.checkouts
     set status = 'PAYMENT_SUBMITTED', version = version + 1, updated_at = now()
   where id = p_checkout_id;

  insert into public.notification_outbox(
    business_event_id, order_id, recipient_scope, channel, payload, idempotency_key
  ) values (
    'PAYMENT_CLAIM_SUBMITTED:' || v_submission.id,
    null,
    'ADMIN',
    'IN_APP',
    jsonb_build_object(
      'submission_id', v_submission.id,
      'checkout_id', v_checkout.id,
      'checkout_reference', v_checkout.checkout_reference,
      'amount_paise', v_checkout.final_amount_paise
    ),
    'PAYMENT_CLAIM_SUBMITTED:' || v_submission.id
  ) on conflict do nothing;

  return v_submission;
end;
$$;

revoke all on function public.submit_payment_claim(uuid, text, text, text, text, text, text, bigint) from public;
grant execute on function public.submit_payment_claim(uuid, text, text, text, text, text, text, bigint) to authenticated;

create or replace function public.review_payment_submission(
  p_submission_id uuid,
  p_decision text,
  p_reason text
)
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
  insert into public.payment_exceptions(
    checkout_id, payment_submission_id, reason_category, review_state, assigned_reviewer, resolution_notes
  ) values (v_checkout.id, p_submission_id, p_reason, 'OPEN', v_admin, p_reason);

  v_event := case when p_decision = 'HOLD' then 'PAYMENT_HELD' else 'PAYMENT_REJECTED' end;
  perform public.record_audit_event(v_event, 'payment_submission', p_submission_id, jsonb_build_object('reason', left(trim(p_reason), 500)));

  if p_decision = 'REJECTED' then
    insert into public.monetary_events(
      checkout_id, payment_submission_id, event_type, amount_paise, trusted_actor_id, source
    ) values (v_checkout.id, p_submission_id, 'PAYMENT_REJECTED', v_checkout.final_amount_paise, v_admin, 'HUMAN_BANK_REVIEW');

    insert into public.notification_outbox(
      business_event_id, recipient_user_id, recipient_scope, channel, payload, idempotency_key
    ) values (
      'PAYMENT_REJECTED:' || p_submission_id,
      v_checkout.customer_id,
      'BUYER',
      'EMAIL',
      jsonb_build_object(
        'template', 'PAYMENT_VERIFICATION_ISSUE',
        'checkout_reference', v_checkout.checkout_reference,
        'subject', 'WeDrip - Payment verification issue',
        'reason', 'We could not verify the submitted payment details. Please contact support and do not pay again immediately.'
      ),
      'PAYMENT_REJECTED:' || p_submission_id
    ) on conflict do nothing;
  end if;
end;
$$;

revoke all on function public.review_payment_submission(uuid, text, text) from public;
grant execute on function public.review_payment_submission(uuid, text, text) to authenticated;
