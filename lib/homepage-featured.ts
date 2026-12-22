import type { Product } from "@/lib/products";

/** Homepage edit: keep Nimbu Atlas and Movie Poster, replacing Govt and Peace. */
export const homepageFeaturedSlugs = [
  "nimbu-atlas",
  "vitruvian-natiyam",
  "movie-poster",
  "mehandi",
] as const;

export function getHomepageFeaturedProducts(products: readonly Product[]): Product[] {
  const productsBySlug = new Map(products.map((product) => [product.slug, product]));
  return homepageFeaturedSlugs.flatMap((slug) => {
    const product = productsBySlug.get(slug);
    return product ? [product] : [];
  });
}
