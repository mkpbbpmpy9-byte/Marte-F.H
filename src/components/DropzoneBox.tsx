import React from 'react';
import { PortfolioImage } from './PortfolioImage';
import { useEditor } from '../context/EditorContext';
import { useMediaLibrary } from '../context/MediaLibraryContext';
import { Sliders } from 'lucide-react';
import type { ImageDisplaySettings, MediaVariant } from '../types/media';
import { parseCssAspectRatio } from '../utils/mediaUrl';

interface DropzoneBoxProps {
  imageSrc?: string;
  alt?: string;
  label?: string;
  aspectClass?: string;
  backgroundColor?: string;
  zoom?: number;
  positionX?: number;
  positionY?: number;
  objectFit?: 'cover' | 'contain';
  isLightText?: boolean;
  padding?: string;
  mediaId?: string;
  variants?: MediaVariant[];
  displaySettings?: ImageDisplaySettings;
  sizes?: string;
  /** True for hero/above-the-fold images so they load eagerly with high fetchPriority. */
  priority?: boolean;
  onImageDrop?: (url: string) => void;
  onClickEdit?: () => void;
  className?: string;
  imgStyle?: React.CSSProperties;
  children?: React.ReactNode;
}

/**
 * Clean Image Frame Component
 * Preserves existing layout exactly when displaySettings are unset.
 * Applies responsive AVIF/WebP srcset, non-destructive crop/focal point, custom/original aspect ratio,
 * alignment, width/height, spacing, and optional caption when configured in ImageEditModal.
 */
export const DropzoneBox: React.FC<DropzoneBoxProps> = ({
  imageSrc,
  alt = '',
  aspectClass = 'aspect-video',
  backgroundColor = '#F5F5F5',
  zoom = 1,
  positionX = 50,
  positionY = 50,
  objectFit = 'contain',
  padding,
  mediaId,
  variants,
  displaySettings,
  sizes,
  priority = false,
  onClickEdit,
  className = '',
  imgStyle,
  children,
}) => {
  const { isAllowedToEdit } = useEditor();
  const { findAssetById, findAssetByUrl } = useMediaLibrary();

  // Resolve responsive variants directly from placement metadata or Media Library lookup
  const linkedAsset = findAssetById(mediaId || displaySettings?.mediaId) || findAssetByUrl(imageSrc);
  const resolvedVariants = variants || displaySettings?.variants || linkedAsset?.variants;
  const resolvedNaturalWidth = displaySettings?.naturalWidth || linkedAsset?.width;
  const resolvedNaturalHeight = displaySettings?.naturalHeight || linkedAsset?.height;

  const effectiveFit = displaySettings?.objectFit || objectFit;
  const effectiveZoom = displaySettings?.zoom ?? zoom;
  const effectivePosX = displaySettings?.positionX ?? positionX;
  const effectivePosY = displaySettings?.positionY ?? positionY;

  // Aspect ratio override (default preserves existing Tailwind aspectClass verbatim)
  const aspectMode = displaySettings?.aspectMode || 'default';
  let aspectOverrideCss: string | undefined;
  if (aspectMode === 'original' && resolvedNaturalWidth && resolvedNaturalHeight) {
    aspectOverrideCss = `${resolvedNaturalWidth} / ${resolvedNaturalHeight}`;
  } else if (aspectMode === 'custom' && displaySettings?.customAspect) {
    aspectOverrideCss = parseCssAspectRatio(displaySettings.customAspect);
  }

  const effectivePadding =
    typeof displaySettings?.paddingPx === 'number' && displaySettings.paddingPx > 0
      ? `${displaySettings.paddingPx}px`
      : padding;

  const widthPercent =
    typeof displaySettings?.widthPercent === 'number' &&
    displaySettings.widthPercent > 0 &&
    displaySettings.widthPercent < 100
      ? displaySettings.widthPercent
      : undefined;

  const align = displaySettings?.align;
  const alignMarginStyle: React.CSSProperties =
    widthPercent !== undefined
      ? {
          width: `${widthPercent}%`,
          marginLeft: align === 'center' || align === 'right' ? 'auto' : undefined,
          marginRight: align === 'center' || align === 'left' ? 'auto' : undefined,
        }
      : {};

  const outerWrapperStyle: React.CSSProperties = {
    marginTop:
      typeof displaySettings?.marginTop === 'number' && displaySettings.marginTop !== 0
        ? `${displaySettings.marginTop}px`
        : undefined,
    marginBottom:
      typeof displaySettings?.marginBottom === 'number' && displaySettings.marginBottom !== 0
        ? `${displaySettings.marginBottom}px`
        : undefined,
    ...alignMarginStyle,
  };

  const hasOuterAdjustments =
    outerWrapperStyle.marginTop !== undefined ||
    outerWrapperStyle.marginBottom !== undefined ||
    outerWrapperStyle.width !== undefined;

  const frameContent = (
    <div
      className={`group relative w-full ${aspectOverrideCss ? '' : aspectClass} overflow-hidden transition-all duration-300 ${className}`}
      style={{
        backgroundColor,
        aspectRatio: aspectOverrideCss,
        maxHeight:
          typeof displaySettings?.maxHeightPx === 'number' && displaySettings.maxHeightPx > 0
            ? `${displaySettings.maxHeightPx}px`
            : undefined,
      }}
    >
      {imageSrc ? (
        <div
          className="absolute inset-0 flex items-center justify-center transition-transform duration-500 ease-out group-hover:scale-[1.01]"
          style={{ padding: effectivePadding || undefined }}
        >
          <PortfolioImage
            src={imageSrc}
            alt={alt}
            variants={resolvedVariants}
            naturalWidth={resolvedNaturalWidth}
            sizes={sizes}
            priority={priority}
            zoom={effectiveZoom}
            positionX={effectivePosX}
            positionY={effectivePosY}
            style={imgStyle}
            className={`w-full h-full ${
              effectiveFit === 'cover' ? 'object-cover' : 'object-contain'
            }`}
          />
        </div>
      ) : (
        <div className="absolute inset-0 select-none pointer-events-none" />
      )}

      {/* Designer edit button — strictly hidden on public site */}
      {isAllowedToEdit && onClickEdit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClickEdit();
          }}
          title="Replace image, choose from Media Library, or adjust crop & layout"
          className="absolute top-2.5 right-2.5 z-30 opacity-0 group-hover:opacity-100 transition-opacity bg-black/85 hover:bg-black text-white text-[11px] px-2.5 py-1 shadow-lg flex items-center gap-1.5 cursor-pointer border border-white/20 select-none"
        >
          <Sliders className="w-3 h-3 text-white/90" />
          <span>{imageSrc ? 'Edit Image' : 'Add Image'}</span>
        </button>
      )}

      {children}
    </div>
  );

  if (!hasOuterAdjustments) {
    return frameContent;
  }

  return <div style={outerWrapperStyle}>{frameContent}</div>;
};
