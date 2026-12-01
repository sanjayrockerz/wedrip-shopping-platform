"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

type ProductGalleryProps = { images: string[]; alt: string };

export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const [active, setActive] = useState(0);
  const startX = useRef<number | null>(null);
  const total = images.length;
  const go = (next: number) => setActive((next + total) % total);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowLeft") setActive((current) => (current - 1 + total) % total);
      if (event.key === "ArrowRight") setActive((current) => (current + 1) % total);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, total]);

  return <div className="product-gallery" aria-label={`${alt} gallery`} onPointerDown={(event) => { startX.current = event.clientX; }} onPointerUp={(event) => { if (startX.current === null) return; const distance = event.clientX - startX.current; if (Math.abs(distance) > 40) go(active + (distance < 0 ? 1 : -1)); startX.current = null; }}>
    <div className="gallery-stage">
      <Image src={images[active]} alt={`${alt}, view ${active + 1} of ${total}`} fill priority={active === 0} sizes="(max-width: 700px) 100vw, 56vw" />
      {total > 1 && <><button type="button" className="gallery-arrow gallery-arrow-left" onClick={() => go(active - 1)} aria-label="Previous product image"><ChevronLeft size={20} /></button><button type="button" className="gallery-arrow gallery-arrow-right" onClick={() => go(active + 1)} aria-label="Next product image"><ChevronRight size={20} /></button></>}
      <span className="media-count" aria-live="polite">{active + 1} / {total}</span>
    </div>
    {total > 1 && <div className="gallery-thumbnails" role="tablist" aria-label="Choose product image">{images.map((image, index) => <button type="button" role="tab" aria-selected={active === index} className={active === index ? "is-active" : ""} key={image} onClick={() => setActive(index)} aria-label={`View product image ${index + 1}`}><Image src={image} alt="" width={76} height={76} loading="lazy" /></button>)}</div>}
  </div>;
}
