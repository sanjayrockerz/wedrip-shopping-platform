import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migration = await readFile(
  new URL("../supabase/migrations/20261222000100_security_and_checkout_integrity.sql", import.meta.url),
  "utf8"
);

test("payment data privacy restricts RLS, storage, and service-role order routes", async () => {
  assert.match(migration, /"Payment admins read payment submissions" on public\.payment_submissions/);
  assert.match(migration, /"Payment admins read payment evidence metadata" on public\.payment_evidence/);
  assert.match(migration, /"Payment admins read payment evidence" on storage\.objects/);
  assert.match(migration, /"Payment admins read bank verifications" on public\.bank_verifications/);
  assert.match(migration, /"Payment admins read payment exceptions" on public\.payment_exceptions/);

  const ordersList = await readFile(new URL("../app/api/admin/orders/route.ts", import.meta.url), "utf8");
  const orderDetail = await readFile(new URL("../app/api/admin/orders/[id]/route.ts", import.meta.url), "utf8");
  assert.match(ordersList, /const canVerifyPayments = auth\.role === "SUPER_ADMIN" \|\| auth\.role === "ADMIN"/);
  assert.match(ordersList, /canVerifyPayments && checkoutIds\.length/);
  assert.match(orderDetail, /const canVerifyPayments = auth\.role === "SUPER_ADMIN" \|\| auth\.role === "ADMIN"/);
  assert.match(orderDetail, /can_verify_payments: canVerifyPayments/);
  assert.match(orderDetail, /canVerifyPayments \? await Promise\.all/);
});

test("promo limit reservations serialize via row lock and count active pending checkouts", async () => {
  assert.match(migration, /add column if not exists promo_id uuid references public\.promos\(id\)/);
  assert.match(migration, /promo_redemptions_order_unique_idx/);
  assert.match(migration, /for update;/);
  assert.match(migration, /c\.status in \('READY_FOR_PAYMENT', 'PAYMENT_SUBMITTED', 'UNDER_REVIEW', 'HOLD'\)/);
  assert.match(migration, /c\.expires_at > now\(\)/);

  const discountRoute = await readFile(new URL("../app/api/checkout/discount/route.ts", import.meta.url), "utf8");
  assert.match(discountRoute, /pendingUses/);
  assert.match(discountRoute, /customerPendingUses/);
});

test("audit log integrity blocks reserved payment events from direct record_audit_event calls", () => {
  assert.match(migration, /revoke insert, update, delete on public\.audit_logs from anon, authenticated/);
  assert.match(migration, /create or replace function public\._internal_record_audit_event/);
  assert.match(migration, /revoke all on function public\._internal_record_audit_event.*from public, anon, authenticated/);
  assert.match(migration, /Forbidden: reserved audit action/);
  assert.match(migration, /'PAYMENT_VERIFIED'/);
  assert.match(migration, /'PAYMENT_BANK_RECEIPT_ATTESTED'/);
});

test("deactivated products and variants are rejected at quote, checkout, payment, and approval", async () => {
  assert.match(migration, /p\.is_active as product_is_active/);
  assert.match(migration, /not v_item\.product_is_active or not v_item\.variant_is_active/);
  assert.match(migration, /was deactivated after checkout/);

  const discountRoute = await readFile(new URL("../app/api/checkout/discount/route.ts", import.meta.url), "utf8");
  assert.match(discountRoute, /!item\.products\.is_active \|\| !item\.product_variants\.active/);
});

test("shipper email migration updates default shipper to gettharama@gmail.com as PENDING_TEST", () => {
  assert.match(migration, /email = 'gettharama@gmail\.com'/);
  assert.match(migration, /contact_status = 'PENDING_TEST'/);
  assert.doesNotMatch(migration, /contact_status = 'VERIFIED'/);
});
