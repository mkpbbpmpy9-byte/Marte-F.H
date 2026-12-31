import React, { useState, useMemo } from 'react';
import type { MediaVariant } from '../types/media';
import { buildResponsiveSources } from '../utils/mediaUrl';

interface PortfolioImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src: string;
  alt: string;
  fallbackSrc?: string;
  variants?: MediaVariant[];
  naturalWidth?: number;
  sizes?: string;
  /** True for hero/above-the-fold images: eager load + high fetchPriority. False/omitted: lazy load. */
  priority?: boolean;
  zoom?: number;
  positionX?: number;
  positionY?: number;
}

export const PortfolioImage: React.FC<PortfolioImageProps> = ({
  src,
  alt,
  fallbackSrc,
  variants,
  naturalWidth,
  sizes = '(max-width: 768px) 100vw, (max-width: 1440px) 50vw, 1200px',
  priority = false,
  zoom = 1,
  positionX = 50,
  positionY = 50,
  className = '',
  style,
  loading,
  decoding,
  fetchPriority,
  ...rest
}) => {
  const [imgSrc, setImgSrc] = useState<string>(src);
  const [hasFailed, setHasFailed] = useState<boolean>(false);

  // If prop src changes (e.g. user replaces image), update state
  React.useEffect(() => {
    setImgSrc(src);
    setHasFailed(false);
  }, [src]);

  const sources = useMemo(
    () => buildResponsiveSources(imgSrc, variants, naturalWidth),
    [imgSrc, variants, naturalWidth]
  );

  const handleError = () => {
    if (/[æøåÆØÅ]/.test(imgSrc)) {
      const asciiFallback = imgSrc
        .replace(/æ/gi, 'ae')
        .replace(/å/gi, 'ae')
        .replace(/ø/gi, 'o');
      if (asciiFallback !== imgSrc) {
        setImgSrc(asciiFallback);
        return;
      }
    }
    if (fallbackSrc && imgSrc !== fallbackSrc) {
      setImgSrc(fallbackSrc);
    } else {
      setHasFailed(true);
    }
  };

  if (hasFailed || !imgSrc) {
    return (
      <div
        className={`flex items-center justify-center bg-[#F2F2F2] text-black/35 text-xs select-none p-4 ${className}`}
        style={style}
        role="img"
        aria-label={alt}
      />
    );
  }

  const effectiveZoom = typeof zoom === 'number' && zoom > 0 ? zoom : 1;
  const effectivePosX = typeof positionX === 'number' ? positionX : 50;
  const effectivePosY = typeof positionY === 'number' ? positionY : 50;

  const combinedStyle: React.CSSProperties = {
    ...style,
    objectPosition: `${effectivePosX}% ${effectivePosY}%`,
    transform: effectiveZoom !== 1 ? `scale(${effectiveZoom})` : style?.transform,
    transformOrigin: `${effectivePosX}% ${effectivePosY}%`,
  };

  const resolvedLoading = loading ?? (priority ? 'eager' : 'lazy');
  const resolvedDecoding = decoding ?? (priority ? 'sync' : 'async');
  const resolvedFetchPriority = fetchPriority ?? (priority ? 'high' : undefined);

  const imgElement = (
    <img
      src={imgSrc}
      srcSet={sources.fallbackSrcSet}
      sizes={sources.fallbackSrcSet || sources.webpSrcSet || sources.avifSrcSet ? sizes : undefined}
      alt={alt}
      loading={resolvedLoading}
      decoding={resolvedDecoding}
      fetchPriority={resolvedFetchPriority}
      referrerPolicy="no-referrer"
      onError={handleError}
      className={className}
      style={combinedStyle}
      {...rest}
    />
  );

  if (sources.avifSrcSet || sources.webpSrcSet) {
    return (
      <picture className="contents">
        {sources.avifSrcSet && (
          <source type="image/avif" srcSet={sources.avifSrcSet} sizes={sizes} />
        )}
        {sources.webpSrcSet && (
          <source type="image/webp" srcSet={sources.webpSrcSet} sizes={sizes} />
        )}
        {imgElement}
      </picture>
    );
  }

  return imgElement;
};
