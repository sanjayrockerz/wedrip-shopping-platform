import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("wishlist API uses authenticated ownership, idempotent upserts, and no-store responses", async () => {
  const source = await readFile(new URL("../app/api/account/wishlist/route.ts", import.meta.url), "utf8");
  assert.match(source, /getAuthedSupabase/);
  assert.match(source, /onConflict: "user_id"/);
  assert.match(source, /onConflict: "wishlist_id,product_id"/);
  assert.match(source, /Cache-Control.*private, no-store/);
  assert.match(source, /eq\("wishlist_id", id\)/);
});

test("wishlist control prevents duplicate requests and only marks saved after persistence", async () => {
  const source = await readFile(new URL("../components/wishlist-button.tsx", import.meta.url), "utf8");
  assert.match(source, /if \(busy\) return/);
  assert.match(source, /setSaved\(body\.saved === true\)/);
  assert.match(source, /finally \{ setBusy\(false\); \}/);
  assert.match(source, /disabled=\{busy\}/);
});
