import { NextRequest, NextResponse } from "next/server";
import { getAuthedSupabase } from "@/lib/supabase/request";
import { getSupabaseServerClient } from "@/lib/supabase/server";

const headers = { "Cache-Control": "no-store" };
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!uuidPattern.test(id)) return NextResponse.json({ summary: { average_rating: 0, review_count: 0, distribution: {} }, reviews: [], own_review: null }, { headers });
  const client = getSupabaseServerClient();
  if (!client) return NextResponse.json({ summary: { average_rating: 0, review_count: 0, distribution: {} }, reviews: [], own_review: null }, { headers });
  const [{ data: summary, error: summaryError }, { data: reviews, error }] = await Promise.all([
    client.rpc("product_review_summary", { p_product_id: id }),
    client.from("product_reviews").select("id,product_id,rating,comment,moderation_status,verified_order_id,created_at,updated_at").eq("product_id", id).eq("moderation_status", "APPROVED").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(20),
  ]);
  if (summaryError || error) return NextResponse.json({ error: "Reviews are temporarily unavailable." }, { status: 503, headers });

  let ownReview = null;
  if (request.headers.get("authorization")) {
    const auth = await getAuthedSupabase(request);
    if (!("error" in auth)) {
      const result = await auth.client.from("product_reviews").select("id,product_id,rating,comment,moderation_status,verified_order_id,created_at,updated_at").eq("product_id", id).eq("user_id", auth.user.id).maybeSingle();
      if (!result.error) ownReview = result.data ?? null;
    }
  }
  return NextResponse.json({ summary: summary ?? { average_rating: 0, review_count: 0, distribution: {} }, reviews: reviews ?? [], own_review: ownReview }, { headers });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthedSupabase(request);
  if ("error" in auth) return NextResponse.json({ error: auth.error }, { status: auth.status });
  const body = await request.json().catch(() => null) as { rating?: unknown; comment?: unknown } | null;
  const rating = Number(body?.rating);
  const comment = typeof body?.comment === "string" ? body.comment.trim() : null;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return NextResponse.json({ error: "Choose a rating from 1 to 5 stars." }, { status: 422 });
  if (comment && comment.length > 1000) return NextResponse.json({ error: "Comment must be 1000 characters or fewer." }, { status: 422 });
  const { id } = await params;
  if (!uuidPattern.test(id)) return NextResponse.json({ error: "This product is not yet connected to the review catalogue." }, { status: 422 });
  const { data, error } = await auth.client.rpc("submit_product_review", { p_product_id: id, p_rating: rating, p_comment: comment || null });
  if (error) {
    const status = /rating|comment/i.test(error.message) ? 422 : /duplicate|unique/i.test(error.message) ? 409 : 500;
    return NextResponse.json({ error: status === 500 ? "Review could not be saved. Please try again." : error.message }, { status, headers });
  }
  return NextResponse.json({ review: data }, { status: 201, headers: { "Cache-Control": "no-store" } });
}
