import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { apiErrorResponse } from "@/lib/http";

const roles = ["SUPER_ADMIN", "ADMIN", "CONTENT_MANAGER"];

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, roles);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  const status = request.nextUrl.searchParams.get("status");
  const productId = request.nextUrl.searchParams.get("product_id");
  let query = auth.client.from("product_reviews").select("id,product_id,user_id,rating,comment,moderation_status,verified_order_id,created_at,updated_at,products(name,slug)").order("created_at", { ascending: false }).limit(100);
  if (status && ["PENDING", "APPROVED", "HIDDEN", "REPORTED"].includes(status)) query = query.eq("moderation_status", status);
  if (productId) query = query.eq("product_id", productId);
  const { data, error } = await query;
  if (error) return apiErrorResponse(error, "Reviews could not be loaded.");
  return Response.json({ reviews: data ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdmin(request, roles);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null) as { id?: unknown; moderation_status?: unknown } | null;
  if (typeof body?.id !== "string" || !["PENDING", "APPROVED", "HIDDEN", "REPORTED"].includes(String(body.moderation_status))) return Response.json({ error: "Review id and valid moderation status are required." }, { status: 422 });
  const moderationStatus = String(body.moderation_status);
  const { data, error } = await auth.client.from("product_reviews").update({ moderation_status: moderationStatus, updated_at: new Date().toISOString() }).eq("id", body.id).select("id,product_id,rating,comment,moderation_status,verified_order_id,created_at,updated_at").single();
  if (error) return apiErrorResponse(error, "Review moderation could not be saved.");
  await recordAudit(auth.client, auth.user.id, "PRODUCT_REVIEW_MODERATED", "product_review", body.id, { moderation_status: moderationStatus });
  return Response.json({ review: data });
}

export async function DELETE(request: NextRequest) {
  const auth = await requireAdmin(request, ["SUPER_ADMIN", "ADMIN"]);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null) as { id?: unknown } | null;
  if (typeof body?.id !== "string") return Response.json({ error: "Review id is required." }, { status: 422 });
  const { error } = await auth.client.from("product_reviews").delete().eq("id", body.id);
  if (error) return apiErrorResponse(error, "Review could not be removed.");
  await recordAudit(auth.client, auth.user.id, "PRODUCT_REVIEW_REMOVED", "product_review", body.id, { reason: "moderation" });
  return Response.json({ removed: true });
}
