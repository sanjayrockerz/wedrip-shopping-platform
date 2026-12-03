import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("product review migration enforces verified one-per-customer ratings", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261203000200_product_reviews.sql", import.meta.url), "utf8");
  assert.match(sql, /rating integer not null check \(rating between 1 and 5\)/i);
  assert.match(sql, /unique\(product_id, user_id\)/i);
  assert.match(sql, /o\.payment_status = 'PAID'/i);
  assert.match(sql, /submit_product_review/);
  assert.match(sql, /moderation_status = 'PENDING'/i);
  assert.match(sql, /char_length\(v_comment\) > 1000/i);
});

test("review API validates ratings and limits comments server-side", async () => {
  const source = await readFile(new URL("../app/api/products/[id]/reviews/route.ts", import.meta.url), "utf8");
  assert.match(source, /rating < 1 \|\| rating > 5/);
  assert.match(source, /comment\.length > 1000/);
  assert.match(source, /submit_product_review/);
  assert.match(source, /authorization/);
});

test("product review UI supports keyboard-accessible five-star selection and optional comments", async () => {
  const source = await readFile(new URL("../components/product-reviews.tsx", import.meta.url), "utf8");
  assert.match(source, /"radiogroup"/);
  assert.match(source, /role=\"radio\"/);
  assert.match(source, /maxLength=\{1000\}/);
  assert.match(source, /SUBMIT REVIEW/);
});

test("gallery navigation preloads adjacent images and resets for a new product colour", async () => {
  const source = await readFile(new URL("../components/product-gallery.tsx", import.meta.url), "utf8");
  assert.match(source, /decoding = "async"/);
  assert.match(source, /images\.join\("\\|"\)/);
  assert.match(source, /onPointerCancel/);
  assert.match(source, /aria-selected=\{active === index\}/);
});
