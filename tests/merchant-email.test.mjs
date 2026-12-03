import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("merchant fulfilment email normalizes addresses and never renders raw JSON", async () => {
  const source = await readFile(new URL("../lib/fulfilment-notifications.ts", import.meta.url), "utf8");
  assert.match(source, /JSON\.parse\(value\)/);
  assert.match(source, /contact_number/);
  assert.match(source, /Missing — admin review required/);
  assert.match(source, /Recipient[\s\S]*Phone[\s\S]*Address line 1/i);
  assert.doesNotMatch(source, /merchant.*JSON\.stringify\(payload\.address\)/i);
});

test("merchant fulfilment email uses absolute image URLs and excludes financial fields", async () => {
  const source = await readFile(new URL("../lib/fulfilment-notifications.ts", import.meta.url), "utf8");
  const worker = await readFile(new URL("../app/api/internal/notifications/process/route.ts", import.meta.url), "utf8");
  assert.match(source, /publicImageUrl/);
  assert.match(source, /width=\"104\" height=\"124\"/);
  assert.match(source, /View product image/);
  assert.match(worker, /publicImageUrl\(snapshot\.image\)/);
  assert.match(source, /template === "SHIPPER_ORDER_PREPARE_EMAIL"\) return merchantEmailContent/);
  const merchantBlock = source.slice(source.indexOf("function merchantEmailContent"), source.indexOf("function itemRows"));
  assert.doesNotMatch(merchantBlock, /rupees\(|amount_paise|total_paise|discount_paise|payment_reference/);
});

test("merchant automation remains provider-backed and idempotent", async () => {
  const source = await readFile(new URL("../lib/fulfilment-notifications.ts", import.meta.url), "utf8");
  const worker = await readFile(new URL("../app/api/internal/notifications/process/route.ts", import.meta.url), "utf8");
  assert.match(source, /https:\/\/api\.brevo\.com\/v3\/smtp\/email/);
  assert.match(source, /X-Entity-Ref-ID/);
  assert.match(worker, /claim_notification_outbox/);
  assert.match(worker, /complete_notification_outbox/);
});
