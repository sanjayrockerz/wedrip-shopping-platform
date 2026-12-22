import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { loadProductMediaManifest } from "../scripts/product-media-manifest.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const manifest = await loadProductMediaManifest(root);

test("all 13 product colours have a deterministic front, graphic and fabric gallery", async () => {
  assert.equal(manifest.reduce((count, product) => count + product.colors.length, 0), 13);
  for (const product of manifest) for (const variant of product.colors) {
    assert.deepEqual(Object.keys(variant.sourceFiles).sort(), ["fabric", "front", "graphic"]);
    const images = [variant.front, variant.graphic, variant.fabric];
    assert(variant.front.endsWith("/front.png"));
    assert(variant.graphic.endsWith("/graphic.jpg"));
    assert(variant.fabric.startsWith("/product-media/fabric/") && variant.fabric.endsWith(".png"));
    for (const url of images) {
      assert.match(url, /^\/product-media\/[a-z0-9/-]+\.(png|jpg)$/);
      await access(path.join(root, "public", url.slice(1)));
    }
    assert.notEqual(variant.front, variant.graphic);
    assert.notEqual(variant.graphic, variant.fabric);
  }
});

test("the optional Espresso Brown front is explicitly enabled", () => {
  const peaceBrown = manifest.find((product) => product.key === "peace")?.colors.find((variant) => variant.color === "Espresso Brown");
  assert.equal(peaceBrown?.optionalFrontEnabled, true);
  assert.match(peaceBrown?.sourceFiles.front ?? "", /\(optional\)\.png$/);
});
