"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { Product } from "@/lib/products";
import { formatPrice } from "@/lib/format";
import { getProductMedia } from "@/lib/product-media";

export const getProductHref = (product: Pick<Product, "slug">) => `/products/${product.slug}`;
const swatchColor = (color: string) => ({ black: "#171717", white: "#fffdf8", "royale blue": "#2446d8", "bottle green": "#174f3b", "sand beige": "#c8ad83", "espresso brown": "#4b332a", maroon: "#7e2438" }[color.trim().toLocaleLowerCase("en")] ?? color);

export function ProductCard({ product, priority = false, featured = false }: { product: Product; priority?: boolean; featured?: boolean }) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [hoveredVariantId, setHoveredVariantId] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const displayName = product.name.replace(/^.*\s\/\s(?=heavy tee$)/i, "");
  const mediaProduct = getProductMedia(product.slug);
  const colorVariants = useMemo(() => {
    const catalogColors = product.colorVariants?.filter((variant) => variant.available).map((variant) => variant.color.toLocaleLowerCase("en"));
    const mapped = mediaProduct?.colors.filter((variant) => !catalogColors?.length || catalogColors.includes(variant.color.toLocaleLowerCase("en"))).map((variant) => ({ id: `media:${product.slug}:${variant.color}`, color: variant.color, imageUrl: variant.front, available: true })) ?? [];
    const source = mediaProduct ? mapped : product.colorVariants ?? [];
    return source.filter((variant) => variant.color && variant.imageUrl && variant.available);
  }, [mediaProduct, product.colorVariants, product.slug]);
  const selectedVariant = colorVariants.find((variant) => variant.id === selectedVariantId);
  const previewVariant = colorVariants.find((variant) => variant.id === hoveredVariantId) ?? selectedVariant;
  const activeColorMedia = useMemo(() => {
    if (!mediaProduct) return null;
    if (previewVariant) {
      return mediaProduct.colors.find((c) => c.color.toLocaleLowerCase("en") === previewVariant.color.toLocaleLowerCase("en")) ?? null;
    }
    return mediaProduct.colors.find((c) => c.front === product.primaryImageUrl) ?? mediaProduct.colors[0] ?? null;
  }, [mediaProduct, previewVariant, product.primaryImageUrl]);
  const carouselImages = useMemo(() => {
    const list = activeColorMedia
      ? [activeColorMedia.front, activeColorMedia.graphic, activeColorMedia.fabric]
      : [previewVariant?.imageUrl ?? product.primaryImageUrl];
    return [...new Set(list.filter(Boolean))];
  }, [activeColorMedia, previewVariant?.imageUrl, product.primaryImageUrl]);

  useEffect(() => {
    if (carouselImages.length <= 1 || paused || hoveredVariantId) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      setSlideIndex((current) => (current + 1) % carouselImages.length);
    }, 3600);
    return () => window.clearInterval(timer);
  }, [carouselImages.length, paused, hoveredVariantId]);

  const imageUrl = hoveredVariantId
    ? (previewVariant?.imageUrl ?? product.primaryImageUrl)
    : (carouselImages[slideIndex % carouselImages.length] ?? product.primaryImageUrl);
  const productHref = selectedVariant ? `${getProductHref(product)}?${selectedVariant.id.startsWith("media:") ? `color=${encodeURIComponent(selectedVariant.color)}` : `variant=${encodeURIComponent(selectedVariant.id)}`}` : getProductHref(product);
  return <article className={`catalog-card${featured ? " catalog-card-featured" : ""}`} onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
    <div className="catalog-media-wrap"><Link className={`catalog-media ${product.visualTone ?? ""}`} href={productHref} aria-label={`View ${product.name}${selectedVariant ? ` in ${selectedVariant.color}` : ""}`}>
      <Image src={imageUrl} alt={product.imageAlt} fill priority={priority} loading={priority ? undefined : "lazy"} sizes="(max-width: 359px) 100vw, (max-width: 899px) 50vw, (max-width: 1199px) 33vw, 25vw" style={{ objectFit: "contain", objectPosition: "center" }} />
      <span className="catalog-index">{String(product.displayOrder).padStart(3, "0")} / {product.productType}</span>
    </Link>{colorVariants.length > 0 && <div className="product-color-swatches" aria-label={`Available colours for ${product.name}`}>{colorVariants.map((variant) => <button key={variant.id} type="button" className={variant.id === selectedVariant?.id ? "is-selected" : ""} style={{ backgroundColor: swatchColor(variant.color) }} title={variant.color} aria-label={`Preview ${product.name} in ${variant.color}`} aria-pressed={variant.id === selectedVariant?.id} onClick={(event) => { event.preventDefault(); event.stopPropagation(); setSelectedVariantId(variant.id); setSlideIndex(0); }} onPointerEnter={() => { setHoveredVariantId(variant.id); const image = new window.Image(); image.src = variant.imageUrl; }} onPointerLeave={() => setHoveredVariantId(null)} onFocus={() => setHoveredVariantId(variant.id)} onBlur={() => setHoveredVariantId(null)} />)}</div>}<div className="quick-sizes" aria-label={`Available sizes for ${product.name}`}><span>AVAILABLE SIZES</span><div>{["S", "M", "L", "XL"].map((size) => <b key={size}>{size}</b>)}</div></div></div>
    <div className="catalog-meta"><div className="catalog-info"><p className="catalog-category">{product.productType}</p><h3>{displayName}</h3></div><strong>{formatPrice(product.pricePaise)}</strong></div>
  </article>;
}
