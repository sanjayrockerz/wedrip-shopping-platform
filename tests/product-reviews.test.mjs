import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("product review migration allows authenticated one-per-product reviews and immediate publication", async () => {
  const sql = await readFile(new URL("../supabase/migrations/20261203000400_open_product_reviews.sql", import.meta.url), "utf8");
  assert.match(sql, /on conflict \(product_id, user_id\) do update/i);
  assert.match(sql, /values \(p_product_id, v_user, p_rating, v_comment, 'APPROVED'\)/i);
  assert.doesNotMatch(sql, /payment_status\s*=\s*'PAID'/i);
  assert.doesNotMatch(sql, /confirmed purchase is required/i);
});

test("review API validates ratings, returns schema failures, and disables cache", async () => {
  const source = await readFile(new URL("../app/api/products/[id]/reviews/route.ts", import.meta.url), "utf8");
  assert.match(source, /rating < 1 \|\| rating > 5/);
  assert.match(source, /comment\.length > 1000/);
  assert.match(source, /submit_product_review/);
  assert.match(source, /Cache-Control.*no-store/);
  assert.match(source, /status: 503/);
});

test("product review UI supports keyboard-accessible stars, optional comments, and terminating submission state", async () => {
  const source = await readFile(new URL("../components/product-reviews.tsx", import.meta.url), "utf8");
  assert.match(source, /"radiogroup"/);
  assert.match(source, /role="radio"/);
  assert.match(source, /onKeyDown=\{\(event\) => move\(event, star\)\}/);
  assert.match(source, /event\.key === "ArrowRight"/);
  assert.match(source, /className="review-rating-fieldset"/);
  assert.match(source, /maxLength=\{1000\}/);
  assert.match(source, /finally \{ setBusy\(false\); \}/);
  assert.match(source, /Write a Review/);
  assert.match(source, /setSignedIn\(Boolean\(session\)\)/);
  assert.doesNotMatch(source, /Verified purchase required/);
});

test("product detail keeps the complete gallery sticky on desktop and disables it on mobile", async () => {
  const styles = await readFile(new URL("../app/globals.css", import.meta.url), "utf8");
  assert.match(styles, /@media \(min-width: 701px\)\s*\{\s*\.detail-layout \{ overflow: visible; \}\s*\.detail-media, \.detail-media\.blue \{ position: sticky; top: 16px/);
  assert.match(styles, /@media \(max-width: 700px\) \{\s*\.detail-media, \.detail-media\.blue \{ position: relative; top: auto/);
  assert.match(styles, /prefers-reduced-motion: reduce/);
  assert.match(styles, /@keyframes review-star-select/);
  assert.match(styles, /rating-stars\.is-interactive button:hover[\s\S]*?transform: scale\(1\.06\)/);
});

test("gallery loads the front view first and resets for a new product colour", async () => {
  const source = await readFile(new URL("../components/product-gallery.tsx", import.meta.url), "utf8");
  assert.match(source, /priority=\{index === 0\} loading=\{index === 0 \? "eager" : "lazy"\}/);
  assert.match(source, /key=\{galleryImages\.join\("\|"\)\}/);
  assert.doesNotMatch(source, /new window\.Image\(\)/);
  assert.match(source, /onPointerCancel/);
  assert.match(source, /aria-selected=\{active === index\}/);
  assert.match(source, /setActive\(\(current\) =>/);
  assert.match(source, /onClick=\{\(\) => step\(1\)\}/);
});

test("public product data is bounded and request-deduplicated", async () => {
  const server = await readFile(new URL("../lib/supabase/server.ts", import.meta.url), "utf8");
  const products = await readFile(new URL("../lib/products.ts", import.meta.url), "utf8");
  assert.match(server, /AbortSignal\.timeout\(8000\)/);
  assert.match(products, /cache\(/);
  assert.match(products, /getProductBySlugCached/);
});
