import { NextRequest } from "next/server";
import { getAuthedSupabase } from "@/lib/supabase/request";
import { apiErrorResponse, PublicApiError } from "@/lib/http";
import { triggerNotificationWorker } from "@/lib/fulfilment-notifications";
export async function POST(request: NextRequest) {
  const auth = await getAuthedSupabase(request); if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  try { const email = auth.user.email?.trim().toLowerCase() ?? ""; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new PublicApiError("A valid account email is required before checkout.", 422); const body = await request.json(); if (typeof body.address_id !== "string" || typeof body.idempotency_key !== "string") throw new PublicApiError("Address and checkout idempotency key are required.");
    const { data, error } = await auth.client.rpc("create_checkout_from_cart", { p_address_id: body.address_id, p_discount_code: typeof body.discount_code === "string" ? body.discount_code : null, p_idempotency_key: body.idempotency_key });
    if (error) {
      const message = /payload does not match/i.test(error.message)
        ? "This retry key is already bound to different checkout details. Start a new checkout attempt."
        : /idempotency|already exists|unique/i.test(error.message)
          ? "This checkout request is already being processed. Retry the same action to open its existing status."
          : /empty|address|promo|unavailable|price|invalid|expired|limit/i.test(error.message)
            ? error.message
            : "Checkout could not be created. Retry the same action.";
      throw new PublicApiError(message, /invalid|empty|address|promo|unavailable|price|expired|limit/i.test(error.message) ? 400 : 409);
    }
    await triggerNotificationWorker(request.url);
    return Response.json(data, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiErrorResponse(error, "Checkout could not be created."); }
}
export async function GET(request: NextRequest) { const auth = await getAuthedSupabase(request); if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status }); const { data, error } = await auth.client.from("checkouts").select("id,checkout_reference,final_amount_paise,status,expires_at,created_at,payment_submissions(id,status,submitted_at)").eq("customer_id", auth.user.id).order("created_at", { ascending: false }).limit(20); if (error) return apiErrorResponse(error, "Checkouts could not be loaded."); return Response.json({ checkouts: data ?? [] }, { headers: { "Cache-Control": "no-store" } }); }
