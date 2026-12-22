import { NextRequest } from "next/server";
import { getAuthedSupabase } from "@/lib/supabase/request";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { jsonError } from "@/lib/commerce";
type DiscountCartItem = { quantity: number; product_variants: { price_paise: number | null; active: boolean; stock_quantity: number | null }; products: { name: string; price_paise: number; is_active: boolean } };

export async function POST(request: NextRequest) {
  const auth = await getAuthedSupabase(request); if ("error" in auth) return Response.json({ error: auth.error }, { status: auth.status });
  try {
    const { code } = await request.json(); if (typeof code !== "string" || !code.trim()) throw new Error("Enter a promo code.");
    const { data: cart } = await auth.client.from("carts").select("id").eq("user_id", auth.user.id).maybeSingle(); if (!cart) throw new Error("Your bag is empty.");
    const { data: items, error } = await auth.client.from("cart_items").select("quantity,products!inner(name,price_paise,is_active),product_variants!inner(price_paise,active,stock_quantity)").eq("cart_id", cart.id); if (error) throw error;
    const cartItems = (items as unknown as DiscountCartItem[]) ?? [];
    if (!cartItems.length) throw new Error("Your bag is empty.");
    for (const item of cartItems) {
      if (!item.products.is_active || !item.product_variants.active) throw new Error(`Item "${item.products.name}" is no longer available.`);
      if (item.product_variants.stock_quantity === null || item.quantity > item.product_variants.stock_quantity) throw new Error(`Item "${item.products.name}" is out of stock.`);
    }
    const subtotal = cartItems.reduce((sum, item) => sum + (item.product_variants.price_paise ?? item.products.price_paise) * item.quantity, 0);
    const { data: promo } = await auth.client.from("promos").select("id,code,discount_type,discount_value,minimum_order_paise,maximum_discount_paise,starts_at,ends_at,usage_limit,per_customer_limit,active").ilike("code", code.trim()).maybeSingle();
    if (!promo || !promo.active || (promo.starts_at && new Date(promo.starts_at) > new Date()) || (promo.ends_at && new Date(promo.ends_at) < new Date())) throw new Error("Promo code is invalid or expired.");
    if (subtotal < promo.minimum_order_paise) throw new Error("Minimum order value not met.");
    const countClient = getSupabaseAdminClient() ?? auth.client;
    const nowIso = new Date().toISOString();
    const [{ count: uses }, { count: pendingUses }, { count: customerUses }, { count: customerPendingUses }] = await Promise.all([
      countClient.from("promo_redemptions").select("id", { count: "exact", head: true }).eq("promo_id", promo.id),
      countClient.from("checkouts").select("id", { count: "exact", head: true }).eq("promo_id", promo.id).in("status", ["READY_FOR_PAYMENT", "PAYMENT_SUBMITTED", "UNDER_REVIEW", "HOLD"]).gt("expires_at", nowIso),
      countClient.from("promo_redemptions").select("id", { count: "exact", head: true }).eq("promo_id", promo.id).eq("user_id", auth.user.id),
      countClient.from("checkouts").select("id", { count: "exact", head: true }).eq("promo_id", promo.id).eq("customer_id", auth.user.id).in("status", ["READY_FOR_PAYMENT", "PAYMENT_SUBMITTED", "UNDER_REVIEW", "HOLD"]).gt("expires_at", nowIso),
    ]);
    if (promo.usage_limit !== null && (uses ?? 0) + (pendingUses ?? 0) >= promo.usage_limit) throw new Error("Promo usage limit reached.");
    if (promo.per_customer_limit !== null && (customerUses ?? 0) + (customerPendingUses ?? 0) >= promo.per_customer_limit) throw new Error("Promo customer limit reached.");
    let discount = promo.discount_type === "PERCENTAGE" ? Math.floor(subtotal * promo.discount_value / 100) : promo.discount_value;
    if (promo.maximum_discount_paise !== null) discount = Math.min(discount, promo.maximum_discount_paise);
    return Response.json({ code: promo.code, subtotal_paise: subtotal, discount_paise: Math.min(discount, subtotal), shipping_paise: 0, tax_paise: 0, total_paise: subtotal - Math.min(discount, subtotal) });
  } catch (error) { return jsonError(error); }
}
