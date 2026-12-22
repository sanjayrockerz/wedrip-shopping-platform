export type ProductMediaView = "front" | "graphic" | "fabric";

export type ProductMediaVariant = {
  color: string;
  front: string;
  graphic: string;
  fabric: string;
  /** Original user supplied paths are retained for the development validator. */
  sourceFiles: Record<ProductMediaView, string>;
  /** The supplied Espresso Brown front is explicitly enabled for the requested mapping. */
  optionalFrontEnabled?: boolean;
};

export type ProductMediaProduct = {
  key: string;
  /** Exact route slugs only. Add aliases here when the catalogue provides a known legacy slug. */
  slugs: readonly string[];
  colors: readonly ProductMediaVariant[];
};

const fabric = {
  black: { path: "/product-media/fabric/black.png", source: "Fabric/black fabric.png" },
  royaleBlue: { path: "/product-media/fabric/royale-blue.png", source: "Fabric/royale blue fabric.png" },
  beige: { path: "/product-media/fabric/beige.png", source: "Fabric/beige fabric.png" },
  white: { path: "/product-media/fabric/white.png", source: "Fabric/white fabric.png" },
  bottleGreen: { path: "/product-media/fabric/bottle-green.png", source: "Fabric/bottle green fabric.png" },
  espressoBrown: { path: "/product-media/fabric/espresso-brown.png", source: "Fabric/brown espresso fabric.png" },
  maroon: { path: "/product-media/fabric/maroon.png", source: "Fabric/maroon fabric.png" },
} as const;

function variant(color: string, front: string, graphic: string, fabricAsset: { path: string; source: string }, frontSource: string, graphicSource: string, optionalFrontEnabled = false): ProductMediaVariant {
  return {
    color,
    front: `/product-media/${front}`,
    graphic: `/product-media/${graphic}`,
    fabric: fabricAsset.path,
    sourceFiles: { front: frontSource, graphic: graphicSource, fabric: fabricAsset.source },
    ...(optionalFrontEnabled ? { optionalFrontEnabled: true } : {}),
  };
}

/** Exact, reviewed product-to-colour gallery mappings. Every gallery is Front, Graphic, Fabric. */
export const productMediaManifest = [
  {
    key: "govt",
    slugs: ["govt"],
    colors: [
      variant("Black", "govt/black/front.png", "govt/black/graphic.jpg", fabric.black, "Front-view/Govt/Black govt.png", "design-closeups/Govt/govt black close up.jpg"),
      variant("Royale Blue", "govt/royale-blue/front.png", "govt/royale-blue/graphic.jpg", fabric.royaleBlue, "Front-view/Govt/Royale blue govt.png", "design-closeups/Govt/govt blue close up.jpg"),
      variant("Sand Beige", "govt/sand-beige/front.png", "govt/sand-beige/graphic.jpg", fabric.beige, "Front-view/Govt/Sand_Beige govt.png", "design-closeups/Govt/govt sand close up.jpg"),
    ],
  },
  {
    key: "mehandi",
    slugs: ["mehandi"],
    colors: [variant("White", "mehandi/white/front.png", "mehandi/white/graphic.jpg", fabric.white, "Front-view/mehandi/White mehandi.png", "design-closeups/mehandi/mehantee close up.jpg")],
  },
  {
    key: "movie-poster",
    slugs: ["movie-poster"],
    colors: [
      variant("Black", "movie-poster/black/front.png", "movie-poster/black/graphic.jpg", fabric.black, "Front-view/movie poster/Black movie poster.png", "design-closeups/movie poster/zahreela black close up.jpg"),
      variant("Bottle Green", "movie-poster/bottle-green/front.png", "movie-poster/bottle-green/graphic.jpg", fabric.bottleGreen, "Front-view/movie poster/bottle green movie poster.png", "design-closeups/movie poster/zahreela green close up.jpg"),
    ],
  },
  {
    key: "nimbu-atlas",
    slugs: ["nimbu-atlas"],
    colors: [variant("White", "nimbu-atlas/white/front.png", "nimbu-atlas/white/graphic.jpg", fabric.white, "Front-view/nimbu atlas/nimbu atlas white (1).png", "design-closeups/nimbu atlas/nimbu atlas close up.jpg")],
  },
  {
    key: "peace",
    slugs: ["peace"],
    colors: [
      variant("Black", "peace/black/front.png", "peace/black/graphic.jpg", fabric.black, "Front-view/Peace/Black peace.png", "design-closeups/Peace/peace black close up.jpg"),
      variant("Espresso Brown", "peace/espresso-brown/front.png", "peace/espresso-brown/graphic.jpg", fabric.espressoBrown, "Front-view/Peace/Espresso_Brown peace (optional).png", "design-closeups/Peace/peace brown close up.jpg", true),
      variant("Maroon", "peace/maroon/front.png", "peace/maroon/graphic.jpg", fabric.maroon, "Front-view/Peace/Maroon peace.png", "design-closeups/Peace/peace maroon close up.jpg"),
    ],
  },
  {
    key: "ring",
    slugs: ["ring"],
    colors: [
      variant("Black", "ring/black/front.png", "ring/black/graphic.jpg", fabric.black, "Front-view/ring/Black ring.png", "design-closeups/ring/ring black close up.jpg"),
      variant("Royale Blue", "ring/royale-blue/front.png", "ring/royale-blue/graphic.jpg", fabric.royaleBlue, "Front-view/ring/Royal_Blue ring.png", "design-closeups/ring/ring blue close up.jpg"),
    ],
  },
  {
    key: "vitruvian-natiyam",
    slugs: ["vitruvian-natiyam"],
    colors: [variant("Black", "vitruvian-natiyam/black/front.png", "vitruvian-natiyam/black/graphic.jpg", fabric.black, "Front-view/vitruvian natiyam/vitruvian natiyam black (1).png", "design-closeups/vitruvian natiyam/vitruvian natiyam close up.jpg")],
  },
] as const satisfies readonly ProductMediaProduct[];

const bySlug = new Map<string, ProductMediaProduct>(productMediaManifest.flatMap((product) => product.slugs.map((slug) => [slug, product] as const)));

export function getProductMedia(slug: string): ProductMediaProduct | undefined {
  return bySlug.get(slug);
}

export function getProductMediaColor(product: ProductMediaProduct | undefined, color: string | null | undefined): ProductMediaVariant | undefined {
  if (!product || !color) return undefined;
  const canonical = color.trim().toLocaleLowerCase("en");
  return product.colors.find((entry) => entry.color.toLocaleLowerCase("en") === canonical);
}

export function getProductMediaImages(product: ProductMediaProduct | undefined, color: string | null | undefined): string[] {
  const selected = getProductMediaColor(product, color) ?? product?.colors[0];
  return selected ? [selected.front, selected.graphic, selected.fabric] : [];
}
