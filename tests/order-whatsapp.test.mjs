import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("confirmed orders queue the operations WhatsApp event", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261127003000_order_confirmation_whatsapp.sql", import.meta.url), "utf8");
  assert.match(sql, /BUYER_ORDER_CONFIRMED_WHATSAPP/);
  assert.match(sql, /channel[\s\S]*WHATSAPP/);
  assert.match(sql, /checkout_id/);
  assert.match(sql, /on conflict do nothing/);
});

test("WhatsApp worker includes checkout reference and ordered items", async () => {
  const worker = await readFile(new URL("../app/api/internal/notifications/process/route.ts", import.meta.url), "utf8");
  assert.match(worker, /WEDRIP_ORDER_WHATSAPP_RECIPIENT/);
  assert.match(worker, /checkout_reference/);
  assert.match(worker, /const rawItems = order\?\.order_items/);
  assert.match(worker, /image_urls/);
  assert.match(worker, /message_text/);
});

test("payment submission queues an admin alert and rejection queues one buyer email", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261127003200_payment_lifecycle_notifications.sql", import.meta.url), "utf8");
  assert.match(sql, /PAYMENT_CLAIM_SUBMITTED/);
  assert.match(sql, /'ADMIN'/);
  assert.match(sql, /PAYMENT_VERIFICATION_ISSUE/);
  assert.match(sql, /'BUYER'/);
  assert.match(sql, /'PAYMENT_REJECTED:' \|\| p_submission_id/);
  assert.match(sql, /on conflict do nothing/);
});
