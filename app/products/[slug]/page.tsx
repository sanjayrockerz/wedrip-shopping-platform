import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Truck } from "lucide-react";
import { formatPrice, getCatalogProducts, getFeaturedProducts, getProductBySlug, getProductGallery, getProductVariants, starterProducts } from "@/lib/products";
import { AddToBag } from "@/components/bag-actions";
import { ProductGallery } from "@/components/product-gallery";
import { SiteHeader } from "@/components/site-header";
import { WishlistButton } from "@/components/wishlist-button";
import { ShareButton } from "@/components/share-button";
import { ProductReviews } from "@/components/product-reviews";
import { ProductMediaProvider } from "@/components/product-media-selection";
import { getProductMedia } from "@/lib/product-media";

export async function generateStaticParams() { const { products } = await getFeaturedProducts(); return products.map((product) => ({ slug: product.slug })); }
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> { const product = await getProductBySlug((await params).slug); return product ? { title: product.name, description: product.description ?? product.shortDescription ?? undefined, alternates: { canonical: `/products/${product.slug}` } } : {}; }

export default async function ProductPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ color?: string }> }) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const product = await getProductBySlug(slug);
  if (!product) notFound();
  const [variants, catalog] = await Promise.all([getProductVariants(product.id), getCatalogProducts()]);
  const mediaProduct = getProductMedia(product.slug);
  if (process.env.NODE_ENV === "development" && !mediaProduct) console.warn(`[WeDrip product media] No explicit gallery manifest for product slug "${product.slug}". Keeping its existing product-owned images.`);
  const headerProducts = catalog.products.length ? catalog.products : starterProducts;
  const hasStockData = variants.some((variant) => variant.stock_quantity !== null);
  const availableColors = [...new Set(variants.map((variant) => variant.color).filter((color): color is string => Boolean(color)))];
  const requestedColor = mediaProduct?.colors.find((entry) => entry.color.toLocaleLowerCase("en") === query.color?.trim().toLocaleLowerCase("en"))?.color;
  const initialColor = requestedColor && availableColors.some((color) => color.toLocaleLowerCase("en") === requestedColor.toLocaleLowerCase("en")) ? requestedColor : variants.find((variant) => variant.color)?.color ?? null;
  const summary = product.shortDescription ?? product.description;
  return <main className="detail-page">
    <SiteHeader products={headerProducts} />
    <nav className="detail-breadcrumb" aria-label="Breadcrumb"><Link href="/shop"><ArrowLeft size={16} /> {product.productType}</Link><span aria-hidden="true">/</span><span>{product.name}</span></nav>
    <ProductMediaProvider productSlug={product.slug} productName={product.name} fallbackAlt={product.imageAlt} fallbackImages={getProductGallery(product)} availableColors={availableColors} initialColor={initialColor}>
    <div className="detail-layout">
      <div className={`detail-media ${product.visualTone ?? ""}`}><ProductGallery key={getProductGallery(product).join("|")} images={getProductGallery(product)} alt={product.imageAlt} /></div>
      <section className="detail-copy" aria-labelledby="product-title">
        <div className="detail-summary"><p className="eyebrow">DROP 001 / {product.productType}</p><h1 id="product-title">{product.name}</h1><p className="detail-price">{formatPrice(product.pricePaise)}</p>{summary && <p className="detail-lede">{summary}</p>}</div>
        <div className="detail-purchase">
          {variants.length > 0 && <p className="availability" role="status">{hasStockData ? (variants.some((variant) => (variant.stock_quantity ?? 0) > 0) ? "IN STOCK" : "CURRENTLY UNAVAILABLE") : "Availability will be confirmed before order processing."}</p>}
          <AddToBag product={product} variants={variants} />
          <div className="product-secondary"><WishlistButton productId={product.id} /><ShareButton title={product.name} /></div>
        </div>
        <ProductReviews productId={product.id} returnPath={`/products/${product.slug}`} />
        <div className="detail-trust"><span><Check size={15} /> AUTHENTIC WE DRIP OBJECT</span><span><Truck size={15} /> SHIPPING CALCULATED AT CHECKOUT</span></div>
        <div className="detail-accordions">
          <details open><summary>DESCRIPTION</summary><p>{product.description ?? product.shortDescription}</p></details>
          <details><summary>MATERIAL / WEIGHT</summary><p>{product.material ?? "Material details will be confirmed for this object."}{product.gsm ? ` · ${product.gsm} GSM` : ""}</p></details>
          <details><summary>SHIPPING / RETURNS</summary><p>Each order is checked before dispatch. Delivery details and return support are confirmed after checkout.</p></details>
        </div>
      </section>
    </div>
    </ProductMediaProvider>
  </main>;
}
