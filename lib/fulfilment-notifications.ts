import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export function fulfilmentNotificationsEnabled() { return process.env.WEDRIP_FULFILMENT_NOTIFICATIONS_ENABLED === "true"; }
export function providerConfig(channel: "EMAIL" | "WHATSAPP") {
  const prefix = channel === "EMAIL" ? "EMAIL" : "WHATSAPP";
  return {
    url: process.env[`WEDRIP_${prefix}_PROVIDER_URL`] ?? "",
    key: process.env[`WEDRIP_${prefix}_PROVIDER_KEY`] ?? "",
    sender: channel === "EMAIL" ? process.env.WEDRIP_EMAIL_FROM ?? process.env.WEDRIP_EMAIL_SENDER ?? "" : process.env.WEDRIP_WHATSAPP_SENDER ?? "",
    replyTo: channel === "EMAIL" ? process.env.WEDRIP_EMAIL_REPLY_TO ?? "" : "",
    resendKey: channel === "EMAIL" ? process.env.RESEND_API_KEY ?? "" : "",
    transport: channel === "EMAIL" ? process.env.WEDRIP_EMAIL_TRANSPORT ?? "" : "",
    appsScriptUrl: channel === "EMAIL" ? process.env.WEDRIP_APPS_SCRIPT_URL ?? "" : "",
    appsScriptKey: channel === "EMAIL" ? process.env.WEDRIP_APPS_SCRIPT_KEY ?? "" : "",
  };
}
export function redactProviderError(error: unknown) { return String(error instanceof Error ? error.message : error).replace(/(Bearer|token|key|secret|password)\s*[=:]\s*\S+/gi, "$1=[redacted]").slice(0, 500); }
function escapeHtml(value: unknown) { return String(value ?? "").replace(/[&<>\"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] ?? character); }
function rupees(paise: unknown) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(paise ?? 0) / 100); }
function itemRows(payload: Record<string, unknown>, includePrices: boolean) { const items = Array.isArray(payload.items) ? payload.items as Record<string, unknown>[] : []; return items.map((item) => `<li>${escapeHtml(item.product_name)}${item.size ? ` — ${escapeHtml(item.size)}` : ""} — Qty ${escapeHtml(item.quantity)}${includePrices && item.line_total_paise ? ` — ${rupees(item.line_total_paise)}` : ""}</li>`).join(""); }
function emailContent(payload: Record<string, unknown>) {
  const template = String(payload.template ?? ""); const merchant = template.startsWith("SHIPPER_"); const name = escapeHtml(payload.customer_name ?? "there"); const reference = escapeHtml(payload.checkout_reference ?? payload.order_number ?? ""); const items = itemRows(payload, !merchant); const imageUrls = Array.isArray(payload.image_urls) ? payload.image_urls.filter((value): value is string => typeof value === "string" && value.length > 0) : [];
  const images = merchant ? imageUrls.map((url) => `<p><img src="${escapeHtml(url)}" alt="Purchased WeDrip product" style="max-width:320px;height:auto" /></p>`).join("") : "";
  let subject = String(payload.subject ?? "WeDrip notification"); let heading = "WeDrip"; let message = String(payload.message_text ?? "WeDrip notification");
  if (template === "CHECKOUT_CREATED") { subject = "WeDrip — Your order request has been received"; heading = "Your order request is received"; message = `Hello ${name}, we have received your checkout request. Complete payment from your secure WeDrip payment page, then upload your payment evidence for review.`; }
  if (template === "ORDER_CONFIRMED") { subject = "WeDrip — Your order is confirmed"; heading = "Your order is confirmed"; message = `Hello ${name}, your payment has been successfully verified and your WeDrip order is confirmed.`; }
  if (template === "PAYMENT_VERIFICATION_ISSUE") { subject = "WeDrip — Update on your payment verification"; heading = "Payment verification update"; message = `Hello ${name}, we were unable to verify the payment associated with this order request. Your order has not been confirmed. Please do not pay again immediately if your account was debited; contact WeDrip Support with your reference.`; }
  if (template === "SHIPPER_ORDER_PREPARE_EMAIL") { subject = "WeDrip — New confirmed order for fulfilment"; heading = "New confirmed order for fulfilment"; message = "Payment has been verified. Please prepare the order using the purchased item snapshots and delivery information below."; }
  if (template === "BUYER_ORDER_CANCELLED") { subject = "WeDrip — Your order has been cancelled"; heading = "Order cancelled"; message = `Hello ${name}, your WeDrip order ${reference} has been cancelled. We will contact you separately if a finance review is required.`; }
  if (template === "BUYER_ORDER_DELIVERED") { subject = "WeDrip — Your order has been delivered"; heading = "Order delivered"; message = `Hello ${name}, your WeDrip order ${reference} has been marked as delivered by the WeDrip team.`; }
  const paymentLink = typeof payload.payment_page_url === "string" ? `<p><a href="${escapeHtml(payload.payment_page_url)}">Complete payment</a></p>` : ""; const address = merchant && payload.address && typeof payload.address === "object" ? `<p><strong>Delivery:</strong><br />${escapeHtml(JSON.stringify(payload.address))}</p>` : ""; const text = [message, reference && `Reference: ${reference}`, payload.amount_paise && `Amount: ${rupees(payload.amount_paise)}`, items.replace(/<[^>]+>/g, "")].filter(Boolean).join("\n\n");
  return { subject, text, html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#151515"><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(message)}</p>${reference ? `<p><strong>Reference:</strong> ${reference}</p>` : ""}${payload.amount_paise && !merchant ? `<p><strong>Amount to pay:</strong> ${rupees(payload.amount_paise)}</p>` : ""}${items ? `<h3>Items</h3><ul>${items}</ul>` : ""}${paymentLink}${address}${images}<p>WeDrip Team</p></div>` };
}
export async function sendProviderMessage(channel: "EMAIL" | "WHATSAPP", recipient: string, payload: Record<string, unknown>, idempotencyKey: string) {
  const config = providerConfig(channel); if (!fulfilmentNotificationsEnabled() || !recipient) throw new Error("Provider is not configured or fulfilment notifications are disabled.");
  if (channel === "EMAIL" && config.transport === "apps_script") {
    if (!config.appsScriptUrl || !config.appsScriptKey || !config.sender) throw new Error("Google Apps Script email transport is not configured.");
    const body = emailContent(payload);
    const response = await fetch(config.appsScriptUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ webhook_secret: config.appsScriptKey, idempotency_key: idempotencyKey, event_type: payload.template, recipient, customer_email: payload.customer_email ?? recipient, sender: config.sender, reply_to: config.replyTo, subject: body.subject, html: body.html, text: body.text }) });
    if (!response.ok) throw new Error(`Google Apps Script returned HTTP ${response.status}`);
    const result = await response.json().catch(() => ({}));
    if (result.status !== "ACCEPTED" && result.status !== "DUPLICATE") throw new Error("Google Apps Script did not accept the email.");
    return String(result.message_id ?? `apps-script:${idempotencyKey}`);
  }
  if (channel === "EMAIL" && config.resendKey) {
    if (!config.sender) throw new Error("WEDRIP_EMAIL_FROM is not configured."); const body = emailContent(payload); const requestBody = { from: config.sender, to: [recipient], subject: body.subject, html: body.html, text: body.text, ...(config.replyTo ? { reply_to: config.replyTo } : {}), headers: { "X-Entity-Ref-ID": idempotencyKey } };
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.resendKey}`, "idempotency-key": idempotencyKey }, body: JSON.stringify(requestBody) }); if (!response.ok) throw new Error(`Resend returned HTTP ${response.status}`); const result = await response.json(); return String(result.id ?? idempotencyKey);
  }
  if (!config.url || !config.key) throw new Error("Provider is not configured or fulfilment notifications are disabled."); const response = await fetch(config.url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.key}`, "idempotency-key": idempotencyKey }, body: JSON.stringify({ sender: config.sender, recipient, template: payload.template, variables: payload }) }); if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`); const body = await response.json().catch(() => ({})); return String(body.id ?? body.message_id ?? idempotencyKey);
}
export async function loadSafeNotificationOrder(client: SupabaseClient, orderId: string) { const { data, error } = await client.from("orders").select("id,order_number,status,payment_status,total_paise,shipping_address,checkouts(checkout_reference),order_items(product_name,size,quantity,unit_price_paise,variant_snapshot),order_shipper_assignments(shipper_name,shipper_email,shipper_whatsapp)").eq("id", orderId).maybeSingle(); if (error || !data) throw error ?? new Error("Order not found"); return data; }
