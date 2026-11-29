-- Harden the existing outbox lifecycle without introducing another queue.
update storage.buckets set file_size_limit = 10 * 1024 * 1024, allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[] where id = 'product-images';
update storage.buckets set file_size_limit = 5 * 1024 * 1024, allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[] where id = 'payment-evidence';
update storage.buckets set file_size_limit = 5 * 1024 * 1024, allowed_mime_types = array['image/jpeg','image/png','image/webp']::text[] where id = 'merchant-qr';
update storage.buckets set file_size_limit = 10 * 1024 * 1024, allowed_mime_types = array['image/jpeg','image/png','image/webp','application/pdf']::text[] where id = 'customer-designs';

-- The trigger supplies event_type for legacy functions whose insert lists predate
-- the event_type column, while keeping the business_event_id as the source of truth.
create or replace function public.set_notification_outbox_event_type()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.event_type is null or btrim(new.event_type) = '' then
    new.event_type := coalesce(nullif(split_part(new.business_event_id, ':', 1), ''), 'SYSTEM');
  end if;
  return new;
end;
$$;
drop trigger if exists notification_outbox_event_type on public.notification_outbox;
create trigger notification_outbox_event_type before insert on public.notification_outbox
for each row execute function public.set_notification_outbox_event_type();
revoke all on function public.set_notification_outbox_event_type() from public;

-- Queue the initial checkout acknowledgement only after checkout_items have
-- been inserted. A deferred trigger makes this idempotent and transactional.
create or replace function public.enqueue_checkout_acknowledgement()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_items jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'product_name', product_name,
    'size', selected_size,
    'quantity', quantity,
    'image_url', image_url
  ) order by id), '[]'::jsonb)
  into v_items
  from public.checkout_items
  where checkout_id = new.id;

  insert into public.notification_outbox(
    business_event_id, recipient_user_id, recipient_scope, channel, payload, idempotency_key
  ) values (
    'CHECKOUT_CREATED:' || new.id,
    new.customer_id,
    'BUYER',
    'EMAIL',
    jsonb_build_object(
      'template', 'CHECKOUT_CREATED',
      'subject', 'WeDrip - Your order request has been received',
      'checkout_id', new.id,
      'checkout_reference', new.checkout_reference,
      'amount_paise', new.final_amount_paise,
      'items', v_items,
      'payment_page_path', '/checkout?checkout_id=' || new.id
    ),
    'CHECKOUT_CREATED:' || new.id
  ) on conflict do nothing;
  return new;
end;
$$;
drop trigger if exists checkouts_acknowledgement_outbox on public.checkouts;
create constraint trigger checkouts_acknowledgement_outbox
after insert on public.checkouts
deferrable initially deferred
for each row execute function public.enqueue_checkout_acknowledgement();
revoke all on function public.enqueue_checkout_acknowledgement() from public;

-- Include the uploaded product image in both buyer and merchant confirmation
-- events. The worker removes price fields from merchant-facing payloads.
create or replace function public.enqueue_buyer_order_confirmation()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.status = 'CONFIRMED' and new.payment_status = 'PAID' then
    insert into public.notification_outbox(
      business_event_id, recipient_user_id, order_id, recipient_scope, channel, payload, idempotency_key
    )
    values
      ('BUYER_ORDER_CONFIRMED:' || new.id, new.user_id, new.id, 'BUYER', 'EMAIL',
       jsonb_build_object('template', 'ORDER_CONFIRMED', 'subject', 'WeDrip - Your order is confirmed', 'order_number', new.order_number, 'checkout_id', new.checkout_id),
       'BUYER_ORDER_CONFIRMED:' || new.id),
      ('BUYER_ORDER_CONFIRMED_WHATSAPP:' || new.id, new.user_id, new.id, 'BUYER', 'WHATSAPP',
       jsonb_build_object('template', 'ORDER_CONFIRMED_WHATSAPP', 'order_number', new.order_number, 'checkout_id', new.checkout_id),
       'BUYER_ORDER_CONFIRMED_WHATSAPP:' || new.id)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists orders_confirmation_outbox on public.orders;
create trigger orders_confirmation_outbox after insert on public.orders
for each row execute function public.enqueue_buyer_order_confirmation();
revoke all on function public.enqueue_buyer_order_confirmation() from public;

-- Assignment is the fulfilment gate. Queue merchant email/WhatsApp only after
-- a verified paid order has an active verified shipper assignment.
create or replace function public.enqueue_shipper_assignment_notifications()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order public.orders;
  v_event_suffix text := new.order_id::text || ':' || new.version::text;
begin
  select * into v_order from public.orders where id = new.order_id;
  if found and v_order.status not in ('CANCELLED', 'DELIVERED') and v_order.payment_status = 'PAID' and v_order.verified_payment_reference is not null then
    insert into public.notification_outbox(
      business_event_id, order_id, recipient_scope, channel, payload, idempotency_key
    ) values
      ('SHIPPER_ORDER_PREPARE_EMAIL:' || v_event_suffix, new.order_id, 'SHIPPER', 'EMAIL',
       jsonb_build_object('template', 'SHIPPER_ORDER_PREPARE_EMAIL', 'instruction', 'PAYMENT VERIFIED - PREPARE ORDER'),
       'SHIPPER_ORDER_PREPARE_EMAIL:' || v_event_suffix),
      ('SHIPPER_ORDER_PREPARE_WHATSAPP:' || v_event_suffix, new.order_id, 'SHIPPER', 'WHATSAPP',
       jsonb_build_object('template', 'SHIPPER_ORDER_PREPARE_WHATSAPP', 'instruction', 'PAYMENT VERIFIED - PREPARE ORDER'),
       'SHIPPER_ORDER_PREPARE_WHATSAPP:' || v_event_suffix)
    on conflict do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists order_shipper_assignment_notifications on public.order_shipper_assignments;
create trigger order_shipper_assignment_notifications
after insert or update on public.order_shipper_assignments
for each row execute function public.enqueue_shipper_assignment_notifications();
revoke all on function public.enqueue_shipper_assignment_notifications() from public;
