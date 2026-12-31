import React, { useState, useEffect, useRef } from 'react';
import { useEditor } from '../context/EditorContext';
import { useMediaLibrary } from '../context/MediaLibraryContext';
import { useAuth } from '../context/AuthContext';
import type { ImageAlignment, ImageAspectMode, MediaVariant } from '../types/media';
import {
  Upload,
  X,
  ZoomIn,
  Move,
  Image as ImageIcon,
  Trash2,
  Loader2,
  FolderOpen,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlertCircle,
  Crosshair,
} from 'lucide-react';
import {
  isValidPersistentImageUrl,
  parseCssAspectRatio,
  formatDimensions,
  formatAspectRatio,
} from '../utils/mediaUrl';

const ASPECT_PRESETS = ['16/9', '3/2', '4/3', '1/1', '4/5', '3/4', '21/9'] as const;

export const ImageEditModal: React.FC = () => {
  const { activeImageTarget, closeImageEditor } = useEditor();
  const { openMediaLibrary, uploadFiles } = useMediaLibrary();
  const { isVerifiedAdmin, openAuthModal } = useAuth();

  const [src, setSrc] = useState<string>('');
  const [mediaId, setMediaId] = useState<string | undefined>(undefined);
  const [variants, setVariants] = useState<MediaVariant[] | undefined>(undefined);
  const [naturalWidth, setNaturalWidth] = useState<number | undefined>(undefined);
  const [naturalHeight, setNaturalHeight] = useState<number | undefined>(undefined);

  const [alt, setAlt] = useState<string>('');
  const [caption, setCaption] = useState<string>('');
  const [zoom, setZoom] = useState<number>(1);
  const [positionX, setPositionX] = useState<number>(50);
  const [positionY, setPositionY] = useState<number>(50);
  const [objectFit, setObjectFit] = useState<'cover' | 'contain'>('cover');

  const [aspectMode, setAspectMode] = useState<ImageAspectMode>('default');
  const [customAspect, setCustomAspect] = useState<string>('4/3');
  const [widthPercent, setWidthPercent] = useState<number>(100);
  const [maxHeightPx, setMaxHeightPx] = useState<string>('');
  const [align, setAlign] = useState<ImageAlignment>('center');
  const [marginTop, setMarginTop] = useState<number>(0);
  const [marginBottom, setMarginBottom] = useState<number>(0);
  const [paddingPx, setPaddingPx] = useState<number>(0);

  const [urlInput, setUrlInput] = useState<string>('');
  const [isDraggingFile, setIsDraggingFile] = useState<boolean>(false);
  const [isPickingFocal, setIsPickingFocal] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'source' | 'crop' | 'layout'>('source');

  const previewRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (activeImageTarget) {
      setSrc(activeImageTarget.src || '');
      setMediaId(activeImageTarget.mediaId);
      setVariants(activeImageTarget.variants);
      setNaturalWidth(activeImageTarget.naturalWidth);
      setNaturalHeight(activeImageTarget.naturalHeight);
      setAlt(activeImageTarget.alt || '');
      setCaption(activeImageTarget.caption || '');
      setZoom(activeImageTarget.zoom ?? 1);
      setPositionX(activeImageTarget.positionX ?? 50);
      setPositionY(activeImageTarget.positionY ?? 50);
      setObjectFit(activeImageTarget.objectFit || 'cover');
      setAspectMode(activeImageTarget.aspectMode || 'default');
      setCustomAspect(activeImageTarget.customAspect || '4/3');
      setWidthPercent(activeImageTarget.widthPercent ?? 100);
      setMaxHeightPx(
        typeof activeImageTarget.maxHeightPx === 'number' && activeImageTarget.maxHeightPx > 0
          ? String(activeImageTarget.maxHeightPx)
          : ''
      );
      setAlign(activeImageTarget.align || 'center');
      setMarginTop(activeImageTarget.marginTop ?? 0);
      setMarginBottom(activeImageTarget.marginBottom ?? 0);
      setPaddingPx(activeImageTarget.paddingPx ?? 0);
      setUrlInput(
        activeImageTarget.src && !activeImageTarget.src.startsWith('data:')
          ? activeImageTarget.src
          : ''
      );
      setErrorMsg(null);
      setActiveTab('source');
    }
  }, [activeImageTarget]);

  if (!activeImageTarget) return null;

  const targetFolder = activeImageTarget.projectId || 'general';

  const handleFileUpload = async (file: File) => {
    setErrorMsg(null);
    if (!isVerifiedAdmin) {
      openAuthModal();
      return;
    }

    setIsUploading(true);
    try {
      const uploaded = await uploadFiles([file], targetFolder);
      if (uploaded.length > 0) {
        const asset = uploaded[0];
        setSrc(asset.originalUrl);
        setMediaId(asset.id);
        setVariants(asset.variants);
        setNaturalWidth(asset.width);
        setNaturalHeight(asset.height);
        setUrlInput(asset.originalUrl);
        if (!alt && asset.alt) setAlt(asset.alt);
        if (!caption && asset.caption) setCaption(asset.caption);
      } else {
        setErrorMsg('Upload did not complete. Check the Media Library queue for details.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save image to /public/images/.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleOpenLibraryPicker = () => {
    openMediaLibrary({
      mode: 'select',
      folder: targetFolder,
      onSelect: (asset) => {
        setSrc(asset.originalUrl);
        setMediaId(asset.id);
        setVariants(asset.variants);
        setNaturalWidth(asset.width);
        setNaturalHeight(asset.height);
        setUrlInput(asset.originalUrl);
        if (!alt && asset.alt) setAlt(asset.alt);
        if (!caption && asset.caption) setCaption(asset.caption);
        setErrorMsg(null);
      },
    });
  };

  const handleApplyUrl = () => {
    setErrorMsg(null);
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (!isValidPersistentImageUrl(trimmed)) {
      setErrorMsg(
        'Only permanent HTTPS image URLs (or bundled /images/ paths) are allowed. Base64 data URLs and temporary blob URLs are blocked.'
      );
      return;
    }
    setSrc(trimmed);
    setMediaId(undefined);
    setVariants(undefined);
    setNaturalWidth(undefined);
    setNaturalHeight(undefined);
  };

  const updateFocalFromPointer = (clientX: number, clientY: number) => {
    if (!previewRef.current) return;
    const rect = previewRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
    setPositionX(x);
    setPositionY(y);
  };

  const handleSave = () => {
    setErrorMsg(null);
    if (src && !isValidPersistentImageUrl(src)) {
      setErrorMsg('Cannot save a temporary blob or Base64 image. Upload to /public/images/ instead.');
      return;
    }

    const parsedMaxH = maxHeightPx.trim() ? parseInt(maxHeightPx.trim(), 10) : undefined;
    activeImageTarget.onSave({
      src,
      alt: alt.trim(),
      zoom,
      positionX,
      positionY,
      objectFit,
      mediaId,
      variants,
      aspectMode,
      customAspect: aspectMode === 'custom' ? customAspect : undefined,
      naturalWidth,
      naturalHeight,
      widthPercent: widthPercent < 100 ? widthPercent : undefined,
      maxHeightPx: parsedMaxH && parsedMaxH > 0 ? parsedMaxH : undefined,
      align,
      marginTop: marginTop !== 0 ? marginTop : undefined,
      marginBottom: marginBottom !== 0 ? marginBottom : undefined,
      paddingPx: paddingPx > 0 ? paddingPx : undefined,
      caption: caption.trim() || undefined,
    });
    closeImageEditor();
  };

  const handleRemove = () => {
    if (activeImageTarget.onRemove) {
      activeImageTarget.onRemove();
    } else {
      activeImageTarget.onSave({
        src: '',
        alt: '',
        zoom: 1,
        positionX: 50,
        positionY: 50,
        objectFit: 'cover',
        mediaId: undefined,
        variants: undefined,
        aspectMode: 'default',
        caption: undefined,
      });
    }
    closeImageEditor();
  };

  const previewAspectCss =
    aspectMode === 'original' && naturalWidth && naturalHeight
      ? `${naturalWidth} / ${naturalHeight}`
      : aspectMode === 'custom'
      ? parseCssAspectRatio(customAspect)
      : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto"
      onClick={closeImageEditor}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative w-full max-w-2xl bg-white border border-black/15 shadow-2xl p-5 sm:p-6 text-black select-none max-h-[92vh] overflow-y-auto"
        style={{ fontFamily: 'var(--font-primary)' }}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-black/10 pb-3.5 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <ImageIcon className="w-4 h-4 text-black/75 shrink-0" />
            <h2 id="image-modal-title" className="text-sm font-medium tracking-tight truncate">
              Edit Image: <span className="text-black/55 font-normal">{activeImageTarget.label}</span>
            </h2>
          </div>
          <button
            type="button"
            onClick={closeImageEditor}
            className="p-1 hover:bg-black/5 text-black/60 hover:text-black transition-colors cursor-pointer"
            aria-label="Close image editor"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Live Interactive Preview (Click/Drag to set focal point) */}
        <div className="mb-4">
          <div className="flex items-center justify-between text-[11px] text-black/55 mb-1.5">
            <span className="flex items-center gap-1.5">
              <Crosshair className="w-3 h-3" />
              {src ? 'Click or drag preview to set focal point' : 'Preview'}
            </span>
            {naturalWidth && naturalHeight ? (
              <span className="font-mono text-[10px]">
                {formatDimensions(naturalWidth, naturalHeight)} px ({formatAspectRatio(naturalWidth, naturalHeight)})
              </span>
            ) : null}
          </div>
          <div className="w-full bg-[#F5F5F5] border border-black/10 flex items-center justify-center p-2 overflow-hidden">
            <div
              ref={previewRef}
              onPointerDown={(e) => {
                if (!src) return;
                setIsPickingFocal(true);
                e.currentTarget.setPointerCapture(e.pointerId);
                updateFocalFromPointer(e.clientX, e.clientY);
              }}
              onPointerMove={(e) => {
                if (isPickingFocal) updateFocalFromPointer(e.clientX, e.clientY);
              }}
              onPointerUp={() => setIsPickingFocal(false)}
              className={`relative overflow-hidden bg-white ${
                previewAspectCss ? 'w-full max-h-60' : 'w-full h-56'
              } ${src ? 'cursor-crosshair' : 'flex items-center justify-center'}`}
              style={{
                aspectRatio: previewAspectCss,
                padding: paddingPx > 0 ? `${Math.min(paddingPx, 48)}px` : undefined,
              }}
            >
              {src ? (
                <>
                  <img
                    src={src}
                    alt={alt}
                    draggable={false}
                    onLoad={(e) => {
                      const img = e.currentTarget;
                      if (!naturalWidth && img.naturalWidth > 0) setNaturalWidth(img.naturalWidth);
                      if (!naturalHeight && img.naturalHeight > 0) setNaturalHeight(img.naturalHeight);
                    }}
                    className="h-full w-full pointer-events-none"
                    style={{
                      objectFit,
                      objectPosition: `${positionX}% ${positionY}%`,
                      transform: zoom !== 1 ? `scale(${zoom})` : undefined,
                      transformOrigin: `${positionX}% ${positionY}%`,
                    }}
                  />
                  {/* Focal Point Marker */}
                  <div
                    className="pointer-events-none absolute w-4 h-4 -ml-2 -mt-2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.65)]"
                    style={{ left: `${positionX}%`, top: `${positionY}%` }}
                  />
                </>
              ) : (
                <span className="text-xs text-black/40 italic">No image selected</span>
              )}
            </div>
          </div>
        </div>

        {/* Inline Error */}
        {errorMsg && (
          <div className="mb-4 px-3 py-2 bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Control Tabs */}
        <div className="flex border-b border-black/10 mb-4 gap-4 text-xs">
          {(
            [
              { id: 'source', label: 'Image Source' },
              { id: 'crop', label: 'Aspect Ratio & Crop' },
              { id: 'layout', label: 'Size, Align & Spacing' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`pb-2 border-b-2 transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'border-black text-black font-medium'
                  : 'border-transparent text-black/50 hover:text-black'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: SOURCE */}
        {activeTab === 'source' && (
          <div className="space-y-4 mb-5">
            {/* Primary: Choose from Media Library */}
            <button
              type="button"
              onClick={handleOpenLibraryPicker}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-black text-white text-xs font-medium hover:bg-black/85 transition-colors cursor-pointer"
            >
              <FolderOpen className="w-4 h-4" />
              <span>Choose from Media Library</span>
            </button>

            {/* Upload New Image (Permanent Cloud Storage) */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFile(true);
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFile(false);
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                  handleFileUpload(e.dataTransfer.files[0]);
                }
              }}
              className={`border border-dashed transition-all p-4 text-center ${
                isDraggingFile
                  ? 'border-black bg-black/5'
                  : 'border-black/20 hover:border-black/50 hover:bg-black/[0.02]'
              }`}
            >
              <input
                type="file"
                id="file-upload-input"
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml"
                className="hidden"
                disabled={isUploading}
                onChange={(e) => {
                  if (e.target.files && e.target.files[0]) {
                    handleFileUpload(e.target.files[0]);
                    e.target.value = '';
                  }
                }}
              />
              <label
                htmlFor="file-upload-input"
                className="flex flex-col items-center justify-center cursor-pointer"
              >
                {isUploading ? (
                  <>
                    <Loader2 className="w-5 h-5 text-black animate-spin mb-2" />
                    <span className="text-xs font-medium text-black">
                      Saving original image &amp; generating responsive WebP versions...
                    </span>
                  </>
                ) : (
                  <>
                    <Upload className="w-5 h-5 text-black/60 mb-1.5" />
                    <span className="text-xs font-medium text-black">
                      Upload new image to /public/images/
                    </span>
                    <span className="text-[11px] text-black/45 mt-0.5">
                      JPG, PNG, WebP, AVIF, GIF, SVG — saved to /public/images/{targetFolder}/
                    </span>
                  </>
                )}
              </label>
            </div>

            {/* Or Paste Permanent HTTPS URL */}
            <div className="flex gap-2">
              <input
                type="url"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder="Or paste permanent https:// image URL..."
                className="flex-1 text-xs border border-black/20 px-3 py-2 text-black focus:outline-none focus:border-black"
              />
              <button
                type="button"
                onClick={handleApplyUrl}
                className="px-3 py-2 border border-black text-black text-xs hover:bg-black hover:text-white transition-colors cursor-pointer"
              >
                Use URL
              </button>
            </div>

            {/* Alt Text & Optional Caption */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-black/10">
              <div>
                <label className="block text-[10px] font-medium text-black/60 uppercase tracking-wider mb-1">
                  Alt Text (SEO &amp; Accessibility)
                </label>
                <input
                  type="text"
                  value={alt}
                  onChange={(e) => setAlt(e.target.value)}
                  placeholder="Describe object, material, view..."
                  className="w-full text-xs border border-black/20 px-2.5 py-1.5 text-black focus:outline-none focus:border-black"
                />
              </div>
              <div>
                <label className="block text-[10px] font-medium text-black/60 uppercase tracking-wider mb-1">
                  Optional Caption
                </label>
                <input
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Optional caption below image..."
                  className="w-full text-xs border border-black/20 px-2.5 py-1.5 text-black focus:outline-none focus:border-black"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: ASPECT RATIO & CROP */}
        {activeTab === 'crop' && (
          <div className="space-y-4 mb-5">
            {/* Aspect Ratio Mode */}
            <div>
              <label className="block text-[10px] font-medium text-black/60 uppercase tracking-wider mb-2">
                Aspect Ratio (never stretches or distorts)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'default', label: 'Default Frame' },
                    {
                      id: 'original',
                      label:
                        naturalWidth && naturalHeight
                          ? `Original (${formatAspectRatio(naturalWidth, naturalHeight)})`
                          : 'Original Ratio',
                    },
                    { id: 'custom', label: 'Custom Ratio' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAspectMode(opt.id)}
                    className={`px-3 py-1.5 text-xs border transition-colors cursor-pointer ${
                      aspectMode === opt.id
                        ? 'bg-black text-white border-black'
                        : 'border-black/20 text-black hover:border-black'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {aspectMode === 'custom' && (
                <div className="mt-2.5 space-y-2">
                  <div className="flex flex-wrap gap-1.5">
                    {ASPECT_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setCustomAspect(preset)}
                        className={`px-2 py-1 text-[11px] font-mono border cursor-pointer ${
                          customAspect === preset
                            ? 'bg-black text-white border-black'
                            : 'border-black/15 text-black hover:border-black'
                        }`}
                      >
                        {preset.replace('/', ':')}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-black/55">Custom W/H:</span>
                    <input
                      type="text"
                      value={customAspect}
                      onChange={(e) => setCustomAspect(e.target.value)}
                      placeholder="e.g. 16/10 or 5:4"
                      className="w-28 text-xs font-mono border border-black/20 px-2 py-1 focus:outline-none focus:border-black"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Object Fit */}
            <div className="flex items-center justify-between border-t border-black/10 pt-3">
              <span className="text-xs text-black/75">Image Fit</span>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setObjectFit('cover')}
                  className={`px-3 py-1 text-xs border cursor-pointer ${
                    objectFit === 'cover'
                      ? 'border-black bg-black text-white'
                      : 'border-black/20 text-black hover:border-black'
                  }`}
                >
                  Cover (Crop to fill)
                </button>
                <button
                  type="button"
                  onClick={() => setObjectFit('contain')}
                  className={`px-3 py-1 text-xs border cursor-pointer ${
                    objectFit === 'contain'
                      ? 'border-black bg-black text-white'
                      : 'border-black/20 text-black hover:border-black'
                  }`}
                >
                  Contain (Show full)
                </button>
              </div>
            </div>

            {/* Non-destructive Crop Zoom */}
            <div className="border-t border-black/10 pt-3">
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="flex items-center gap-1.5 text-black/80">
                  <ZoomIn className="w-3.5 h-3.5" /> Crop Zoom (non-destructive)
                </span>
                <span className="font-mono text-black/60">{Math.round(zoom * 100)}%</span>
              </div>
              <input
                type="range"
                min="0.5"
                max="3"
                step="0.05"
                value={zoom}
                onChange={(e) => setZoom(parseFloat(e.target.value))}
                className="w-full accent-black cursor-pointer"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {[0.75, 1, 1.25, 1.5, 2].map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setZoom(val)}
                    className={`px-2 py-0.5 text-[11px] border cursor-pointer ${
                      zoom === val
                        ? 'bg-black text-white border-black'
                        : 'border-black/20 text-black hover:border-black'
                    }`}
                  >
                    {val === 1 ? '100% (Reset)' : `${Math.round(val * 100)}%`}
                  </button>
                ))}
              </div>
            </div>

            {/* Focal Point X & Y */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="flex items-center gap-1.5 text-black/80">
                    <Move className="w-3.5 h-3.5" /> Focal X
                  </span>
                  <span className="font-mono text-black/60">{positionX}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={positionX}
                  onChange={(e) => setPositionX(parseInt(e.target.value, 10))}
                  className="w-full accent-black cursor-pointer"
                />
              </div>
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="flex items-center gap-1.5 text-black/80">
                    <Move className="w-3.5 h-3.5" /> Focal Y
                  </span>
                  <span className="font-mono text-black/60">{positionY}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={positionY}
                  onChange={(e) => setPositionY(parseInt(e.target.value, 10))}
                  className="w-full accent-black cursor-pointer"
                />
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: SIZE, ALIGN & SPACING */}
        {activeTab === 'layout' && (
          <div className="space-y-4 mb-5">
            {/* Width % & Max Height */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-black/80">Container Width</span>
                  <span className="font-mono text-black/60">{widthPercent}%</span>
                </div>
                <input
                  type="range"
                  min="25"
                  max="100"
                  step="5"
                  value={widthPercent}
                  onChange={(e) => setWidthPercent(parseInt(e.target.value, 10))}
                  className="w-full accent-black cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-xs text-black/80 mb-1">
                  Max Height (px, optional)
                </label>
                <input
                  type="number"
                  min="80"
                  max="2400"
                  value={maxHeightPx}
                  onChange={(e) => setMaxHeightPx(e.target.value)}
                  placeholder="Auto"
                  className="w-full text-xs font-mono border border-black/20 px-2.5 py-1.5 focus:outline-none focus:border-black"
                />
              </div>
            </div>

            {/* Alignment */}
            <div className="flex items-center justify-between border-t border-black/10 pt-3">
              <span className="text-xs text-black/80">Horizontal Alignment</span>
              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'left', Icon: AlignLeft, label: 'Left' },
                    { id: 'center', Icon: AlignCenter, label: 'Center' },
                    { id: 'right', Icon: AlignRight, label: 'Right' },
                  ] as const
                ).map(({ id, Icon, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAlign(id)}
                    className={`flex items-center gap-1 px-2.5 py-1 text-xs border cursor-pointer ${
                      align === id
                        ? 'bg-black text-white border-black'
                        : 'border-black/20 text-black hover:border-black'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Spacing */}
            <div className="grid grid-cols-3 gap-3 border-t border-black/10 pt-3">
              <div>
                <label className="block text-[11px] text-black/65 mb-1">Top Margin (px)</label>
                <input
                  type="number"
                  min="0"
                  max="200"
                  step="4"
                  value={marginTop}
                  onChange={(e) => setMarginTop(parseInt(e.target.value || '0', 10))}
                  className="w-full text-xs font-mono border border-black/20 px-2 py-1.5 focus:outline-none focus:border-black"
                />
              </div>
              <div>
                <label className="block text-[11px] text-black/65 mb-1">Bottom Margin (px)</label>
                <input
                  type="number"
                  min="0"
                  max="200"
                  step="4"
                  value={marginBottom}
                  onChange={(e) => setMarginBottom(parseInt(e.target.value || '0', 10))}
                  className="w-full text-xs font-mono border border-black/20 px-2 py-1.5 focus:outline-none focus:border-black"
                />
              </div>
              <div>
                <label className="block text-[11px] text-black/65 mb-1">Inner Padding (px)</label>
                <input
                  type="number"
                  min="0"
                  max="120"
                  step="4"
                  value={paddingPx}
                  onChange={(e) => setPaddingPx(parseInt(e.target.value || '0', 10))}
                  className="w-full text-xs font-mono border border-black/20 px-2 py-1.5 focus:outline-none focus:border-black"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  setWidthPercent(100);
                  setMaxHeightPx('');
                  setAlign('center');
                  setMarginTop(0);
                  setMarginBottom(0);
                  setPaddingPx(0);
                  setAspectMode('default');
                }}
                className="text-[11px] text-black/55 hover:text-black underline cursor-pointer"
              >
                Reset layout to frame default
              </button>
            </div>
          </div>
        )}

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-black/10 pt-4">
          <button
            type="button"
            onClick={handleRemove}
            className="flex items-center gap-1.5 px-3 py-2 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" /> Remove Image
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={closeImageEditor}
              className="px-4 py-2 border border-black/20 text-black text-xs hover:border-black transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isUploading}
              className="px-5 py-2 bg-black text-white text-xs font-medium hover:bg-black/85 disabled:opacity-50 transition-colors cursor-pointer"
            >
              Apply Changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
