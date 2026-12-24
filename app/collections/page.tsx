import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { CollectionBrowser } from "@/components/collection-browser";
import { SiteHeader } from "@/components/site-header";
import { collection, getCatalogProducts, starterProducts } from "@/lib/products";

export const revalidate = 60;
export const metadata = { title: "Collections", description: "Explore WeDrip collections and shop every available object." };

export default async function CollectionsPage() {
  const result = await getCatalogProducts();
  const products = result.products.length ? result.products : starterProducts;

  return <main className="collection-archive">
    <SiteHeader products={products} />
    <section className="archive-intro"><p className="eyebrow">THE ARCHIVE / CURRENT DROPS</p><h1>COLLECT<br /><i>the world.</i></h1><p>Explore the current WeDrip collection and every available object.</p></section>
    <div className="archive-collection-copy"><p>{collection.description}</p><Link href={`/collections/${collection.slug}`}>Explore collection <ArrowRight size={16} aria-hidden="true" /></Link></div>
    <CollectionBrowser products={products} heading="ALL OBJECTS" />
  </main>;
}
