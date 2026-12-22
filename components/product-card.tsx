"use client";

import { useEffect, useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import type { Product } from "@/lib/products";
import { formatPrice } from "@/lib/format";
import { getProductMedia } from "@/lib/product-media";

export const getProductHref = (product: Pick<Product, "slug">) => `/products/${product.slug}`;
export function getNextColorVariantId(variants: readonly { id: string }[], currentId: string | null): string | null {
  if (variants.length < 2) return null;
  const currentIndex = variants.findIndex((variant) => variant.id === currentId);
  return variants[(currentIndex + 1 + variants.length) % variants.length]?.id ?? null;
}
const swatchColor = (color: string) => ({ black: "#171717", white: "#fffdf8", "royale blue": "#2446d8", "bottle green": "#174f3b", "sand beige": "#c8ad83", "espresso brown": "#4b332a", maroon: "#7e2438" }[color.trim().toLocaleLowerCase("en")] ?? color);

export function ProductCard({ product, priority = false, featured = false }: { product: Product; priority?: boolean; featured?: boolean }) {
  const [selectedVariantId, setSelectedVariantId] = useState<string | null>(null);
  const [hoveredVariantId, setHoveredVariantId] = useState<string | null>(null);
  const [failedImageUrl, setFailedImageUrl] = useState<string | null>(null);
  const [cardHovered, setCardHovered] = useState(false);
  const [swatchHovered, setSwatchHovered] = useState(false);
  const [swatchSelectionLocked, setSwatchSelectionLocked] = useState(false);
  const displayName = product.name.replace(/^.*\s\/\s(?=heavy tee$)/i, "");
  const mediaProduct = getProductMedia(product.slug);
  const colorVariants = useMemo(() => {
    const catalogColors = product.colorVariants?.filter((variant) => variant.available).map((variant) => variant.color.toLocaleLowerCase("en"));
    const mapped = mediaProduct?.colors.filter((variant) => !catalogColors?.length || catalogColors.includes(variant.color.toLocaleLowerCase("en"))).map((variant) => ({ id: `media:${product.slug}:${variant.color}`, color: variant.color, imageUrl: variant.front, available: true })) ?? [];
    const source = mediaProduct ? mapped : product.colorVariants ?? [];
    return source.filter((variant) => variant.color && variant.imageUrl && variant.available);
  }, [mediaProduct, product.colorVariants, product.slug]);

  const hasMultipleColors = colorVariants.length > 1;
  const defaultVariant = colorVariants.find((variant) => variant.imageUrl === product.primaryImageUrl) ?? null;
  const selectedVariant = colorVariants.find((variant) => variant.id === selectedVariantId) ?? defaultVariant;
  const previewVariant = colorVariants.find((variant) => variant.id === hoveredVariantId) ?? selectedVariant;
  const candidateUrl = previewVariant?.imageUrl ?? product.primaryImageUrl;
  const imageUrl = failedImageUrl === candidateUrl ? product.primaryImageUrl : candidateUrl;
  const activeSwatchId = previewVariant?.id ?? null;

  useEffect(() => {
    if (!cardHovered || !hasMultipleColors || swatchHovered || swatchSelectionLocked) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => {
      const nextVariantId = getNextColorVariantId(colorVariants, hoveredVariantId ?? selectedVariant?.id ?? null);
      if (nextVariantId) {
        setFailedImageUrl(null);
        setHoveredVariantId(nextVariantId);
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [cardHovered, colorVariants, hasMultipleColors, hoveredVariantId, selectedVariant?.id, swatchHovered, swatchSelectionLocked]);

  const handleCardEnter = (event: React.PointerEvent<HTMLElement>) => {
    if (!hasMultipleColors || event.pointerType !== "mouse") return;
    setCardHovered(true);
    const nextVariantId = getNextColorVariantId(colorVariants, selectedVariant?.id ?? null);
    const nextVariant = colorVariants.find((variant) => variant.id === nextVariantId);
    if (nextVariant) {
      const preload = new window.Image();
      preload.src = nextVariant.imageUrl;
      setFailedImageUrl(null);
      setHoveredVariantId(nextVariant.id);
    }
  };

  const handleCardLeave = () => {
    setCardHovered(false);
    setSwatchHovered(false);
    setSwatchSelectionLocked(false);
    setHoveredVariantId(null);
    setFailedImageUrl(null);
  };

  const productHref = selectedVariantId && selectedVariant ? `${getProductHref(product)}?${selectedVariant.id.startsWith("media:") ? `color=${encodeURIComponent(selectedVariant.color)}` : `variant=${encodeURIComponent(selectedVariant.id)}`}` : getProductHref(product);

  return <article className={`catalog-card${featured ? " catalog-card-featured" : ""}${selectedVariantId ? " has-color-selection" : ""}`} onPointerEnter={handleCardEnter} onPointerLeave={handleCardLeave}>
    <div className="catalog-media-wrap">
      <Link className={`catalog-media ${product.visualTone ?? ""}`} href={productHref} aria-label={`View ${product.name}${selectedVariant ? ` in ${selectedVariant.color}` : ""}`}>
        <Image key={imageUrl} src={imageUrl} alt={`${product.imageAlt}${previewVariant ? ` — ${previewVariant.color}` : ""}`} fill priority={priority} loading={priority ? undefined : "lazy"} sizes="(max-width: 359px) 100vw, (max-width: 899px) 50vw, (max-width: 1199px) 33vw, 25vw" style={{ objectFit: "contain", objectPosition: "center" }} onError={() => setFailedImageUrl(candidateUrl)} />
        <span className="catalog-index">{String(product.displayOrder).padStart(3, "0")} / {product.productType}</span>
      </Link>
      {hasMultipleColors && <div className="product-color-swatches" aria-label={`Available colours for ${product.name}`}>
        {colorVariants.map((variant) => {
          const isSelected = variant.id === selectedVariant?.id;
          const isPreviewed = variant.id === activeSwatchId;
          return <button
            key={variant.id}
            type="button"
            className={`${isSelected ? "is-selected" : ""}${isPreviewed ? " is-previewed" : ""}`.trim()}
            style={{ backgroundColor: swatchColor(variant.color) }}
            title={variant.color}
            aria-label={`Preview ${product.name} in ${variant.color}`}
            aria-pressed={isSelected}
            onClick={(event) => { event.preventDefault(); event.stopPropagation(); setFailedImageUrl(null); setSelectedVariantId(variant.id); setHoveredVariantId(variant.id); setSwatchSelectionLocked(true); }}
            onPointerEnter={(event) => { if (event.pointerType === "mouse") { setSwatchHovered(true); setFailedImageUrl(null); setHoveredVariantId(variant.id); } }}
            onPointerLeave={(event) => { if (event.pointerType === "mouse") setSwatchHovered(false); }}
            onFocus={() => { setSwatchHovered(true); setFailedImageUrl(null); setHoveredVariantId(variant.id); }}
            onBlur={() => { setSwatchHovered(false); if (!swatchSelectionLocked) setHoveredVariantId(null); }}
          />;
        })}
      </div>}
      <div className="quick-sizes" aria-label={`Available sizes for ${product.name}`}><span>AVAILABLE SIZES</span><div>{["S", "M", "L", "XL"].map((size) => <b key={size}>{size}</b>)}</div></div>
    </div>
    <div className="catalog-meta"><div className="catalog-info"><p className="catalog-category">{product.productType}</p><h3>{displayName}</h3></div><strong>{formatPrice(product.pricePaise)}</strong></div>
  </article>;
}
