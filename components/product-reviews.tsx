"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowserClient } from "@/lib/supabase/client";

type Review = { id: string; rating: number; comment: string | null; moderation_status: string; verified_order_id: string | null; created_at: string };
type ReviewPayload = { summary: { average_rating: number; review_count: number; distribution: Record<string, number> }; reviews: Review[]; own_review: Review | null };

function Stars({ value, label, interactive = false, onChange }: { value: number; label: string; interactive?: boolean; onChange?: (value: number) => void }) {
  return <div className={`rating-stars${interactive ? " is-interactive" : ""}`} role={interactive ? "radiogroup" : "img"} aria-label={label}>{[1, 2, 3, 4, 5].map((star) => interactive ? <button key={star} type="button" role="radio" aria-checked={value === star} aria-label={`${star} star${star === 1 ? "" : "s"}`} onClick={() => onChange?.(star)}><Star size={20} fill={star <= value ? "currentColor" : "none"} /></button> : <Star key={star} size={16} fill={star <= Math.round(value) ? "currentColor" : "none"} />)}</div>;
}

export function ProductReviews({ productId }: { productId: string }) {
  const router = useRouter();
  const [payload, setPayload] = useState<ReviewPayload | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState("Loading reviews...");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const session = (await supabaseBrowserClient?.auth.getSession())?.data.session;
      const response = await fetch(`/api/products/${productId}/reviews`, { headers: session ? { authorization: `Bearer ${session.access_token}` } : {}, cache: "no-store", signal: AbortSignal.timeout(8000) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "Reviews are temporarily unavailable.");
      const next = body as ReviewPayload;
      setPayload(next);
      if (next.own_review) { setRating(next.own_review.rating); setComment(next.own_review.comment ?? ""); }
      setMessage("");
    } catch (error) {
      setMessage(error instanceof DOMException && error.name === "TimeoutError" ? "Reviews are taking too long to load. Try again." : error instanceof Error ? error.message : "Reviews are temporarily unavailable.");
    } finally { setLoading(false); }
  }, [productId]);

  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    try {
      const session = (await supabaseBrowserClient?.auth.getSession())?.data.session;
      if (!session) { router.push(`/login?returnTo=${encodeURIComponent(window.location.pathname)}`); return; }
      if (!rating) { setMessage("Choose a star rating before submitting."); return; }
      setBusy(true); setMessage("");
      const response = await fetch(`/api/products/${productId}/reviews`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ rating, comment }), signal: AbortSignal.timeout(10000) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "Review could not be saved.");
      await load();
      setMessage("Review published.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Review could not be saved."); } finally { setBusy(false); }
  };

  const summary = payload?.summary ?? { average_rating: 0, review_count: 0, distribution: {} };
  const hasLoadError = Boolean(message && !loading && !payload);
  return <section className="product-reviews" aria-labelledby="reviews-heading">
    <div className="product-reviews-head"><div><p className="eyebrow">CUSTOMER NOTES</p><h2 id="reviews-heading">RATINGS &amp; REVIEWS</h2></div><div className="rating-summary">{summary.review_count ? <><strong>{Number(summary.average_rating).toFixed(1)} / 5</strong><Stars value={Number(summary.average_rating)} label={`${summary.average_rating} out of 5 stars`} /></> : <strong className="rating-not-rated">NOT YET RATED</strong>}<span>{summary.review_count} {summary.review_count === 1 ? "review" : "reviews"}</span></div></div>
    <div className="review-layout"><div className="review-list">{loading ? <p className="review-empty">Loading reviews...</p> : payload?.reviews.length ? payload.reviews.map((review) => <article className="review-card" key={review.id}><div><Stars value={review.rating} label={`${review.rating} out of 5 stars`} /><small><strong>{`CUSTOMER ${review.id.slice(0, 4).toUpperCase()}`}</strong> - {review.verified_order_id ? "VERIFIED PURCHASE" : "CUSTOMER REVIEW"}</small></div>{review.comment && <p>{review.comment}</p>}<time dateTime={review.created_at}>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(review.created_at))}</time></article>) : <p className="review-empty">No customer notes yet. Be the first to leave a mark.</p>}</div>
      <form className="review-form" onSubmit={submit}><p className="eyebrow">YOUR EXPERIENCE</p><label>RATING <Stars value={rating} label={rating ? `${rating} stars selected` : "Choose a rating"} interactive onChange={setRating} /></label><label>COMMENT <textarea maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Optional - tell us about the object." /><small>{comment.length}/1000</small></label><button type="submit" disabled={busy}>{busy ? "SAVING..." : payload?.own_review ? "UPDATE REVIEW" : "SUBMIT REVIEW"}</button><p className="review-helper">Any signed-in customer can rate this product. Reviews publish immediately.</p>{message && !loading && <p className="review-message" role="status">{message}</p>}{hasLoadError && <button className="review-retry" type="button" onClick={() => void load()}>TRY AGAIN</button>}<Link href={`/login?returnTo=${encodeURIComponent(typeof window === "undefined" ? "/" : window.location.pathname)}`}>SIGN IN TO REVIEW</Link></form>
    </div>
  </section>;
}
