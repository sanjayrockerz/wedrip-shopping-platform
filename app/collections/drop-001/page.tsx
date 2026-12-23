import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { CollectionBrowser } from "@/components/collection-browser";
import { SiteHeader } from "@/components/site-header";
import { collection, getCatalogProducts, starterProducts } from "@/lib/products";

export const revalidate = 60;
export const metadata = { title: collection.name, description: collection.description, alternates: { canonical: "/collections/drop-001" } };

export default async function CollectionPage() {
  const result = await getCatalogProducts();
  const products = result.products.length ? result.products : starterProducts;
  return <main className="collection-page">
    <SiteHeader products={products} />
    <header className="collection-page-header">
      <Link href="/collections" className="back-link"><ArrowLeft size={16} aria-hidden="true" /> All collections</Link>
      <p className="eyebrow">{collection.eyebrow} / CURRENT DROP</p>
      <h1>{collection.name}</h1>
      <p className="collection-description">{collection.description}</p>
      <div className="collection-stats"><span>{products.length} objects</span><span>Designed in Chennai, India</span></div>
    </header>
    <CollectionBrowser products={products} heading={collection.name.toUpperCase()} />
  </main>;
}
