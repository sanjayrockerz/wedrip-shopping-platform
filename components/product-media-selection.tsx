"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { getProductMedia, getProductMediaColor, type ProductMediaProduct } from "@/lib/product-media";

type ProductMediaSelection = {
  productName: string;
  mediaProduct: ProductMediaProduct | undefined;
  selectedColor: string | null;
  setSelectedColor: (color: string) => void;
  availableColors: string[];
  images: string[];
  labels: readonly ["Front", "Graphic", "Fabric"] | null;
  altFor: (index: number) => string;
};

const ProductMediaContext = createContext<ProductMediaSelection | null>(null);
const views = ["front", "graphic", "fabric"] as const;

export function ProductMediaProvider({ productSlug, productName, fallbackAlt, fallbackImages, availableColors, initialColor, children }: {
  productSlug: string;
  productName: string;
  fallbackAlt: string;
  fallbackImages: string[];
  availableColors: string[];
  initialColor: string | null;
  children: ReactNode;
}) {
  const mediaProduct = getProductMedia(productSlug);
  const allowedColors = useMemo(() => mediaProduct?.colors.filter((entry) => availableColors.some((color) => color.trim().toLocaleLowerCase("en") === entry.color.toLocaleLowerCase("en"))).map((entry) => entry.color) ?? [], [availableColors, mediaProduct]);
  const [selectedColor, setSelectedColorState] = useState(() => {
    const initial = getProductMediaColor(mediaProduct, initialColor)?.color;
    const initialIsAvailable = initial && availableColors.some((color) => color.trim().toLocaleLowerCase("en") === initial.toLocaleLowerCase("en"));
    return (initialIsAvailable ? initial : null) ?? mediaProduct?.colors[0]?.color ?? null;
  });
  const selectedMedia = getProductMediaColor(mediaProduct, selectedColor);
  const images = selectedMedia ? [selectedMedia.front, selectedMedia.graphic, selectedMedia.fabric] : fallbackImages;
  const setSelectedColor = (color: string) => {
    if (getProductMediaColor(mediaProduct, color)) setSelectedColorState(getProductMediaColor(mediaProduct, color)!.color);
  };
  const value: ProductMediaSelection = {
    productName,
    mediaProduct,
    selectedColor,
    setSelectedColor,
    availableColors: allowedColors,
    images,
    labels: selectedMedia ? ["Front", "Graphic", "Fabric"] : null,
    altFor: (index) => selectedMedia ? `${productName}, ${selectedMedia.color} ${views[index]} view` : `${fallbackAlt}, view ${index + 1}`,
  };
  return <ProductMediaContext.Provider value={value}>{children}</ProductMediaContext.Provider>;
}

export function useProductMediaSelection() {
  return useContext(ProductMediaContext);
}
