import { NextRequest } from "next/server";
import { requirePaymentAdmin } from "@/app/api/admin/payments/route";
import { apiErrorResponse, PublicApiError } from "@/lib/http";
import { triggerNotificationWorker } from "@/lib/fulfilment-notifications";

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requirePaymentAdmin(request); if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  try { const body = await request.json(); if (!["HOLD", "REJECTED"].includes(body.decision) || typeof body.reason !== "string" || body.reason.trim().length < 3) throw new PublicApiError("A valid decision and reason are required."); const { id } = await params; const { error } = await auth.client.rpc("review_payment_submission", { p_submission_id: id, p_decision: body.decision, p_reason: body.reason.trim() }); if (error) throw new PublicApiError(error.message, 409); if (body.decision === "REJECTED") await triggerNotificationWorker(request.url); return Response.json({ ok: true }); } catch (error) { return apiErrorResponse(error, "Payment review could not be completed."); }
}
