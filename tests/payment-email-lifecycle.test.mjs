import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("payment lifecycle queues one buyer submission receipt and removes checkout acknowledgement", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261202000100_payment_receipt_merchant_lifecycle.sql", import.meta.url), "utf8");
  assert.match(sql, /drop trigger if exists checkouts_acknowledgement_outbox/i);
  assert.match(sql, /BUYER_PAYMENT_SUBMITTED:/);
  assert.match(sql, /PAYMENT_SUBMITTED/);
  assert.match(sql, /reported_amount_paise/);
  assert.match(sql, /p_reported_amount_paise bigint/);
  assert.match(sql, /on conflict do nothing/);
});

test("confirmed orders assign the eligible default merchant through the existing assignment trigger", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261202000100_payment_receipt_merchant_lifecycle.sql", import.meta.url), "utf8");
  assert.match(sql, /is_default and is_active and contact_status = 'VERIFIED'/i);
  assert.match(sql, /orders_default_merchant_assignment/i);
  assert.match(sql, /order_shipper_assignments/);
});

test("merchant preparation subject and customer receipt subject are distinct", async () => {
  const source = await readFile(new URL("../lib/fulfilment-notifications.ts", import.meta.url), "utf8");
  assert.match(source, /Your payment details have been received/);
  assert.match(source, /New order for preparation/);
  assert.match(source, /amount_paise/);
});
