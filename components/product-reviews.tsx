"use client";

import Link from "next/link";
import { Star } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowserClient } from "@/lib/supabase/client";

type Review = { id: string; rating: number; comment: string | null; moderation_status: string; verified_order_id: string | null; created_at: string };
type ReviewPayload = { summary: { average_rating: number; review_count: number; distribution: Record<string, number> }; reviews: Review[]; own_review: Review | null };

function Stars({ value, label, interactive = false, onChange }: { value: number; label: string; interactive?: boolean; onChange?: (value: number) => void }) {
  const choose = (star: number) => onChange?.(star);
  const move = (event: React.KeyboardEvent<HTMLButtonElement>, star: number) => {
    if (!onChange) return;
    const next = event.key === "ArrowRight" || event.key === "ArrowUp" ? Math.min(5, star + 1)
      : event.key === "ArrowLeft" || event.key === "ArrowDown" ? Math.max(1, star - 1)
        : event.key === "Home" ? 1 : event.key === "End" ? 5 : null;
    if (next === null) return;
    event.preventDefault();
    choose(next);
    event.currentTarget.parentElement?.querySelector<HTMLButtonElement>(`button[aria-label="${next} star${next === 1 ? "" : "s"}"]`)?.focus();
  };
  return <div className={`rating-stars${interactive ? " is-interactive" : ""}`} role={interactive ? "radiogroup" : "img"} aria-label={label}>{[1, 2, 3, 4, 5].map((star) => interactive ? <button key={star} type="button" role="radio" tabIndex={value === star || (!value && star === 1) ? 0 : -1} aria-checked={value === star} className={star <= value ? "is-filled" : ""} aria-label={`${star} star${star === 1 ? "" : "s"}`} onClick={() => choose(star)} onKeyDown={(event) => move(event, star)}><Star size={19} strokeWidth={1.8} fill={star <= value ? "currentColor" : "none"} /></button> : <Star key={star} className={star <= Math.round(value) ? "is-filled" : ""} size={16} strokeWidth={1.8} fill={star <= Math.round(value) ? "currentColor" : "none"} />)}</div>;
}

export function ProductReviews({ productId, returnPath = "/" }: { productId: string; returnPath?: string }) {
  const router = useRouter();
  const [payload, setPayload] = useState<ReviewPayload | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [message, setMessage] = useState("Loading reviews...");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [signedIn, setSignedIn] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const session = (await supabaseBrowserClient?.auth.getSession())?.data.session;
      setSignedIn(Boolean(session));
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
      if (!session) { router.push(`/login?returnTo=${encodeURIComponent(returnPath)}`); return; }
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
    <div className="product-reviews-head"><h2 id="reviews-heading">Customer Reviews</h2><div className="rating-summary">{summary.review_count ? <><strong>{Number(summary.average_rating).toFixed(1)} / 5</strong><Stars value={Number(summary.average_rating)} label={`${summary.average_rating} out of 5 stars`} /></> : <strong className="rating-not-rated">NOT YET RATED</strong>}<span>{summary.review_count} {summary.review_count === 1 ? "review" : "reviews"}</span></div></div>
    <div className="review-layout"><div className="review-list">{loading ? <p className="review-empty">Loading reviews...</p> : payload?.reviews.length ? payload.reviews.map((review) => <article className="review-card" key={review.id}><div><Stars value={review.rating} label={`${review.rating} out of 5 stars`} /><small><strong>Customer</strong><span> · {review.verified_order_id ? "Verified purchase" : "Customer review"}</span></small></div>{review.comment && <p>{review.comment}</p>}<time dateTime={review.created_at}>{new Intl.DateTimeFormat("en-IN", { dateStyle: "medium" }).format(new Date(review.created_at))}</time></article>) : <p className="review-empty">No customer notes yet. Be the first to leave a mark.</p>}</div>
      <form className="review-form" onSubmit={submit}><h3 className="review-form-heading">Write a Review</h3><fieldset className="review-rating-fieldset"><legend>Rating</legend><Stars value={rating} label={rating ? `${rating} stars selected` : "Choose a rating"} interactive onChange={setRating} /></fieldset><label className="review-comment-field">Comment<textarea maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Optional - tell us about the object." /><small>{comment.length}/1000</small></label><button type="submit" disabled={busy}>{busy ? "SAVING..." : payload?.own_review ? "UPDATE REVIEW" : "SUBMIT REVIEW"}</button>{message && !loading && <p className="review-message" role="status">{message}</p>}{hasLoadError && <button className="review-retry" type="button" onClick={() => void load()}>TRY AGAIN</button>}{!loading && !signedIn && <p className="review-signin">Sign in to submit a review. <Link href={`/login?returnTo=${encodeURIComponent(returnPath)}`}>Sign in</Link></p>}</form>
    </div>
  </section>;
}
