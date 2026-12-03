import { NextRequest } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { fulfilmentNotificationsEnabled, loadSafeNotificationOrder, publicImageUrl, redactProviderError, sendProviderMessage } from "@/lib/fulfilment-notifications";

async function processNotifications(request: NextRequest) {
  const secret = process.env.WEDRIP_NOTIFICATION_WORKER_SECRET;
  const cronSecret = process.env.CRON_SECRET;
  const bearer = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  const workerAuthorized = Boolean(secret && (request.headers.get("x-wedrip-worker-secret") === secret || bearer === secret));
  const cronAuthorized = Boolean(cronSecret && bearer === cronSecret);
  if (!workerAuthorized && !cronAuthorized) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!fulfilmentNotificationsEnabled()) return Response.json({ status: "BLOCKED", reason: "Fulfilment notification delivery is disabled." }, { status: 503 });
  const client = getSupabaseAdminClient();
  if (!client) return Response.json({ status: "BLOCKED", reason: "Privileged database adapter is not configured." }, { status: 503 });

  const worker = `worker-${crypto.randomUUID()}`;
  const { data: events, error } = await client.rpc("claim_notification_outbox", { p_worker_id: worker, p_limit: 20 });
  if (error) return Response.json({ error: "Notification claim failed." }, { status: 500 });

  const results = [];
  for (const event of events ?? []) {
    try {
      if (event.channel === "IN_APP") {
        await client.rpc("complete_notification_outbox", { p_id: event.id, p_worker_id: worker, p_provider_message_id: "internal", p_error: null, p_retry: false });
        results.push({ id: event.id, status: "SENT" });
        continue;
      }

      const order = event.order_id ? await loadSafeNotificationOrder(client, event.order_id) : null;
      const checkoutRecord = !order && event.payload?.checkout_id ? (await client.from("checkouts").select("customer_snapshot").eq("id", event.payload.checkout_id).maybeSingle()).data : null;
      const buyer = event.recipient_user_id ? await client.auth.admin.getUserById(event.recipient_user_id) : null;
      const assignment = Array.isArray(order?.order_shipper_assignments) ? order.order_shipper_assignments[0] : order?.order_shipper_assignments;
      const isShipper = event.recipient_scope === "SHIPPER";
      const isBuyerWhatsApp = !isShipper && event.channel === "WHATSAPP";
      const recipient = isShipper
        ? event.channel === "EMAIL" ? assignment?.shipper_email : assignment?.shipper_whatsapp
        : isBuyerWhatsApp ? (process.env.WEDRIP_ORDER_WHATSAPP_RECIPIENT ?? "91861032662")
        : buyer?.data.user?.email;
      const checkout = Array.isArray(order?.checkouts) ? order.checkouts[0] : order?.checkouts;
      const snapshot = checkoutRecord?.customer_snapshot && typeof checkoutRecord.customer_snapshot === "object" ? checkoutRecord.customer_snapshot as Record<string, unknown> : event.payload?.customer_snapshot && typeof event.payload.customer_snapshot === "object" ? event.payload.customer_snapshot as Record<string, unknown> : null;
      const rawItems = order?.order_items ?? event.payload?.items ?? [];
      const merchantMessage = isShipper || isBuyerWhatsApp;
      const items = rawItems.map((item: Record<string, unknown>) => {
        const snapshot = (item.variant_snapshot && typeof item.variant_snapshot === "object" ? item.variant_snapshot : {}) as Record<string, unknown>;
        return merchantMessage
          ? { product_name: item.product_name, size: item.size, quantity: item.quantity, image_url: publicImageUrl(snapshot.image) }
          : { ...item, image_url: publicImageUrl(snapshot.image) };
      });
      const imageUrls = items.map((item: Record<string, unknown>) => item.image_url).filter((value: unknown): value is string => typeof value === "string" && value.length > 0);
      const payload = {
        ...(event.payload ?? {}),
        template: event.event_type,
        order_number: order?.order_number,
        checkout_reference: checkout?.checkout_reference ?? event.payload?.checkout_reference,
        customer_name: snapshot?.full_name ?? undefined,
        customer_phone: snapshot?.phone ?? (order?.shipping_address as Record<string, unknown> | null)?.phone ?? undefined,
        amount_paise: event.payload?.amount_paise ?? (merchantMessage ? undefined : order?.total_paise),
        reported_amount_paise: event.payload?.reported_amount_paise ?? undefined,
        submitted_at: event.payload?.submitted_at ?? undefined,
        payment_reference: event.payload?.payment_reference ?? undefined,
        payment_method: event.payload?.payment_method ?? (order ? "UPI" : undefined),
        subtotal_paise: order?.subtotal_paise,
        discount_paise: order?.discount_paise,
        shipping_paise: order?.shipping_paise,
        tax_paise: order?.tax_paise,
        payment_page_url: event.payload?.payment_page_path ? `${process.env.NEXT_PUBLIC_APP_URL ?? "https://wedrip-editorial.vercel.app"}${event.payload.payment_page_path}` : undefined,
        invoice_url: order?.id && !merchantMessage ? `${process.env.NEXT_PUBLIC_APP_URL ?? "https://wedrip-editorial.vercel.app"}/api/orders/${order.id}/invoice` : undefined,
        receipt_url: event.payload?.checkout_id && !merchantMessage ? `${process.env.NEXT_PUBLIC_APP_URL ?? "https://wedrip-editorial.vercel.app"}/api/checkouts/${event.payload.checkout_id}/receipt` : undefined,
        status: order?.status,
        items,
        image_urls: imageUrls,
        message_text: merchantMessage ? "Payment verified. Please prepare the WeDrip order and use the attached product image." : undefined,
        address: order?.shipping_address,
        total_paise: merchantMessage ? undefined : order?.total_paise,
      };
      await client.from("notification_outbox").update({ recipient_address: recipient ?? null }).eq("id", event.id);
      const messageId = await sendProviderMessage(event.channel, recipient ?? "", payload, event.idempotency_key);
      await client.rpc("complete_notification_outbox", { p_id: event.id, p_worker_id: worker, p_provider_message_id: messageId, p_error: null, p_retry: true });
      results.push({ id: event.id, status: "SENT" });
    } catch (error) {
      await client.rpc("complete_notification_outbox", { p_id: event.id, p_worker_id: worker, p_provider_message_id: null, p_error: redactProviderError(error), p_retry: true });
      results.push({ id: event.id, status: "FAILED" });
    }
  }
  return Response.json({ processed: results.length, results });
}

export async function POST(request: NextRequest) { return processNotifications(request); }
export async function GET(request: NextRequest) { return processNotifications(request); }
