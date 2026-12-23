"use client";

import { useMemo, useState } from "react";
import { ProductCard } from "@/components/product-card";
import type { Product } from "@/lib/products";

type SortOrder = "featured" | "price-asc" | "price-desc" | "collection";

export function CollectionBrowser({ products, heading = "THE OBJECTS" }: { products: Product[]; heading?: string }) {
  const categories = useMemo(() => [...new Set(products.map((product) => product.productType))], [products]);
  const [category, setCategory] = useState("all");
  const [sort, setSort] = useState<SortOrder>("collection");
  const visibleProducts = useMemo(() => {
    const filtered = category === "all" ? [...products] : products.filter((product) => product.productType === category);
    if (sort === "featured") filtered.sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured) || a.displayOrder - b.displayOrder);
    if (sort === "price-asc") filtered.sort((a, b) => a.pricePaise - b.pricePaise || a.displayOrder - b.displayOrder);
    if (sort === "price-desc") filtered.sort((a, b) => b.pricePaise - a.pricePaise || a.displayOrder - b.displayOrder);
    if (sort === "collection") filtered.sort((a, b) => a.displayOrder - b.displayOrder);
    return filtered;
  }, [category, products, sort]);

  return <section className="collection-browser" aria-label={`${heading} product browse`}>
    <div className="collection-toolbar">
      <div className="collection-filters" aria-label="Filter by category">
        <button type="button" className={category === "all" ? "is-active" : ""} aria-pressed={category === "all"} onClick={() => setCategory("all")}>All</button>
        {categories.map((item) => <button type="button" key={item} className={category === item ? "is-active" : ""} aria-pressed={category === item} onClick={() => setCategory(item)}>{item}</button>)}
      </div>
      <label className="collection-sort">Sort
        <select value={sort} onChange={(event) => setSort(event.target.value as SortOrder)}>
          <option value="collection">Collection order</option>
          <option value="featured">Featured</option>
          <option value="price-asc">Price: low to high</option>
          <option value="price-desc">Price: high to low</option>
        </select>
      </label>
    </div>
    <div className="collection-results-line"><p>{heading}</p><span aria-live="polite">{visibleProducts.length} {visibleProducts.length === 1 ? "object" : "objects"}</span>{(category !== "all" || sort !== "collection") && <button type="button" onClick={() => { setCategory("all"); setSort("collection"); }}>Clear filters</button>}</div>
    {visibleProducts.length ? <div className="collection-grid" aria-label={`${heading} products`}>{visibleProducts.map((product, index) => <ProductCard key={product.id} product={product} priority={index < 2} />)}</div> : <p className="catalog-empty">No objects in this category yet.</p>}
  </section>;
}
