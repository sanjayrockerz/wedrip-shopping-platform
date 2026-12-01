/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { apiErrorResponse, PublicApiError } from "@/lib/http";

function publicImageUrl(value: unknown) {
  const image = typeof value === "string" ? value : "";
  if (!image) return null;
  return image.startsWith("http") ? image : `${process.env.NEXT_PUBLIC_APP_URL ?? "https://wedrip-editorial.vercel.app"}${image.startsWith("/") ? image : `/${image}`}`;
}

function buildMessage(order: any, assignment: any) {
  const address = order.shipping_address ?? {};
  const items = (order.order_items ?? []).map((item: any) => {
    const snapshot = item.variant_snapshot && typeof item.variant_snapshot === "object" ? item.variant_snapshot : {};
    return { name: item.product_name, size: item.size, quantity: item.quantity, image_url: publicImageUrl(snapshot.image) };
  });
  const images = items.map((item: any) => item.image_url).filter(Boolean);
  const lines = [
    "Order Preparation Details",
    "",
    "Kindly prepare the following items for dispatch.",
    ...items.map((item: any) => `- ${item.name} - Size ${item.size} - Qty ${item.quantity}`),
    "",
    "Delivery Information:",
    `Recipient: ${address.name ?? "-"}`,
    `Address: ${[address.address, address.address_line_1, address.address_line_2].filter(Boolean).join(", ") || "-"}`,
    `City: ${address.city ?? "-"}`,
    `State: ${address.state ?? "-"}`,
    `PIN code: ${address.postal_code ?? "-"}`,
    "",
    "Product image links:",
    ...images,
    "",
    "Kindly proceed with the preparation and dispatch arrangements. Thank you.",
  ];
  return { message: lines.join("\n"), images, recipient: assignment.shipper_whatsapp };
}

async function loadVerifiedOrder(request: NextRequest, id: string) {
  const auth = await requireAdmin(request);
  if ("error" in auth) return auth;
  const client = getSupabaseAdminClient();
  if (!client) return { error: "Privileged database adapter is not configured.", status: 503 as const };
  const result = await client.from("orders").select("id,order_number,status,payment_status,verified_payment_reference,shipping_address,order_items(product_name,size,quantity,variant_snapshot),order_shipper_assignments(shipper_name,shipper_email,shipper_whatsapp,shipper_id)").eq("id", id).maybeSingle();
  if (result.error) return { error: result.error.message, status: 500 as const };
  if (!result.data) return { error: "Confirmed order not found.", status: 404 as const };
  const assignment = Array.isArray(result.data.order_shipper_assignments) ? result.data.order_shipper_assignments[0] : result.data.order_shipper_assignments;
  if (!(result.data.status === "CONFIRMED" || result.data.status === "PROCESSING") || result.data.payment_status !== "PAID" || !result.data.verified_payment_reference) return { error: "WhatsApp handoff is available only for an active verified order.", status: 409 as const };
  if (!assignment?.shipper_whatsapp) return { error: "Assign a merchant or shipper with a WhatsApp recipient first.", status: 409 as const };
  return { auth, client, order: result.data, payload: buildMessage(result.data, assignment) };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await loadVerifiedOrder(request, (await params).id);
  if (!("payload" in loaded)) return Response.json({ error: loaded.error }, { status: loaded.status });
  const ready = loaded as any;
  const dispatch = await ready.client.from("audit_logs").select("id,actor_user_id,metadata,created_at").eq("entity_type", "order").eq("entity_id", ready.order.id).eq("action", "MERCHANT_WHATSAPP_SENT").order("created_at", { ascending: false }).limit(1).maybeSingle();
  return Response.json({ available: true, recipient: ready.payload.recipient, message: ready.payload.message, image_urls: ready.payload.images, dispatch: dispatch.data ?? null }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const loaded = await loadVerifiedOrder(request, (await params).id);
  if (!("payload" in loaded)) return Response.json({ error: loaded.error }, { status: loaded.status });
  const ready = loaded as any;
  try {
    const body = await request.json().catch(() => ({}));
    if (body.confirmed !== true) throw new PublicApiError("Confirm that the WhatsApp instructions were sent manually.");
    const existing = await ready.client.from("audit_logs").select("id").eq("entity_type", "order").eq("entity_id", ready.order.id).eq("action", "MERCHANT_WHATSAPP_SENT").limit(1).maybeSingle();
    if (existing.data) return Response.json({ ok: true, already_recorded: true });
    const { data, error } = await ready.auth.client.rpc("record_audit_event", { p_action: "MERCHANT_WHATSAPP_SENT", p_entity_type: "order", p_entity_id: ready.order.id, p_metadata: { recipient: ready.payload.recipient, order_number: ready.order.order_number, image_count: ready.payload.images.length, dispatch_mode: "MANUAL_WHATSAPP" } });
    if (error) throw new PublicApiError(error.message, 409);
    return Response.json({ ok: true, audit_id: data, recipient: ready.payload.recipient });
  } catch (error) {
    return apiErrorResponse(error, "WhatsApp dispatch confirmation could not be recorded.");
  }
}
