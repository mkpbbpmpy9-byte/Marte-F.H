/**
 * Local project-file image management utility (/public/images/<project>/).
 *
 * - Zero external image storage providers (no Firebase Storage, Cloudinary, or Supabase)
 * - NO Base64, NO blob URLs, NO localStorage fallbacks
 * - Untouched full-resolution original files are stored directly inside /public/images/<project>/
 * - High-quality responsive WebP copies are generated automatically via sharp where beneficial
 */
import { auth } from '../firebase';
import type { MediaAsset, MediaStorageStatus, MediaUpdateResult } from '../types/media';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_IMAGE_FILE_SIZE_BYTES,
  sanitizeFolderId,
  isValidPersistentImageUrl,
} from './mediaUrl';

let cachedStatus: MediaStorageStatus | null = null;

export async function fetchMediaStorageStatus(force = false): Promise<MediaStorageStatus> {
  if (cachedStatus && !force) return cachedStatus;
  try {
    const res = await fetch('/api/media/status');
    if (res.ok) {
      const json = (await res.json()) as MediaStorageStatus;
      cachedStatus = json;
      return json;
    }
  } catch {
    // Fallback metadata reflects local /public/images/ storage
  }
  return {
    provider: 'local-files',
    baseDir: '/public/images',
    writable: false,
    isProduction: false,
    sharpEnabled: true,
    maxFileSizeBytes: MAX_IMAGE_FILE_SIZE_BYTES,
    allowedMimeTypes: [...ALLOWED_IMAGE_MIME_TYPES],
  };
}

export async function fetchLocalMediaAssets(): Promise<MediaAsset[]> {
  const res = await fetch('/api/media/list');
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || 'Could not scan /public/images directory.');
  }
  const json = (await res.json()) as { assets?: MediaAsset[] };
  return Array.isArray(json.assets) ? json.assets : [];
}

function inferMimeType(file: File): string {
  if (file.type && file.type.startsWith('image/')) {
    return file.type === 'image/jpg' ? 'image/jpeg' : file.type.toLowerCase();
  }
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.avif')) return 'image/avif';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return file.type || '';
}

function validateFileBeforeUpload(file: File): string {
  if (!file) {
    throw new Error('No file provided.');
  }
  const mime = inferMimeType(file);
  if (!(ALLOWED_IMAGE_MIME_TYPES as readonly string[]).includes(mime)) {
    throw new Error(
      `Unsupported format "${mime || file.name}". Upload JPG, PNG, WebP, AVIF, GIF, or SVG files.`
    );
  }
  if (file.size <= 0) {
    throw new Error('The selected file is empty.');
  }
  if (file.size > MAX_IMAGE_FILE_SIZE_BYTES) {
    throw new Error('Image exceeds the 50 MB file size limit.');
  }
  return mime;
}

async function getAdminBearerToken(): Promise<string> {
  const user = auth.currentUser;
  if (!user || user.isAnonymous) {
    throw new Error('Administrator sign-in is required to modify images.');
  }
  return user.getIdToken();
}

export interface UploadMediaOptions {
  folder?: string;
  alt?: string;
  caption?: string;
  onProgress?: (percent: number, stage: 'processing' | 'uploading') => void;
}

/**
 * Uploads an image directly into /public/images/<folder>/ using XMLHttpRequest
 * so the upload queue gets real transfer progress percentages.
 */
export async function uploadMediaAsset(
  file: File,
  options: UploadMediaOptions = {}
): Promise<MediaAsset> {
  validateFileBeforeUpload(file);
  const idToken = await getAdminBearerToken();
  const folder = sanitizeFolderId(options.folder);

  const formData = new FormData();
  formData.append('folder', folder);
  if (options.alt) formData.append('alt', options.alt);
  if (options.caption) formData.append('caption', options.caption);
  formData.append('file', file);

  options.onProgress?.(5, 'uploading');

  const asset = await new Promise<MediaAsset>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload', true);
    xhr.setRequestHeader('Authorization', `Bearer ${idToken}`);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(85, Math.max(8, Math.round((event.loaded / event.total) * 85)));
        options.onProgress?.(pct, pct >= 85 ? 'processing' : 'uploading');
      }
    };

    xhr.onload = () => {
      let body: { asset?: MediaAsset; error?: string } = {};
      try {
        body = JSON.parse(xhr.responseText || '{}');
      } catch {
        // handled below
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.asset) {
        resolve(body.asset);
      } else {
        reject(new Error(body.error || `Upload failed (HTTP ${xhr.status}).`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error while saving image to /public/images/.'));
    xhr.onabort = () => reject(new Error('Upload was cancelled.'));

    xhr.send(formData);
  });

  if (!isValidPersistentImageUrl(asset.originalUrl)) {
    throw new Error('Server did not return a valid project-local /images/ path.');
  }

  options.onProgress?.(100, 'uploading');
  return asset;
}

/**
 * Renames, moves, or updates alt/caption metadata for an existing local image file.
 */
export async function updateLocalMediaAsset(params: {
  storagePath: string;
  filename?: string;
  folder?: string;
  alt?: string;
  caption?: string;
}): Promise<MediaUpdateResult> {
  const idToken = await getAdminBearerToken();
  const res = await fetch('/api/media/update', {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const body = (await res.json().catch(() => ({}))) as Partial<MediaUpdateResult> & { error?: string };
  if (!res.ok || !body.asset) {
    throw new Error(body.error || 'Failed to update image file.');
  }
  return body as MediaUpdateResult;
}

/**
 * Generates high-quality responsive WebP versions for an existing local raster file
 * without altering the original file.
 */
export async function optimizeLocalMediaAsset(
  storagePath: string
): Promise<{ asset: MediaAsset; generatedCount: number }> {
  const idToken = await getAdminBearerToken();
  const res = await fetch('/api/media/optimize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ storagePath }),
  });
  const body = (await res.json().catch(() => ({}))) as {
    asset?: MediaAsset;
    generatedCount?: number;
    error?: string;
  };
  if (!res.ok || !body.asset) {
    throw new Error(body.error || 'Failed to generate WebP versions.');
  }
  return { asset: body.asset, generatedCount: body.generatedCount ?? 0 };
}

/**
 * Deletes an asset's original file and generated WebP versions from /public/images/.
 */
export async function deleteLocalMediaAsset(asset: MediaAsset): Promise<void> {
  const idToken = await getAdminBearerToken();
  const res = await fetch('/api/media/delete', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ storagePath: asset.storagePath }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body?.error || 'Failed to delete image file from /public/images/.');
  }
}

/**
 * Convenience wrapper returning the project-local /images/<folder>/<filename> path.
 */
export async function uploadImageFile(file: File, folder = 'general'): Promise<string> {
  const asset = await uploadMediaAsset(file, { folder });
  return asset.originalUrl;
}
