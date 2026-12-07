"use client";
/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps */
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { formatPrice } from "@/lib/format";
import { supabaseBrowserClient } from "@/lib/supabase/client";

const empty = { name: "", phone: "", address_line_1: "", address_line_2: "", city: "", state: "", postal_code: "", country: "India" };
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function CheckoutForm() {
  const [addresses, setAddresses] = useState<any[]>([]);
  const [addressId, setAddressId] = useState("");
  const [code, setCode] = useState("");
  const [form, setForm] = useState(empty);
  const [checkout, setCheckout] = useState<any>(null);
  const [payment, setPayment] = useState<any>(null);
  const [file, setFile] = useState<File | null>(null);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("Loading checkout...");
  const [creatingCheckout, setCreatingCheckout] = useState(false);
  const [submittingEvidence, setSubmittingEvidence] = useState(false);
  const checkoutIdempotencyKey = useRef<string | null>(null);
  const checkoutFingerprint = useRef("");
  const paymentIdempotencyKey = useRef<string | null>(null);
  const paymentFingerprint = useRef("");
  const client = supabaseBrowserClient;
  const searchParams = useSearchParams();
  const token = async () => (await client?.auth.getSession())?.data.session?.access_token;
  const headers = async () => ({ authorization: "Bearer " + await token(), "content-type": "application/json" });
  const persistedKey = (storageKey: string, fingerprint: string, ref: { current: string | null }) => {
    if (ref.current) return ref.current;
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null") as { fingerprint?: string; key?: string } | null;
      if (saved?.fingerprint === fingerprint && saved.key) { ref.current = saved.key; return saved.key; }
      const key = crypto.randomUUID();
      sessionStorage.setItem(storageKey, JSON.stringify({ fingerprint, key }));
      ref.current = key;
      return key;
    } catch {
      ref.current = crypto.randomUUID();
      return ref.current;
    }
  };

  useEffect(() => {
    (async () => {
      const session = (await client?.auth.getSession())?.data.session;
      const access = session?.access_token;
      const resolvedEmail = session?.user.email?.trim().toLowerCase() ?? "";
      if (!access) { window.location.href = "/login?returnTo=/checkout"; return; }
      setEmail(resolvedEmail);
      const response = await fetch("/api/account/addresses", { headers: { authorization: "Bearer " + access } });
      const body = await response.json();
      setAddresses(body.addresses ?? []);
      setAddressId(body.addresses?.find((x: any) => x.is_default)?.id ?? body.addresses?.[0]?.id ?? "");
      const checkoutId = searchParams.get("checkout_id");
      if (checkoutId) {
        const saved = await fetch("/api/checkouts/" + checkoutId, { headers: { authorization: "Bearer " + access } });
        const savedBody = await saved.json();
        if (saved.ok) {
          setCheckout(savedBody.checkout);
          const qr = await fetch("/api/payment-config?amount=" + savedBody.checkout.final_amount_paise + "&reference=" + encodeURIComponent(savedBody.checkout.checkout_reference));
          setPayment(await qr.json());
        }
      }
      setMessage(emailPattern.test(resolvedEmail) ? "" : "A valid account email is required before checkout. Update your account email, then sign in again.");
    })();
  }, [searchParams]);

  // The discount code is browser persistence, so hydrate it once after mount.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setCode(localStorage.getItem("wedrip-discount-code") ?? ""); }, []);

  const saveAddress = async (event: React.FormEvent) => {
    event.preventDefault();
    const response = await fetch("/api/account/addresses", { method: "POST", headers: await headers(), body: JSON.stringify(form) });
    const body = await response.json();
    if (!response.ok) return setMessage(body.error ?? "Could not save address.");
    setAddresses([...addresses, body.address]); setAddressId(body.address.id); setForm(empty); setMessage("Address saved.");
  };

  const createCheckout = async () => {
    if (creatingCheckout) return;
    if (!emailPattern.test(email)) return setMessage("A valid account email is required before checkout.");
    if (!addressId) return setMessage("Select or create a delivery address.");
    const fingerprint = `${addressId}|${code.trim().toUpperCase()}`;
    if (checkoutFingerprint.current !== fingerprint) { checkoutFingerprint.current = fingerprint; checkoutIdempotencyKey.current = null; }
    setCreatingCheckout(true); setMessage("Creating your checkout…");
    try {
      const idempotencyKey = persistedKey(`wedrip:checkout-idempotency:${fingerprint}`, fingerprint, checkoutIdempotencyKey);
      const response = await fetch("/api/checkouts", { method: "POST", headers: await headers(), body: JSON.stringify({ address_id: addressId, discount_code: code.trim() || null, idempotency_key: idempotencyKey }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "Checkout could not be created.");
      setCheckout(body.checkout);
      const qr = await fetch("/api/payment-config?amount=" + body.checkout.final_amount_paise + "&reference=" + encodeURIComponent(body.checkout.checkout_reference));
      const paymentBody = await qr.json(); setPayment(paymentBody); paymentIdempotencyKey.current = null;
      setMessage(body.reused ? "Existing checkout restored. Pay the exact amount, then submit your claim." : paymentBody.enabled ? "Checkout quote created. Pay the exact amount, then submit your claim." : "Checkout quote created, but payment collection is currently unavailable.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Checkout could not be created. Retry the same action."); } finally { setCreatingCheckout(false); }
  };

  const submitEvidence = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submittingEvidence) return;
    if (!file || !checkout) return setMessage("Choose a payment screenshot.");
    setSubmittingEvidence(true); setMessage("Submitting payment details…");
    try {
      const data = new FormData(event.currentTarget as HTMLFormElement); data.set("screenshot", file);
      const evidenceFingerprint = `${checkout.id}|${String(data.get("payer_name") ?? "").trim()}|${String(data.get("payer_vpa") ?? "").trim()}|${String(data.get("utr") ?? "").trim()}|${String(data.get("reported_amount_inr") ?? "").trim()}|${String(data.get("note") ?? "").trim()}|${file.type}|${file.size}`;
      if (paymentFingerprint.current !== evidenceFingerprint) { paymentFingerprint.current = evidenceFingerprint; paymentIdempotencyKey.current = null; }
      const idempotencyKey = persistedKey(`wedrip:payment-idempotency:${checkout.id}`, evidenceFingerprint, paymentIdempotencyKey);
      data.set("idempotency_key", idempotencyKey);
      const response = await fetch("/api/checkouts/" + checkout.id + "/payment-submissions", { method: "POST", headers: { authorization: "Bearer " + await token(), "x-idempotency-key": idempotencyKey }, body: data }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body.error ?? "Evidence could not be submitted."); setCheckout({ ...checkout, status: "PAYMENT_SUBMITTED" }); setMessage(body.reused ? "Existing payment claim restored. It is pending verification." : "Payment claim submitted for manual review. It is not confirmed.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Payment evidence could not be submitted. Retry the same submission."); } finally { setSubmittingEvidence(false); }
  };

  if (checkout?.status === "PAYMENT_SUBMITTED") return <div className="checkout-flow"><p className="eyebrow">PAYMENT VERIFICATION PENDING</p><h2>{checkout.checkout_reference}</h2><p>Thank you for shopping with WeDrip. We have received your payment details and are verifying your transaction. Your order will be confirmed once your payment has been verified.</p><div className="checkout-flow-actions"><a href={`/api/checkouts/${checkout.id}/receipt`}>DOWNLOAD PROVISIONAL RECEIPT</a><Link href="/account/orders">VIEW PAYMENT STATUS</Link></div></div>;
  if (checkout?.status === "VERIFIED") return <div className="checkout-flow"><p className="eyebrow">ORDER CONFIRMED</p><h2>{checkout.checkout_reference}</h2><p>Your payment was verified and your WeDrip order is confirmed.</p><Link href="/account/orders">VIEW ORDER</Link></div>;
  if (checkout?.status === "REJECTED") return <div className="checkout-flow"><p className="eyebrow">PAYMENT UPDATE</p><h2>{checkout.checkout_reference}</h2><p>We could not verify the submitted payment details. Please contact WeDrip Support with this reference and do not pay again immediately.</p><Link href="/account/orders">VIEW PAYMENT STATUS</Link></div>;

  return <div className="checkout-flow">
    <section className="checkout-section"><p className="eyebrow">CONTACT DETAILS</p><label>Email address<input type="email" value={email} readOnly required autoComplete="email" aria-describedby="checkout-email-help" /></label><small id="checkout-email-help">This authenticated account email receives checkout and payment updates.</small></section>
    <section className="checkout-section"><p className="eyebrow">DELIVERY DETAILS</p>{addresses.length > 0 && <div className="address-options">{addresses.map((address) => <label className={"address-option" + (addressId === address.id ? " selected" : "")} key={address.id}><input type="radio" name="address" checked={addressId === address.id} onChange={() => setAddressId(address.id)} /><span><strong>{address.name}</strong><small>{address.address_line_1 ?? address.address}<br />{address.city}, {address.state} {address.postal_code}</small></span></label>)}</div>}<form className="account-form" onSubmit={saveAddress}><p className="eyebrow">ADD NEW ADDRESS</p>{Object.entries(form).map(([key, value]) => <label key={key}>{key.replaceAll("_", " ")}<input value={value} required={!key.includes("2")} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /></label>)}<button type="submit">SAVE ADDRESS</button></form></section>
    <section className="checkout-section"><p className="eyebrow">DISCOUNT</p><input placeholder="Promo code (optional)" value={code} onChange={(event) => setCode(event.target.value)} /></section>
    {checkout ? <section className="checkout-section"><p className="eyebrow">{payment?.enabled ? "PAYMENT" : "PAYMENT / UNAVAILABLE"}</p><p>Checkout reference: <strong>{checkout.checkout_reference}</strong></p><h2>{formatPrice(checkout.final_amount_paise)}</h2>{payment?.enabled ? <><p>Pay exactly to {payment.merchant_name} ({payment.vpa}).</p>{payment.qr_image_url && <img src={payment.qr_image_url} alt="Official WeDrip UPI payment QR" width={280} height={280} />} {payment.upi_uri && <a href={payment.upi_uri}>OPEN IN A UPI APP</a>}<form className="account-form" onSubmit={submitEvidence}><label>Payer name<input name="payer_name" required /></label><label>Payer UPI ID<input name="payer_vpa" required /></label><label>Amount paid (INR)<input name="reported_amount_inr" type="number" min="0.01" step="0.01" required /></label><label>UTR / transaction reference<input name="utr" required /></label><label>Screenshot<input name="screenshot" type="file" accept="image/jpeg,image/png,image/webp" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} /></label><label>Note (optional)<textarea name="note" /></label><button type="submit" disabled={submittingEvidence}>{submittingEvidence ? "SUBMITTING PAYMENT…" : "SUBMIT PAYMENT CLAIM"}</button></form></> : <div className="checkout-not-configured"><strong>Quote created successfully.</strong><p>Manual payment collection is not active because the approved merchant configuration is unavailable. No payment was requested and no order was confirmed.</p></div>}</section> : <button className="checkout-submit" type="button" onClick={createCheckout} disabled={creatingCheckout}>{creatingCheckout ? "CREATING CHECKOUT…" : "CREATE CHECKOUT QUOTE"}</button>}
    {message && <p role="status">{message}</p>}<small><Link href="/bag">Return to bag</Link></small>
  </div>;
}
