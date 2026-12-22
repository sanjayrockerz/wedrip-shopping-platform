import assert from "node:assert/strict";
import path from "node:path";
import { access } from "node:fs/promises";
import { loadProductMediaManifest } from "./product-media-manifest.mjs";

const root = process.cwd();
const sourceRoot = process.env.WEDRIP_MOCKUPS_DIR ?? "C:/Users/motis/Downloads/wedrip_mockups";
const expectedCounts = { govt: 3, mehandi: 1, "movie-poster": 2, "nimbu-atlas": 1, peace: 3, ring: 2, "vitruvian-natiyam": 1 };
const expectedFabric = {
  "govt/Black": "Fabric/black fabric.png", "govt/Royale Blue": "Fabric/royale blue fabric.png", "govt/Sand Beige": "Fabric/beige fabric.png",
  "mehandi/White": "Fabric/white fabric.png", "movie-poster/Black": "Fabric/black fabric.png", "movie-poster/Bottle Green": "Fabric/bottle green fabric.png",
  "nimbu-atlas/White": "Fabric/white fabric.png", "peace/Black": "Fabric/black fabric.png", "peace/Espresso Brown": "Fabric/brown espresso fabric.png",
  "peace/Maroon": "Fabric/maroon fabric.png", "ring/Black": "Fabric/black fabric.png", "ring/Royale Blue": "Fabric/royale blue fabric.png",
  "vitruvian-natiyam/Black": "Fabric/black fabric.png",
};
const expectedCloseupDirectory = { govt: "Govt", mehandi: "mehandi", "movie-poster": "movie poster", "nimbu-atlas": "nimbu atlas", peace: "Peace", ring: "ring", "vitruvian-natiyam": "vitruvian natiyam" };
{
  const productMediaManifest = await loadProductMediaManifest(root);
  assert.equal(productMediaManifest.length, Object.keys(expectedCounts).length, "manifest product count changed");
  const seenSlugs = new Set();
  const uniqueFronts = new Set();
  const uniqueGraphics = new Set();
  const uniqueFiles = new Set();
  let variantCount = 0;

  for (const product of productMediaManifest) {
    assert.equal(product.colors.length, expectedCounts[product.key], `unexpected colour count for ${product.key}`);
    for (const slug of product.slugs) {
      assert(!seenSlugs.has(slug), `duplicate product slug alias: ${slug}`);
      seenSlugs.add(slug);
    }
    const seenColors = new Set();
    for (const color of product.colors) {
      variantCount += 1;
      assert(!seenColors.has(color.color), `duplicate ${product.key}/${color.color}`);
      seenColors.add(color.color);
      assert.equal(Object.keys(color.sourceFiles).sort().join(","), "fabric,front,graphic", `${product.key}/${color.color} must have exactly three source assets`);
      assert.match(color.front, /^\/product-media\/[a-z0-9/-]+\.png$/);
      assert.match(color.graphic, /^\/product-media\/[a-z0-9/-]+\.jpg$/);
      assert.match(color.fabric, /^\/product-media\/[a-z0-9/-]+\.png$/);
      assert.equal(color.sourceFiles.fabric, expectedFabric[`${product.key}/${color.color}`], `fabric colour mismatch for ${product.key}/${color.color}`);
      assert.equal(color.sourceFiles.graphic.split("/")[1], expectedCloseupDirectory[product.key], `close-up belongs to a different product: ${product.key}/${color.color}`);
      assert(!uniqueFronts.has(color.front), `front image reused across product colours: ${color.front}`);
      assert(!uniqueGraphics.has(color.graphic), `graphic image reused across product colours: ${color.graphic}`);
      uniqueFronts.add(color.front);
      uniqueGraphics.add(color.graphic);
      for (const view of ["front", "graphic", "fabric"]) {
        const source = path.resolve(sourceRoot, color.sourceFiles[view]);
        const destination = path.resolve(root, "public", color[view].slice(1));
        assert(source.startsWith(path.resolve(sourceRoot) + path.sep), `source escaped asset directory: ${source}`);
        assert(destination.startsWith(path.resolve(root, "public") + path.sep), `public asset path escaped: ${destination}`);
        await access(source);
        await access(destination);
        uniqueFiles.add(destination);
      }
      if (color.sourceFiles.front.includes("(optional)")) assert.equal(color.optionalFrontEnabled, true, "optional front must be explicitly enabled");
    }
  }
  assert.equal(variantCount, 13, "expected all 13 requested product/colour variants");
  console.log(JSON.stringify({ valid: true, products: productMediaManifest.length, variants: variantCount, sourceAssets: uniqueFiles.size, optionalAssetsEnabled: 1 }));
}
