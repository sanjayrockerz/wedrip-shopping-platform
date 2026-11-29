import "server-only";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";

export type ApprovedPaymentConfig = { enabled: boolean; merchantName: string; vpa: string; qrUrl: string | null; status: string; expiryHours: number };

export async function getPaymentConfig(): Promise<ApprovedPaymentConfig> {
  const expiryHours = Math.max(1, Math.min(168, Number(process.env.WEDRIP_CHECKOUT_EXPIRY_HOURS ?? 48) || 48));
  const client = getSupabaseAdminClient();
  if (!client) return { enabled: false, merchantName: "", vpa: "", qrUrl: null, status: "UNAVAILABLE", expiryHours };
  const { data } = await client.from("merchant_payment_configs").select("merchant_display_name,approved_vpa,qr_public_url,status").eq("status", "APPROVED").order("updated_at", { ascending: false }).limit(1).maybeSingle();
  const merchantName = data?.merchant_display_name?.trim() ?? "";
  const vpa = data?.approved_vpa?.trim() ?? "";
  const enabled = process.env.WEDRIP_PAYMENT_ENABLED === "true" && Boolean(merchantName && vpa && data?.qr_public_url);
  return { enabled, merchantName, vpa, qrUrl: data?.qr_public_url ?? null, status: data ? "APPROVED" : "NOT_CONFIGURED", expiryHours };
}

export function buildUpiUri(config: ApprovedPaymentConfig, amountPaise: number, reference: string) {
  if (!config.enabled) return null;
  const params = new URLSearchParams({ pa: config.vpa, pn: config.merchantName, am: (amountPaise / 100).toFixed(2), cu: "INR", tn: "WeDrip " + reference });
  return "upi://pay?" + params.toString();
}
