export type MediaStorageProvider = 'local-files';

export type MediaFormat = 'avif' | 'webp' | 'jpeg' | 'png' | 'gif' | 'svg';

export interface MediaVariant {
  width: number;
  height: number;
  format: MediaFormat;
  url: string;
  bytes?: number;
  storagePath?: string;
}

export interface MediaAsset {
  id: string;
  filename: string; // Actual filename on disk (renameable)
  originalFilename: string;
  folder: string; // Relative folder inside /public/images/ (e.g., project ID, 'general', or 'root')
  mimeType: string;
  bytes: number; // Original file size in bytes
  width: number; // Original pixel width (or SVG viewBox width)
  height: number; // Original pixel height (or SVG viewBox height)
  aspectRatio: number; // width / height
  storageProvider: MediaStorageProvider;
  originalUrl: string; // Project-local URL, e.g. /images/beolab90/photo.png
  storagePath: string; // Relative path inside /public/images/, e.g. beolab90/photo.png
  variants: MediaVariant[];
  alt: string;
  caption: string;
  uploadedByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface MediaStorageStatus {
  provider: MediaStorageProvider;
  baseDir: string;
  writable: boolean;
  isProduction: boolean;
  sharpEnabled: boolean;
  maxFileSizeBytes: number;
  allowedMimeTypes: string[];
  totalFiles?: number;
  totalBytes?: number;
}

export type ImageAspectMode = 'default' | 'original' | 'custom';
export type ImageAlignment = 'left' | 'center' | 'right';

/**
 * Non-destructive per-placement image presentation settings.
 * All fields are optional so existing portfolio images keep their exact default appearance.
 */
export interface ImageDisplaySettings {
  mediaId?: string;
  variants?: MediaVariant[];
  aspectMode?: ImageAspectMode;
  customAspect?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  objectFit?: 'cover' | 'contain';
  zoom?: number;
  positionX?: number;
  positionY?: number;
  widthPercent?: number;
  maxHeightPx?: number;
  align?: ImageAlignment;
  marginTop?: number;
  marginBottom?: number;
  paddingPx?: number;
  caption?: string;
}

export interface MediaUploadItem {
  id: string;
  filename: string;
  size: number;
  folder: string;
  progress: number;
  status: 'queued' | 'processing' | 'uploading' | 'done' | 'error';
  error?: string;
  asset?: MediaAsset;
}

export interface MediaUsageLocation {
  projectId: string | null;
  projectTitle: string;
  location: string;
}

export interface MediaUpdateResult {
  asset: MediaAsset;
  previousUrl: string;
  newUrl: string;
  previousPath: string;
  newPath: string;
}
