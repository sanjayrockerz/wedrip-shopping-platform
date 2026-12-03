import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export function fulfilmentNotificationsEnabled() {
  return ["1", "true", "yes", "on"].includes((process.env.WEDRIP_FULFILMENT_NOTIFICATIONS_ENABLED ?? "").trim().toLowerCase());
}
export async function triggerNotificationWorker(requestUrl: string) {
  const secret = process.env.WEDRIP_NOTIFICATION_WORKER_SECRET;
  if (!secret || !fulfilmentNotificationsEnabled()) return;
  await fetch(new URL("/api/internal/notifications/process", requestUrl), {
    method: "POST",
    headers: { "x-wedrip-worker-secret": secret },
    signal: AbortSignal.timeout(10000),
  }).catch(() => undefined);
}
export function providerConfig(channel: "EMAIL" | "WHATSAPP") {
  const prefix = channel === "EMAIL" ? "EMAIL" : "WHATSAPP";
  return {
    url: process.env[`WEDRIP_${prefix}_PROVIDER_URL`] ?? "",
    key: process.env[`WEDRIP_${prefix}_PROVIDER_KEY`] ?? "",
    sender: channel === "EMAIL" ? process.env.WEDRIP_EMAIL_FROM ?? process.env.WEDRIP_EMAIL_SENDER ?? "" : process.env.WEDRIP_WHATSAPP_SENDER ?? "",
    replyTo: channel === "EMAIL" ? process.env.WEDRIP_EMAIL_REPLY_TO ?? "" : "",
    resendKey: channel === "EMAIL" ? process.env.RESEND_API_KEY ?? "" : "",
    brevoKey: channel === "EMAIL" ? process.env.BREVO_API_KEY ?? "" : "",
    transport: channel === "EMAIL" ? process.env.WEDRIP_EMAIL_TRANSPORT ?? "" : "",
    appsScriptUrl: channel === "EMAIL" ? process.env.WEDRIP_APPS_SCRIPT_URL ?? "" : "",
    appsScriptKey: channel === "EMAIL" ? process.env.WEDRIP_APPS_SCRIPT_KEY ?? "" : "",
  };
}
export function redactProviderError(error: unknown) { return String(error instanceof Error ? error.message : error).replace(/(Bearer|token|key|secret|password)\s*[=:]\s*\S+/gi, "$1=[redacted]").slice(0, 500); }
function parseEmailAddress(raw: string) {
  const trimmed = raw.trim();
  const match = trimmed.match(/^(.+?)\s*<([^<>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^"|"$/g, "");
    return { email: match[2].trim(), ...(name ? { name } : {}) };
  }
  return { email: trimmed };
}
function escapeHtml(value: unknown) { return String(value ?? "").replace(/[&<>\"']/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[character] ?? character); }
function rupees(paise: unknown) { return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(paise ?? 0) / 100); }
export function publicImageUrl(value: unknown) {
  const image = typeof value === "string" ? value.trim() : "";
  if (!image) return null;
  if (/^https:\/\//i.test(image)) return image;
  if (/^http:\/\//i.test(image)) return null;
  const origin = process.env.NEXT_PUBLIC_APP_URL ?? "https://wedrip-editorial.vercel.app";
  return `${origin.replace(/\/$/, "")}/${image.replace(/^\//, "")}`;
}
function normalizedAddress(value: unknown) {
  let source: Record<string, unknown> = {};
  if (typeof value === "string") { try { const parsed = JSON.parse(value); if (parsed && typeof parsed === "object") source = parsed as Record<string, unknown>; } catch { source = {}; } }
  else if (value && typeof value === "object") source = value as Record<string, unknown>;
  const text = (...keys: string[]) => keys.map((key) => source[key]).find((item) => typeof item === "string" && item.trim()) as string | undefined;
  return { name: text("name", "full_name", "recipient_name"), phone: text("phone", "contact_number", "mobile"), line1: text("address_line_1", "address", "line1"), line2: text("address_line_2", "line2"), landmark: text("landmark"), city: text("city"), state: text("state"), postalCode: text("postal_code", "pin", "pincode", "zip"), country: text("country") ?? "India" };
}
function merchantAddressLines(value: unknown) {
  const address = normalizedAddress(value);
  const required = [["Recipient", address.name], ["Address line 1", address.line1], ["City", address.city], ["State", address.state], ["PIN code", address.postalCode]] as const;
  const missing = required.filter(([, item]) => !item).map(([label]) => label);
  const line = (label: string, item: unknown) => `<tr><td style="padding:4px 12px 4px 0;color:#6b7280;font-size:12px;vertical-align:top">${label}</td><td style="padding:4px 0;font-size:14px">${escapeHtml(item || "Missing — admin review required")}</td></tr>`;
  const html = `${line("Recipient", address.name)}${line("Phone", address.phone)}${line("Address", address.line1)}${address.line2 ? line("Address line 2", address.line2) : ""}${address.landmark ? line("Landmark", address.landmark) : ""}${line("City", address.city)}${line("State", address.state)}${line("PIN code", address.postalCode)}${line("Country", address.country)}`;
  const text = [address.name && `Recipient: ${address.name}`, address.phone && `Phone: ${address.phone}`, address.line1 && `Address: ${address.line1}`, address.line2, address.landmark && `Landmark: ${address.landmark}`, [address.city, address.state, address.postalCode].filter(Boolean).join(", "), address.country, missing.length ? `Missing required information: ${missing.join(", ")} — admin review required.` : ""].filter(Boolean).join("\n");
  return { address, missing, html, text };
}
function merchantEmailContent(payload: Record<string, unknown>) {
  const reference = escapeHtml(payload.order_number ?? payload.checkout_reference ?? "Pending reference");
  const address = merchantAddressLines(payload.address);
  const items = Array.isArray(payload.items) ? payload.items as Record<string, unknown>[] : [];
  const rows = items.map((item) => { const image = publicImageUrl(item.image_url); const name = escapeHtml(item.product_name ?? "Unnamed product"); const size = escapeHtml(item.size ?? "Not specified"); const quantity = escapeHtml(item.quantity ?? "—"); const alt = escapeHtml(`${String(item.product_name ?? "WeDrip product")} product image`); return `<tr><td style="padding:14px 0;border-top:1px solid #e5e7eb;width:116px">${image ? `<a href="${escapeHtml(image)}"><img src="${escapeHtml(image)}" alt="${alt}" width="104" height="124" style="display:block;width:104px;height:124px;object-fit:cover;border-radius:10px;border:1px solid #e5e7eb" /></a>` : `<div style="width:104px;height:124px;border:1px solid #e5e7eb;border-radius:10px;text-align:center;padding-top:48px;color:#6b7280;font-size:12px">Image unavailable</div>`}</td><td style="padding:14px 0 14px 16px;border-top:1px solid #e5e7eb;vertical-align:middle"><strong style="font-size:16px">${name}</strong><br /><span style="color:#6b7280;font-size:14px">Size: ${size}<br />Quantity: ${quantity}</span>${image ? `<br /><a href="${escapeHtml(image)}" style="color:#1646d8;font-size:12px">View product image</a>` : ""}</td></tr>`; }).join("");
  const status = address.missing.length ? `<p style="margin:0 0 16px;padding:10px 12px;background:#fff4e5;color:#9a4d00;border-radius:8px;font-size:13px"><strong>Admin review required:</strong> ${escapeHtml(address.missing.join(", "))} missing from the delivery snapshot.</p>` : "";
  const message = "Payment has been verified. Please prepare the purchased items for fulfilment.";
  return { subject: "WeDrip — New confirmed order for preparation", text: `New order to prepare\n\nPayment verified\nOrder reference: ${String(payload.order_number ?? payload.checkout_reference ?? "Pending reference")}\n\nPurchased items:\n${items.map((item) => `- ${String(item.product_name ?? "Unnamed product")} — Size ${String(item.size ?? "Not specified")} — Quantity ${String(item.quantity ?? "—")}`).join("\n")}\n\nDelivery information:\n${address.text}\n\n${message}`, html: `<div style="margin:0;background:#f7f5f0;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#151515"><div style="max-width:680px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden"><div style="padding:22px 24px;border-bottom:1px solid #e5e7eb"><div style="font-size:20px;font-weight:800;letter-spacing:-.06em">WE<span style="color:#1646d8">O</span>DRIP</div><div style="margin-top:5px;color:#6b7280;font-size:11px;letter-spacing:.12em;text-transform:uppercase">Merchant fulfilment</div></div><div style="padding:24px"><div style="display:inline-block;padding:6px 10px;background:#dcfce7;color:#16803c;border-radius:999px;font-size:12px;font-weight:700">Payment verified</div><h1 style="margin:18px 0 8px;font-size:24px;line-height:1.2">New order to prepare</h1><p style="margin:0 0 22px;color:#374151;line-height:1.55">${escapeHtml(message)}</p><div style="padding:14px 16px;background:#f7f5f0;border-radius:10px"><div style="color:#6b7280;font-size:11px;letter-spacing:.1em;text-transform:uppercase">Order reference</div><div style="margin-top:6px;font-size:16px;font-weight:700">${reference}</div></div><h2 style="margin:24px 0 8px;font-size:17px">Purchased items</h2><table role="presentation" cellpadding="0" cellspacing="0" width="100%">${rows || `<tr><td style="padding:12px 0;color:#9a4d00">No purchased items were found — admin review required.</td></tr>`}</table><div style="margin-top:22px;padding-top:20px;border-top:1px solid #e5e7eb"><h2 style="margin:0 0 10px;font-size:17px">Delivery information</h2>${status}<table role="presentation" cellpadding="0" cellspacing="0">${address.html}</table></div><p style="margin:24px 0 0;padding-top:18px;border-top:1px solid #e5e7eb;color:#374151;line-height:1.55">Please prepare the listed items and coordinate delivery using the recipient contact number above. Do not include pricing or payment details in fulfilment communications.</p></div><div style="padding:16px 24px;background:#f7f5f0;color:#6b7280;font-size:12px">WeDrip Studio · Chennai, India</div></div></div>` };
}
function itemRows(payload: Record<string, unknown>, includePrices: boolean) { const items = Array.isArray(payload.items) ? payload.items as Record<string, unknown>[] : []; return items.map((item) => `<li>${escapeHtml(item.product_name)}${item.size ? ` — ${escapeHtml(item.size)}` : ""} — Qty ${escapeHtml(item.quantity)}${includePrices && item.line_total_paise ? ` — ${rupees(item.line_total_paise)}` : ""}</li>`).join(""); }
function legacyEmailContent(payload: Record<string, unknown>) {
  const template = String(payload.template ?? ""); const merchant = template.startsWith("SHIPPER_"); const name = escapeHtml(payload.customer_name ?? "there"); const reference = escapeHtml(payload.checkout_reference ?? payload.order_number ?? ""); const items = itemRows(payload, !merchant); const imageUrls = Array.isArray(payload.image_urls) ? payload.image_urls.filter((value): value is string => typeof value === "string" && value.length > 0) : [];
  const images = merchant ? imageUrls.map((url) => `<p><img src="${escapeHtml(url)}" alt="Purchased WeDrip product" style="max-width:320px;height:auto" /></p>`).join("") : "";
  let subject = String(payload.subject ?? "WeDrip notification"); let heading = "WeDrip"; let message = String(payload.message_text ?? "WeDrip notification");
  if (template === "CHECKOUT_CREATED") { subject = "WeDrip — Your order request has been received"; heading = "Your order request is received"; message = `Hello ${name}, we have received your checkout request. Complete payment from your secure WeDrip payment page, then upload your payment evidence for review.`; }
  if (template === "ORDER_CONFIRMED") { subject = "WeDrip — Your order is confirmed"; heading = "Your order is confirmed"; message = `Hello ${name}, your payment has been successfully verified and your WeDrip order is confirmed.`; }
  if (template === "PAYMENT_VERIFICATION_ISSUE") { subject = "WeDrip — Update on your payment verification"; heading = "Payment verification update"; message = `Hello ${name}, we were unable to verify the payment associated with this order request. Your order has not been confirmed. Please do not pay again immediately if your account was debited; contact WeDrip Support with your reference.`; }
  if (template === "SHIPPER_ORDER_PREPARE_EMAIL") { subject = "WeDrip — New confirmed order for fulfilment"; heading = "New confirmed order for fulfilment"; message = "Payment has been verified. Please prepare the order using the purchased item snapshots and delivery information below."; }
  if (template === "BUYER_ORDER_CANCELLED") { subject = "WeDrip — Your order has been cancelled"; heading = "Order cancelled"; message = `Hello ${name}, your WeDrip order ${reference} has been cancelled. We will contact you separately if a finance review is required.`; }
  if (template === "BUYER_ORDER_DELIVERED") { subject = "WeDrip — Your order has been delivered"; heading = "Order delivered"; message = `Hello ${name}, your WeDrip order ${reference} has been marked as delivered by the WeDrip team.`; }
  const paymentLink = typeof payload.payment_page_url === "string" ? `<p><a href="${escapeHtml(payload.payment_page_url)}">Complete payment</a></p>` : ""; const address = merchant ? `<p><strong>Delivery:</strong></p><table role="presentation">${merchantAddressLines(payload.address).html}</table>` : ""; const text = [message, reference && `Reference: ${reference}`, payload.amount_paise && `Amount: ${rupees(payload.amount_paise)}`, items.replace(/<[^>]+>/g, "")].filter(Boolean).join("\n\n");
  return { subject, text, html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#151515"><h2>${escapeHtml(heading)}</h2><p>${escapeHtml(message)}</p>${reference ? `<p><strong>Reference:</strong> ${reference}</p>` : ""}${payload.amount_paise && !merchant ? `<p><strong>Amount to pay:</strong> ${rupees(payload.amount_paise)}</p>` : ""}${items ? `<h3>Items</h3><ul>${items}</ul>` : ""}${paymentLink}${address}${images}<p>WeDrip Team</p></div>` };
}
function emailContent(payload: Record<string, unknown>) {
  const template = String(payload.template ?? "");
  if (template === "SHIPPER_ORDER_PREPARE_EMAIL") return merchantEmailContent(payload);
  if (template === "PAYMENT_SUBMITTED") {
    const name = escapeHtml(payload.customer_name ?? "there");
    const reference = escapeHtml(payload.checkout_reference ?? "");
    const items = itemRows(payload, false);
    const expected = rupees(payload.amount_paise);
    const reported = payload.reported_amount_paise == null ? "Not independently captured" : rupees(payload.reported_amount_paise);
    const submitted = new Date(String(payload.submitted_at ?? "")).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
    const message = `Hello ${name}, thank you for submitting your payment details. We're now verifying the transaction. You'll receive another email once your order is confirmed.`;
    return { subject: "WeDrip — Your payment details have been received", text: `${message}\n\nReference: ${reference}\nExpected payable amount: ${expected}\nCustomer-reported paid amount: ${reported}\nPayment method: UPI\nStatus: Payment Verification Pending`, html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#151515;background:#fbfaf7;padding:24px"><h2 style="font-family:Georgia,serif;color:#183b56">WeDrip</h2><h1>Payment details submitted</h1><p>${escapeHtml(message)}</p><p><strong>Checkout reference:</strong> ${reference}<br /><strong>Submitted:</strong> ${escapeHtml(submitted)} IST<br /><strong>Expected payable amount:</strong> ${expected}<br /><strong>Customer-reported paid amount:</strong> ${reported}<br /><strong>Payment method:</strong> UPI<br /><strong>Status:</strong> Payment Verification Pending</p>${items ? `<h3>Items</h3><ul>${items}</ul>` : ""}<p>This acknowledges the payment information submitted. It does not certify that funds have reached the merchant bank account.</p><p>WeDrip Support</p></div>` };
  }
  if (template === "ORDER_CONFIRMED") {
    const name = escapeHtml(payload.customer_name ?? "there");
    const reference = escapeHtml(payload.order_number ?? payload.checkout_reference ?? "");
    const items = itemRows(payload, true);
    const message = `Hello ${name}, your payment has been verified, and your order is confirmed. We're preparing your items.`;
    const totals = `Subtotal: ${rupees(payload.subtotal_paise)}\nDiscount: -${rupees(payload.discount_paise)}\nShipping: ${rupees(payload.shipping_paise)}\nTax: ${rupees(payload.tax_paise)}\nFinal verified amount paid: ${rupees(payload.total_paise ?? payload.amount_paise)}`;
    const invoiceLine = typeof payload.invoice_url === "string" ? `\nDownload receipt: ${payload.invoice_url}` : "";
    return { subject: "WeDrip — Your order is confirmed and being prepared", text: `${message}\n\nOrder: ${reference}\n${totals}`, html: `<div style="font-family:Arial,sans-serif;line-height:1.55;color:#151515;background:#fbfaf7;padding:24px"><h2 style="font-family:Georgia,serif;color:#183b56">WeDrip</h2><h1>Your order is confirmed and being prepared</h1><p>${escapeHtml(message)}</p><p><strong>Order reference:</strong> ${reference}<br /><strong>Payment:</strong> Verified · UPI<br /><strong>Fulfilment status:</strong> CONFIRMED</p>${items ? `<h3>Items</h3><ul>${items}</ul>` : ""}<p><strong>Subtotal:</strong> ${rupees(payload.subtotal_paise)}<br /><strong>Discount:</strong> -${rupees(payload.discount_paise)}<br /><strong>Shipping:</strong> ${rupees(payload.shipping_paise)}<br /><strong>Tax:</strong> ${rupees(payload.tax_paise)}<br /><strong>Final verified amount paid:</strong> ${rupees(payload.total_paise ?? payload.amount_paise)}</p><p>WeDrip Support</p></div>` };
  }
  const body = legacyEmailContent(payload);
  if (template === "ORDER_CONFIRMED") body.subject = "WeDrip — Your order is confirmed and being prepared";
  if (template === "SHIPPER_ORDER_PREPARE_EMAIL") body.subject = "WeDrip — New order for preparation";
  return body;
}
function exactSubject(payload: Record<string, unknown>, fallback: string) { if (payload.template === "SHIPPER_ORDER_PREPARE_EMAIL") return "WeDrip — New confirmed order for preparation"; if (payload.template === "ORDER_CONFIRMED") return "WeDrip — Your order is confirmed!"; return fallback; }
export async function sendProviderMessage(channel: "EMAIL" | "WHATSAPP", recipient: string, payload: Record<string, unknown>, idempotencyKey: string) {
  const config = providerConfig(channel); if (!fulfilmentNotificationsEnabled() || !recipient) throw new Error("Provider is not configured or fulfilment notifications are disabled.");
  if (channel === "EMAIL" && config.transport === "apps_script") {
    if (!config.appsScriptUrl || !config.appsScriptKey || !config.sender) throw new Error("Google Apps Script email transport is not configured.");
    const body = emailContent(payload); body.subject = exactSubject(payload, body.subject);
    const response = await fetch(config.appsScriptUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ webhook_secret: config.appsScriptKey, idempotency_key: idempotencyKey, event_type: payload.template, recipient, customer_email: payload.customer_email ?? recipient, sender: config.sender, reply_to: config.replyTo, subject: body.subject, html: body.html, text: body.text }) });
    if (!response.ok) throw new Error(`Google Apps Script returned HTTP ${response.status}`);
    const result = await response.json().catch(() => ({}));
    if (result.status !== "ACCEPTED" && result.status !== "DUPLICATE") throw new Error("Google Apps Script did not accept the email.");
    return String(result.message_id ?? `apps-script:${idempotencyKey}`);
  }
  if (channel === "EMAIL" && (config.transport === "brevo" || (!config.transport && config.brevoKey))) {
    if (!config.brevoKey) throw new Error("BREVO_API_KEY is not configured.");
    if (!config.sender) throw new Error("WEDRIP_EMAIL_FROM is not configured.");
    const body = emailContent(payload); body.subject = exactSubject(payload, body.subject);
    const requestBody = {
      sender: parseEmailAddress(config.sender),
      to: [{ email: recipient }],
      ...(config.replyTo ? { replyTo: parseEmailAddress(config.replyTo) } : {}),
      subject: body.subject,
      htmlContent: body.html,
      textContent: body.text,
      headers: { "X-Entity-Ref-ID": idempotencyKey },
    };
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { accept: "application/json", "content-type": "application/json", "api-key": config.brevoKey },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) throw new Error(`Brevo returned HTTP ${response.status}`);
    const result = await response.json().catch(() => ({}));
    return String(result.messageId ?? idempotencyKey);
  }
  if (channel === "EMAIL" && (config.transport === "resend" || (!config.transport && config.resendKey))) {
    if (!config.sender) throw new Error("WEDRIP_EMAIL_FROM is not configured."); const body = emailContent(payload); body.subject = exactSubject(payload, body.subject); const requestBody = { from: config.sender, to: [recipient], subject: body.subject, html: body.html, text: body.text, ...(config.replyTo ? { reply_to: config.replyTo } : {}), headers: { "X-Entity-Ref-ID": idempotencyKey } };
    const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.resendKey}`, "idempotency-key": idempotencyKey }, body: JSON.stringify(requestBody) }); if (!response.ok) throw new Error(`Resend returned HTTP ${response.status}`); const result = await response.json(); return String(result.id ?? idempotencyKey);
  }
  if (!config.url || !config.key) throw new Error("Provider is not configured or fulfilment notifications are disabled."); const response = await fetch(config.url, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.key}`, "idempotency-key": idempotencyKey }, body: JSON.stringify({ sender: config.sender, recipient, template: payload.template, variables: payload }) }); if (!response.ok) throw new Error(`Provider returned HTTP ${response.status}`); const body = await response.json().catch(() => ({})); return String(body.id ?? body.message_id ?? idempotencyKey);
}
export async function loadSafeNotificationOrder(client: SupabaseClient, orderId: string) { const { data, error } = await client.from("orders").select("id,order_number,status,payment_status,subtotal_paise,discount_paise,shipping_paise,tax_paise,total_paise,shipping_address,checkouts(checkout_reference),order_items(product_name,size,quantity,unit_price_paise,variant_snapshot),order_shipper_assignments(shipper_name,shipper_email,shipper_whatsapp)").eq("id", orderId).maybeSingle(); if (error || !data) throw error ?? new Error("Order not found"); return data; }
