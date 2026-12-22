import { readFile } from "node:fs/promises";
import ts from "typescript";

export async function loadProductMediaManifest(root = process.cwd()) {
  const source = await readFile(`${root}/lib/product-media.ts`, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
  const url = `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`;
  return (await import(url)).productMediaManifest;
}
