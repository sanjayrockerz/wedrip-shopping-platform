"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { Product, ProductVariant } from "@/lib/products";
import { formatPrice } from "@/lib/format";
import { supabaseBrowserClient } from "@/lib/supabase/client";

export type BagItem = { id?: string; product_id: string; variant_id: string; slug: string; name: string; image: string; size: string; quantity: number; pricePaise?: number };
const KEY = "wedrip-bag";
const supabase = supabaseBrowserClient;
function readBag(): BagItem[] { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } }
function writeBag(items: BagItem[]) { localStorage.setItem(KEY, JSON.stringify(items)); window.dispatchEvent(new CustomEvent("wedrip-bag-change", { detail: { count: items.reduce((sum, item) => sum + item.quantity, 0) } })); }
async function authFetch(path: string, options: RequestInit = {}) { const session = (await supabase?.auth.getSession())?.data.session; if (!session) return null; return fetch(path, { ...options, headers: { "content-type": "application/json", authorization: `Bearer ${session.access_token}`, ...(options.headers ?? {}) } }); }

export function AddToBag({ product, variants }: { product: Product; variants: ProductVariant[] }) {
  const fallbackVariants: ProductVariant[] = ["S", "M", "L", "XL"].map((size) => ({ id: `local-${product.id}-${size}`, product_id: product.id, size, color: null, sku: null, price_paise: product.pricePaise, stock_quantity: null, active: true }));
  const selectableVariants = variants.length ? variants : fallbackVariants;
  const [variantId, setVariantId] = useState(selectableVariants[0]?.id ?? "");
  const [quantity, setQuantity] = useState(1);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const variant = selectableVariants.find((item) => item.id === variantId);
  const available = Boolean(variant && (variant.stock_quantity === null || variant.stock_quantity > 0));
  const max = variant?.stock_quantity === null ? 20 : Math.min(20, variant?.stock_quantity ?? 1);
  const add = async () => {
    if (!variant || !available || busy) return;
    setBusy(true); setMessage("ADDED TO BAG");
    const session = (await supabase?.auth.getSession())?.data.session;
    if (session && variant.id.startsWith("local-")) { setMessage("This product is not configured for account checkout yet. Please try again after inventory is set up."); setBusy(false); return; }
    const response = variant.id.startsWith("local-") ? null : await authFetch("/api/cart/items", { method: "POST", body: JSON.stringify({ product_id: product.id, variant_id: variant.id, quantity }) });
    if (response) { const body = await response.json().catch(() => ({})); if (!response.ok) setMessage(body.error ?? "Could not add this item."); else window.dispatchEvent(new Event("wedrip-bag-change")); setBusy(false); return; }
    const bag = readBag(); const found = bag.find((item) => item.variant_id === variant.id); const nextQuantity = Math.min(20, (found?.quantity ?? 0) + quantity);
    writeBag(found ? bag.map((item) => item.variant_id === variant.id ? { ...item, quantity: nextQuantity } : item) : [...bag, { product_id: product.id, variant_id: variant.id, slug: product.slug, name: product.name, image: product.primaryImageUrl, size: variant.size, quantity, pricePaise: variant.price_paise ?? product.pricePaise }]); setBusy(false);
  };
  return <div className="purchase-panel"><div className="size-heading"><span>SIZE</span><span>{variants.length ? "SELECT A SIZE" : "SIZES AVAILABLE"}</span></div><div className="size-grid">{selectableVariants.map((item) => { const inStock = item.stock_quantity === null || item.stock_quantity > 0; return <button type="button" key={item.id} disabled={!inStock} className={variant?.id === item.id ? "selected" : ""} onClick={() => setVariantId(item.id)}>{item.size}</button>; })}</div><label>QUANTITY<div className="quantity-stepper"><button type="button" aria-label="Decrease quantity" onClick={() => setQuantity(Math.max(1, quantity - 1))}>-</button><span aria-live="polite">{quantity}</span><button type="button" aria-label="Increase quantity" disabled={quantity >= max} onClick={() => setQuantity(Math.min(max, quantity + 1))}>+</button></div></label><button className="add-button" type="button" onClick={add} disabled={!available || busy}>{available ? busy ? "ADDING..." : "ADD TO BAG" : "UNAVAILABLE"}</button>{message && <p role="status" aria-live="polite">{message}</p>}<Link className="bag-link" href="/bag">VIEW BAG <span>→</span></Link></div>;
}

type Mutation = { desired: number; running: boolean };
function mapServerItems(items: any[]): BagItem[] { return items.map((item: any) => ({ id: item.id, product_id: item.product_id, variant_id: item.variant_id, slug: item.product.slug, name: item.product.name, image: item.product.primary_image_url, size: item.variant.size, quantity: item.quantity, pricePaise: item.authoritative_price_paise })); }

export function BagView() {
  const [items, setItems] = useState<BagItem[]>([]);
  const [message, setMessage] = useState("");
  const mutationRef = useRef(new Map<string, Mutation>());
  const refresh = async () => { const response = await authFetch("/api/cart"); if (response) { const body = await response.json(); setItems(mapServerItems(body.items ?? [])); } else setItems(readBag()); };
  useEffect(() => { void refresh(); const handler = () => void refresh(); window.addEventListener("wedrip-bag-change", handler); return () => window.removeEventListener("wedrip-bag-change", handler); }, []);

  const flushServerMutation = async (itemId: string, key: string) => {
    const mutation = mutationRef.current.get(key); if (!mutation || mutation.running) return;
    mutation.running = true;
    try {
      while (mutationRef.current.get(key)?.desired !== undefined) {
        const current = mutationRef.current.get(key); if (!current) break;
        const desired = current.desired;
        const response = desired > 0 ? await authFetch(`/api/cart/items/${itemId}`, { method: "PATCH", body: JSON.stringify({ quantity: desired }) }) : await authFetch(`/api/cart/items/${itemId}`, { method: "DELETE" });
        if (!response || !response.ok) { const body = await response?.json().catch(() => ({})); setMessage(body?.error ?? "Could not save your quantity change. Refreshing the bag..."); if (mutationRef.current.get(key)?.desired === desired) await refresh(); break; }
        if (mutationRef.current.get(key)?.desired === desired) mutationRef.current.delete(key);
      }
    } finally { const latest = mutationRef.current.get(key); if (latest) latest.running = false; }
  };

  const mutate = (item: BagItem, requestedQuantity?: number) => {
    const quantity = requestedQuantity === undefined ? 0 : Math.max(0, Math.min(20, requestedQuantity));
    setItems((current) => current.flatMap((entry) => entry.variant_id === item.variant_id ? quantity > 0 ? [{ ...entry, quantity }] : [] : [entry]));
    if (!item.id) { writeBag(readBag().flatMap((entry) => entry.variant_id === item.variant_id ? quantity > 0 ? [{ ...entry, quantity }] : [] : [entry])); return; }
    const key = item.id; const existing = mutationRef.current.get(key); mutationRef.current.set(key, { desired: quantity, running: existing?.running ?? false }); void flushServerMutation(item.id, key);
  };

  const subtotal = items.reduce((sum, item) => sum + (item.pricePaise ?? 0) * item.quantity, 0);
  return <div className="bag-layout"><section className="bag-items"><div className="bag-table-head"><span>PRODUCT</span><span>SIZE</span><span>QUANTITY</span><span>PRICE</span><span>TOTAL</span></div>{message && <p role="alert">{message}</p>}{items.length === 0 ? <div className="bag-empty"><p className="eyebrow">YOUR BAG</p><h2>Nothing<br /><i>yet.</i></h2><Link href="/#objects">SHOP THE DROP →</Link></div> : items.map((item) => <article className="bag-item" key={item.id ?? item.variant_id}><img src={item.image} alt="" loading="lazy" width={160} height={200} /><div><p className="eyebrow">{item.name}</p><h2>{item.name}</h2><p>SIZE {item.size} · {formatPrice(item.pricePaise ?? 0)}</p><div className="bag-controls"><button aria-label="Decrease quantity" onClick={() => mutate(item, item.quantity - 1)}>-</button><span aria-live="polite">{item.quantity}</span><button aria-label="Increase quantity" onClick={() => mutate(item, item.quantity + 1)} disabled={item.quantity >= 20}>+</button><button className="remove" onClick={() => mutate(item)}>REMOVE</button></div></div><strong>{formatPrice((item.pricePaise ?? 0) * item.quantity)}</strong></article>)}</section><aside className="bag-summary"><p className="eyebrow">SUMMARY</p><div><span>SUBTOTAL</span><strong>{formatPrice(subtotal)}</strong></div><div><span>DISCOUNT</span><span>-</span></div><div><span>SHIPPING</span><span>CALCULATED AT CHECKOUT</span></div><div className="bag-total"><span>TOTAL</span><strong>{formatPrice(subtotal)}</strong></div><Link className="checkout-button" href={items.length ? "/checkout" : "/#objects"}>CHECKOUT <span>→</span></Link><small>{items.some((item) => !item.id) ? "Sign in at checkout to sync and complete your order." : "Payment is unavailable until a provider is configured."}</small></aside></div>;
}
