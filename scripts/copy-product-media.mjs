import path from "node:path";
import { access, copyFile, mkdir } from "node:fs/promises";
import { loadProductMediaManifest } from "./product-media-manifest.mjs";

const root = process.cwd();
const sourceRoot = process.env.WEDRIP_MOCKUPS_DIR ?? "C:/Users/motis/Downloads/wedrip_mockups";
const productMediaManifest = await loadProductMediaManifest(root);
const copied = new Set();
for (const product of productMediaManifest) {
  for (const color of product.colors) {
    for (const view of ["front", "graphic", "fabric"]) {
      const source = path.resolve(sourceRoot, color.sourceFiles[view]);
      const destination = path.resolve(root, "public", color[view].slice(1));
      if (!source.startsWith(path.resolve(sourceRoot) + path.sep)) throw new Error(`Source path escapes source directory: ${source}`);
      if (!destination.startsWith(path.resolve(root, "public") + path.sep)) throw new Error(`Destination path escapes public directory: ${destination}`);
      if (copied.has(destination)) continue;
      await access(source);
      try { await access(destination); copied.add(destination); continue; } catch {}
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(source, destination);
      copied.add(destination);
    }
  }
}
console.log(`Copied ${copied.size} mapped product media files.`);
