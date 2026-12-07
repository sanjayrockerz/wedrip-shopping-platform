"use client";

import Image from "next/image";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

type ProductGalleryProps = { images: string[]; alt: string };

export function ProductGallery({ images, alt }: ProductGalleryProps) {
  const [active, setActive] = useState(0);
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
    if (!total) return;
    const nearby = [images[(active + 1) % total], images[(active - 1 + total) % total]];
    nearby.forEach((src) => { const image = new window.Image(); image.decoding = "async"; image.src = src; });
  }, [active, images, total]);

  return <div className={`product-gallery${total > 1 ? " has-thumbnails" : ""}`} aria-label={`${alt} gallery`} onPointerDown={(event) => { startX.current = event.clientX; }} onPointerUp={(event) => { if (startX.current === null) return; const distance = event.clientX - startX.current; if (Math.abs(distance) > 40) step(distance < 0 ? 1 : -1); startX.current = null; }} onPointerCancel={() => { startX.current = null; }}>
    <div className="gallery-stage">
      <Image src={images[active]} alt={`${alt}, view ${active + 1} of ${total}`} fill priority={active === 0} loading="eager" fetchPriority="high" sizes="(max-width: 700px) 100vw, 56vw" />
      {total > 1 && <><button type="button" className="gallery-arrow gallery-arrow-left" onClick={() => step(-1)} aria-label="Previous product image"><ChevronLeft size={20} /></button><button type="button" className="gallery-arrow gallery-arrow-right" onClick={() => step(1)} aria-label="Next product image"><ChevronRight size={20} /></button></>}
      <span className="media-count" aria-live="polite">{active + 1} / {total}</span>
    </div>
    {total > 1 && <div className="gallery-thumbnails" role="tablist" aria-label="Choose product image">{images.map((image, index) => <button type="button" role="tab" aria-selected={active === index} className={active === index ? "is-active" : ""} key={image} onClick={() => setActive(index)} aria-label={`View product image ${index + 1}`}><Image src={image} alt="" width={76} height={76} loading="lazy" /></button>)}</div>}
  </div>;
}
