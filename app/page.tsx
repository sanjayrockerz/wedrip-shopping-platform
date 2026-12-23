import Link from "next/link";
import Image from "next/image";
import { getCatalogProducts, starterProducts } from "@/lib/products";
import { getHomepageFeaturedProducts } from "@/lib/homepage-featured";
import { HomeCatalog } from "@/components/home-catalog";
import { SiteHeader } from "@/components/site-header";

export const revalidate = 60;

export default async function Home() {
  const catalog = await getCatalogProducts();
  const visibleProducts = catalog.products.filter((product) => product.isFeatured);
  const visibleCatalog = catalog.products.length ? catalog.products : starterProducts;
  const homepageFeaturedProducts = getHomepageFeaturedProducts(visibleCatalog);
  return <main className="home-page" id="top"><a className="skip-link" href="#main-content">Skip to content</a><SiteHeader products={visibleCatalog} /><div id="main-content">
    <section className="editorial-hero" aria-labelledby="hero-title"><div className="hero-copy"><h1 id="hero-title"><span>WEAR</span><strong>THE SCENE</strong></h1><p className="hero-description">Curated streetwear essentials —<br className="desktop-only" /> tees, hoodies and everyday objects.</p><Link className="hero-cta" href="/collections">SHOP COLLECTION <span aria-hidden="true">→</span></Link></div><div className="hero-gallery" aria-label="WeDrip editorial campaign"><figure><Image src="/product-media/nimbu-atlas/white/graphic.jpg" alt="WeDrip Nimbu Atlas graphic design close-up" fill priority sizes="(max-width: 1023px) 50vw, 22vw" style={{ objectPosition: "center center" }} /></figure><figure><Image src="/product-media/movie-poster/black/graphic.jpg" alt="WeDrip Zahreela Movie Poster graphic design close-up" fill sizes="(max-width: 1023px) 50vw, 22vw" style={{ objectPosition: "center center" }} /></figure></div></section>
    <HomeCatalog products={visibleCatalog} featuredProducts={homepageFeaturedProducts.length ? homepageFeaturedProducts : visibleProducts} />
    <footer id="about"><Link className="footer-logo" href="#top">WE<span>O</span>DRIP</Link><div className="footer-grid"><p>Contemporary streetwear<br />designed in Chennai, India.</p><p>CHENNAI, INDIA<br /><a href="mailto:we.drip.cma@gmail.com">WE.DRIP.CMA@GMAIL.COM</a></p><nav aria-label="Footer navigation"><a href="#objects">SHOP</a><Link href="/account">ACCOUNT</Link><Link href="/bag">BAG</Link><a href="https://www.instagram.com/wedrip.desi" target="_blank" rel="noreferrer">INSTAGRAM ↗</a></nav></div><small>© 2026 WEDRIP STUDIO — ALL RIGHTS RESERVED</small></footer>
  </div></main>;
}
