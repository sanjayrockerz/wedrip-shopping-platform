import { NextRequest } from "next/server";
import { requireAdmin } from "@/lib/admin";
import { recordAudit } from "@/lib/audit";
import { apiErrorResponse, PublicApiError } from "@/lib/http";

const MAX_QR_BYTES = 5 * 1024 * 1024;
const allowedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function GET(request: NextRequest) {
  const auth = await requireAdmin(request, ["SUPER_ADMIN", "ADMIN"]);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  const [business, payment, shipper] = await Promise.all([
    auth.client.from("business_settings").select("*").eq("id", 1).maybeSingle(),
    auth.client.from("merchant_payment_configs").select("id,merchant_display_name,approved_vpa,receiving_account_ref,qr_public_url,qr_sha256,status,verification_note,verified_at,verified_by,updated_at,updated_by").order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    auth.client.from("shippers").select("*").eq("is_default", true).maybeSingle(),
  ]);
  if (business.error || payment.error || shipper.error) return apiErrorResponse(business.error ?? payment.error ?? shipper.error, "Settings could not be loaded.");
  return Response.json({ business: business.data, payment: payment.data, shipper: shipper.data }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: NextRequest) {
  const auth = await requireAdmin(request, ["SUPER_ADMIN", "ADMIN"]);
  if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  try {
    const form = await request.formData();
    const displayName = String(form.get("display_name") ?? "WeDrip").trim();
    const supportEmail = String(form.get("support_email") ?? "").trim() || null;
    const supportPhone = String(form.get("support_phone") ?? "").trim() || null;
    const merchantName = String(form.get("merchant_display_name") ?? "").trim();
    const vpa = String(form.get("approved_vpa") ?? "").trim().toLowerCase() || null;
    const accountRef = String(form.get("receiving_account_ref") ?? "").trim() || null;
    const note = String(form.get("verification_note") ?? "").trim() || null;
    const approve = String(form.get("approve") ?? "false") === "true";
    if (displayName.length < 2 || displayName.length > 120 || !merchantName || merchantName.length > 120) throw new PublicApiError("Business and merchant names are required.", 422);
    if (supportEmail && !/^\S+@\S+\.\S+$/.test(supportEmail)) throw new PublicApiError("Enter a valid support email.", 422);
    const file = form.get("qr_file");
    const existing = await auth.client.from("merchant_payment_configs").select("*").order("updated_at", { ascending: false }).limit(1).maybeSingle();
    if (existing.error) throw existing.error;
    let qrUrl = existing.data?.qr_public_url ?? null;
    let qrKey = existing.data?.qr_storage_key ?? null;
    let qrHash = existing.data?.qr_sha256 ?? null;
    if (file instanceof File && file.size > 0) {
      if (!allowedTypes.has(file.type) || file.size > MAX_QR_BYTES) throw new PublicApiError("QR image must be JPEG, PNG or WebP up to 5 MB.", 422);
      const bytes = new Uint8Array(await file.arrayBuffer());
      const signature = file.type === "image/png" ? [137,80,78,71,13,10,26,10] : file.type === "image/jpeg" ? [255,216,255] : [82,73,70,70];
      if (!signature.every((value, index) => bytes[index] === value) || (file.type === "image/webp" && String.fromCharCode(...bytes.slice(8, 12)) !== "WEBP")) throw new PublicApiError("The uploaded file is not a valid image.", 422);
      qrKey = "approved/" + crypto.randomUUID() + "." + (file.type === "image/png" ? "png" : file.type === "image/webp" ? "webp" : "jpg");
      const upload = await auth.client.storage.from("merchant-qr").upload(qrKey, bytes, { contentType: file.type, cacheControl: "3600", upsert: false });
      if (upload.error) throw upload.error;
      qrUrl = auth.client.storage.from("merchant-qr").getPublicUrl(qrKey).data.publicUrl;
      qrHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))).map((value) => value.toString(16).padStart(2, "0")).join("");
    }
    const status = approve && qrKey && vpa ? "APPROVED" : qrKey ? "PENDING_VERIFICATION" : existing.data?.status ?? "DRAFT";
    const payload = { merchant_display_name: merchantName, approved_vpa: vpa, receiving_account_ref: accountRef, qr_storage_key: qrKey, qr_public_url: qrUrl, qr_sha256: qrHash, status, verification_note: note, verified_at: status === "APPROVED" ? new Date().toISOString() : null, verified_by: status === "APPROVED" ? auth.user.id : null, updated_at: new Date().toISOString(), updated_by: auth.user.id };
    const result = existing.data ? await auth.client.from("merchant_payment_configs").update(payload).eq("id", existing.data.id).select("*").single() : await auth.client.from("merchant_payment_configs").insert(payload).select("*").single();
    if (result.error) throw result.error;
    const business = await auth.client.from("business_settings").upsert({ id: 1, display_name: displayName, support_email: supportEmail, support_phone: supportPhone, updated_at: new Date().toISOString(), updated_by: auth.user.id });
    if (business.error) throw business.error;
    await recordAudit(auth.client, auth.user.id, "MERCHANT_SETTINGS_UPDATED", "merchant_payment_config", result.data.id, { status, qr_sha256: qrHash, approved_vpa: vpa });
    return Response.json({ payment: result.data });
  } catch (error) { return apiErrorResponse(error, "Settings could not be saved."); }
}
