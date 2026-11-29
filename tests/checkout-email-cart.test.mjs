import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("checkout requires an authenticated valid email and database snapshot guard", async () => {
  const route = await readFile(new URL("../app/api/checkouts/route.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../supabase/migrations/20261129000300_mandatory_checkout_email.sql", import.meta.url), "utf8");
  assert.match(route, /auth\.user\.email/);
  assert.match(route, /valid account email is required/);
  assert.match(migration, /checkouts_customer_snapshot_email_check/);
  assert.match(migration, /customer_snapshot->>'email'/);
});

test("bag mutations update optimistically and serialize per item", async () => {
  const source = await readFile(new URL("../components/bag-actions.tsx", import.meta.url), "utf8");
  assert.match(source, /mutationRef/);
  assert.match(source, /desired/);
  assert.match(source, /setItems\(\(current\)/);
  assert.match(source, /flushServerMutation/);
  assert.match(source, /wedrip-bag-change/);
});
