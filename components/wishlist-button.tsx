"use client";

import { Heart } from "lucide-react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabaseBrowserClient } from "@/lib/supabase/client";

export function WishlistButton({ productId }: { productId: string }) {
  const router = useRouter();
  const [saved, setSaved] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState("");
  useEffect(() => { let active = true; (async () => { const session = (await supabaseBrowserClient?.auth.getSession())?.data.session; if (!session) return; const response = await fetch("/api/account/wishlist", { headers: { authorization: `Bearer ${session.access_token}` }, cache: "no-store" }); if (active && response.ok) { const body = await response.json(); setSaved((body.items ?? []).some((item: { product_id: string }) => item.product_id === productId)); } })(); return () => { active = false; }; }, [productId]);
  const toggle = async () => { if (busy) return; const session = (await supabaseBrowserClient?.auth.getSession())?.data.session; if (!session) { router.push(`/login?returnTo=${encodeURIComponent(window.location.pathname)}`); return; } const nextSaved = !saved; setBusy(true); setMessage(""); try { const response = await fetch("/api/account/wishlist", { method: nextSaved ? "POST" : "DELETE", headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}` }, body: JSON.stringify({ product_id: productId }) }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body.error ?? "Wishlist could not be updated."); setSaved(body.saved === true); setMessage(body.saved ? "Saved to wishlist." : "Removed from wishlist."); } catch (error) { setMessage(error instanceof Error ? error.message : "Wishlist could not be updated."); } finally { setBusy(false); } };
  return <div><button className="wishlist-button" type="button" onClick={() => void toggle()} aria-pressed={saved} disabled={busy}><Heart size={17} fill={saved ? "currentColor" : "none"} /> {busy ? "SAVING…" : saved ? "SAVED" : "SAVE"}</button>{message && <span className="sr-only" role="status">{message}</span>}</div>;
}
