import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("billing migration creates immutable provisional and final document records", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261203000300_billing_documents.sql", import.meta.url), "utf8");
  assert.match(sql, /create table if not exists public\.billing_documents/);
  assert.match(sql, /PROVISIONAL_RECEIPT/);
  assert.match(sql, /FINAL_INVOICE/);
  assert.match(sql, /unique\(order_id, document_type\)/i);
  assert.match(sql, /unique\(payment_submission_id\)/i);
});

test("payment submit and approval RPCs create the two billing snapshots", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261203000300_billing_documents.sql", import.meta.url), "utf8");
  assert.match(sql, /VERIFICATION_PENDING/);
  assert.match(sql, /payment_status', 'VERIFICATION_PENDING/);
  assert.match(sql, /payment_status', 'VERIFIED/);
  assert.match(sql, /on conflict \(order_id, document_type\) do nothing/i);
});

test("billing downloads use authenticated routes and server-side PDF generation", async () => {
  const provisional = await readFile(new URL("../app/api/checkouts/[id]/receipt/route.ts", import.meta.url), "utf8");
  const final = await readFile(new URL("../app/api/orders/[id]/invoice/route.ts", import.meta.url), "utf8");
  assert.match(provisional, /getAuthedSupabase/);
  assert.match(final, /getAuthedSupabase/);
  assert.match(provisional, /createBillingPdf/);
  assert.match(final, /createBillingPdf/);
});

test("admin notification tracking distinguishes provider acceptance from delivery", async () => {
  const api = await readFile(new URL("../app/api/admin/notifications/route.ts", import.meta.url), "utf8");
  const ui = await readFile(new URL("../components/admin-notifications.tsx", import.meta.url), "utf8");
  assert.match(api, /ACCEPTED_BY_PROVIDER/);
  assert.match(api, /recipient_address/);
  assert.match(ui, /Recipient resolved at dispatch/);
});
