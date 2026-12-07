import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("checkout creation keeps one client idempotency key and guards in-flight submits", async () => {
  const source = await readFile(new URL("../components/checkout-form.tsx", import.meta.url), "utf8");
  assert.match(source, /useRef/);
  assert.match(source, /checkoutIdempotencyKey/);
  assert.match(source, /if \(creatingCheckout\) return/);
  assert.doesNotMatch(source, /idempotency_key: crypto\.randomUUID\(\)/);
});

test("payment evidence submits with a stable idempotency key and never leaves submitting state", async () => {
  const source = await readFile(new URL("../components/checkout-form.tsx", import.meta.url), "utf8");
  const route = await readFile(new URL("../app/api/checkouts/[id]/payment-submissions/route.ts", import.meta.url), "utf8");
  assert.match(source, /paymentIdempotencyKey/);
  assert.match(source, /SUBMITTING PAYMENT|Submitting payment/i);
  assert.match(source, /finally/);
  assert.match(route, /idempotency_key/);
  assert.match(route, /request_fingerprint/);
});

test("checkout database path validates idempotency payload identity and reuses billing documents", async () => {
  const migration = await readFile(new URL("../supabase/migrations/20261203000500_checkout_idempotency.sql", import.meta.url), "utf8");
  assert.match(migration, /request_fingerprint/);
  assert.match(migration, /idempotency_key/);
  assert.match(migration, /Payload does not match the existing idempotency key/);
  assert.match(migration, /on conflict \(payment_submission_id\) do update/i);
  assert.match(migration, /create or replace function public\.submit_payment_claim_idempotent/i);
  assert.match(migration, /payment_submission_id[\s\S]{0,200}FINAL_INVOICE[\s\S]{0,200}null/i);
});

test("checkout API maps duplicate/idempotency conflicts to safe application errors", async () => {
  const source = await readFile(new URL("../app/api/checkouts/route.ts", import.meta.url), "utf8");
  assert.match(source, /already exists|already being processed|idempotency/i);
  assert.doesNotMatch(source, /duplicate key value violates unique constraint/);
});

test("admin payment approval sends the required independent bank attestation", async () => {
  const source = await readFile(new URL("../components/admin-payments.tsx", import.meta.url), "utf8");
  assert.match(source, /manual_bank_receipt_attestation:\s*true/);
  assert.match(source, /independently checked the merchant bank receipt/i);
});

test("checkout recovery persists idempotency keys across refreshes", async () => {
  const source = await readFile(new URL("../components/checkout-form.tsx", import.meta.url), "utf8");
  assert.match(source, /sessionStorage/);
  assert.match(source, /wedrip:checkout-idempotency/);
  assert.match(source, /wedrip:payment-idempotency/);
});
