import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAuthedSupabase } from "@/lib/supabase/request";

const headers = { "Cache-Control": "private, no-store" };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function existingWishlist(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from("wishlists").select("id").eq("user_id", userId).maybeSingle();
  if (error) throw error;
  return data?.id ?? null;
}

async function ensureWishlist(client: SupabaseClient, userId: string) {
  const { data, error } = await client.from("wishlists").upsert({ user_id: userId }, { onConflict: "user_id" }).select("id").single();
  if (error) throw error;
  return data.id;
}

export async function GET(request: NextRequest) {
  const auth = await getAuthedSupabase(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
  try {
    const id = await existingWishlist(auth.client, auth.user.id);
    if (!id) return NextResponse.json({ items: [] }, { headers });
    const { data, error } = await auth.client.from("wishlist_items").select("product_id, products(id,slug,name,price_paise,primary_image_url,image_alt,product_type,is_active)").eq("wishlist_id", id);
    if (error) throw error;
    return NextResponse.json({ items: data ?? [] }, { headers });
  } catch {
    return NextResponse.json({ error: "Wishlist could not be loaded." }, { status: 500, headers });
  }
}

export async function POST(request: NextRequest) {
  const auth = await getAuthedSupabase(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
  const body = await request.json().catch(() => null);
  if (typeof body?.product_id !== "string" || !uuidPattern.test(body.product_id)) return NextResponse.json({ error: "Product is required." }, { status: 422, headers });
  try {
    const id = await ensureWishlist(auth.client, auth.user.id);
    const { error } = await auth.client.from("wishlist_items").upsert({ wishlist_id: id, product_id: body.product_id }, { onConflict: "wishlist_id,product_id" });
    if (error) throw error;
    return NextResponse.json({ saved: true }, { headers });
  } catch {
    return NextResponse.json({ error: "Product could not be saved." }, { status: 500, headers });
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await getAuthedSupabase(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status, headers });
  const body = await request.json().catch(() => null);
  if (typeof body?.product_id !== "string" || !uuidPattern.test(body.product_id)) return NextResponse.json({ error: "Product is required." }, { status: 422, headers });
  try {
    const id = await existingWishlist(auth.client, auth.user.id);
    if (id) {
      const { error } = await auth.client.from("wishlist_items").delete().eq("wishlist_id", id).eq("product_id", body.product_id);
      if (error) throw error;
    }
    return NextResponse.json({ saved: false }, { headers });
  } catch {
    return NextResponse.json({ error: "Product could not be removed." }, { status: 500, headers });
  }
}
