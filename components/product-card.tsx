"use client";

import { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { Product } from "@/lib/products";
import { formatPrice } from "@/lib/format";

export const getProductHref = (product: Pick<Product, "slug">) => `/products/${product.slug}`;

export function ProductCard({ product, priority = false, featured = false }: { product: Product; priority?: boolean; featured?: boolean }) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const displayName = product.name.replace(/^.*\s\/\s(?=heavy tee$)/i, "");
  const colorVariants = useMemo(() => (product.colorVariants ?? []).filter((variant) => variant.color && variant.imageUrl && variant.available), [product.colorVariants]);
  const selectedVariant = colorVariants.find((variant) => variant.id === selectedVariantId) ?? colorVariants[0];
  const imageUrl = selectedVariant?.imageUrl ?? product.primaryImageUrl;
  const productHref = selectedVariant ? `${getProductHref(product)}?variant=${encodeURIComponent(selectedVariant.id)}` : getProductHref(product);
  return <article className={`catalog-card${featured ? " catalog-card-featured" : ""}`}>
    <div className="catalog-media-wrap"><Link className={`catalog-media ${product.visualTone ?? ""}`} href={productHref} aria-label={`View ${product.name}${selectedVariant ? ` in ${selectedVariant.color}` : ""}`}>
      <Image src={imageUrl} alt={product.imageAlt} fill priority={priority} loading={priority ? undefined : "lazy"} sizes="(max-width: 359px) 100vw, (max-width: 899px) 50vw, (max-width: 1199px) 33vw, 25vw" style={{ objectFit: product.visualTone === "mug" || product.visualTone === "bottle" ? "contain" : "cover", objectPosition: "center top" }} />
      <span className="catalog-index">{String(product.displayOrder).padStart(3, "0")} / {product.productType}</span>
    </Link>{colorVariants.length > 1 && <div className="product-color-swatches" aria-label={`Available colours for ${product.name}`}>{colorVariants.map((variant) => <button key={variant.id} type="button" className={variant.id === selectedVariant?.id ? "is-selected" : ""} style={{ backgroundColor: variant.color }} title={variant.color} aria-label={`Preview ${product.name} in ${variant.color}`} aria-pressed={variant.id === selectedVariant?.id} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setSelectedVariantId(variant.id); }} onPointerEnter={() => { const image = new window.Image(); image.src = variant.imageUrl; }} />)}</div>}<div className="quick-sizes" aria-label={`Available sizes for ${product.name}`}><span>AVAILABLE SIZES</span><div>{["S", "M", "L", "XL"].map((size) => <b key={size}>{size}</b>)}</div></div></div>
    <div className="catalog-meta"><div className="catalog-info"><p className="catalog-category">{product.productType}</p><h3>{displayName}</h3></div><strong>{formatPrice(product.pricePaise)}</strong></div>
  </article>;
}
