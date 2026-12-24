"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useProductMediaSelection } from "@/components/product-media-selection";

type ProductGalleryProps = { images: string[]; alt: string };

export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const mediaSelection = useProductMediaSelection();
  const galleryImages = mediaSelection?.images ?? images;
  const labels = galleryImages.map((_, index) => mediaSelection?.labels?.[index] ?? (index === 0 ? "Front" : index === 1 ? "Side" : "Back"));
  const imageAlts = galleryImages.map((_, index) => mediaSelection?.altFor(index) ?? `${alt}, view ${index + 1} of ${galleryImages.length}`);
  return <ProductGalleryView key={galleryImages.join("|")} images={galleryImages} imageAlts={imageAlts} labels={labels} alt={alt} />;
}

function ProductGalleryView({ images, imageAlts, labels, alt }: { images: string[]; imageAlts: string[]; labels: string[]; alt: string }) {
  const [active, setActive] = useState(0);
  const [failedImage, setFailedImage] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const startX = useRef<number | null>(null);
  const total = images.length;
  const step = useCallback((delta: number) => setActive((current) => total ? (current + delta + total) % total : 0), [total]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") step(-1);
      if (event.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  useEffect(() => {
    if (total <= 1 || paused) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => step(1), 3800);
    return () => window.clearInterval(timer);
  }, [total, paused, step]);

  return <div className="product-gallery" aria-label={`${alt} gallery`} onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} onPointerDown={(event) => { startX.current = event.clientX; }} onPointerUp={(event) => { if (startX.current === null) return; const distance = event.clientX - startX.current; if (Math.abs(distance) > 40) step(distance < 0 ? 1 : -1); startX.current = null; }} onPointerCancel={() => { startX.current = null; }}>
    <div className="gallery-stage">
      <div className="gallery-track" style={{ transform: `translate3d(-${active * 100}%, 0, 0)` }}>
        {images.map((image, index) => <div className="gallery-slide" key={image} aria-hidden={active !== index}>{failedImage === image ? <div className="gallery-image-error" role="alert"><strong>IMAGE UNAVAILABLE</strong><span>We could not load this view.</span><button type="button" onClick={() => setFailedImage(null)}>RETRY IMAGE</button></div> : <Image className="gallery-main-image" src={image} alt={imageAlts[index]} fill priority={index === 0} loading={index === 0 ? "eager" : "lazy"} fetchPriority={index === 0 ? "high" : "auto"} sizes="(max-width: 700px) 100vw, (max-width: 1200px) 55vw, 640px" onError={() => setFailedImage(image)} onLoad={() => setFailedImage(null)} />}</div>)}
      </div>
      {total > 1 && <><button type="button" className="gallery-arrow gallery-arrow-left" onClick={() => step(-1)} aria-label="Previous product image"><ChevronLeft size={20} /></button><button type="button" className="gallery-arrow gallery-arrow-right" onClick={() => step(1)} aria-label="Next product image"><ChevronRight size={20} /></button></>}
      <span className="media-count" aria-live="polite">{active + 1} / {total}</span>
    </div>
    {total > 1 && <div className="gallery-thumbnails" role="tablist" aria-label="Choose product image">{images.map((image, index) => { const label = labels[index]; return <button type="button" role="tab" aria-selected={active === index} className={active === index ? "is-active" : ""} key={image} onClick={() => { setFailedImage(null); setActive(index); }} aria-label={`View ${label} product image`}><span className="gallery-thumb-media"><Image src={image} alt="" fill sizes="120px" /></span><span className="gallery-thumb-label">{label}</span></button>; })}</div>}
  </div>;
}
