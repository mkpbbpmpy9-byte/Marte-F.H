import type { MediaVariant, MediaFormat, MediaUsageLocation } from '../types/media';
import type { PortfolioState } from '../data/defaultPortfolioData';

export const RESPONSIVE_WIDTHS = [640, 1200, 1920, 2400] as const;

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
] as const;

export const MAX_IMAGE_FILE_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

/**
 * Safely decodes URI components so comparisons work between raw paths (/images/Æ3.png)
 * and encoded paths (/images/%C3%863.png).
 */
export function normalizeComparableImageUrl(url: string | undefined | null): string {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  try {
    return decodeURI(trimmed).normalize('NFC');
  } catch {
    return trimmed.normalize('NFC');
  }
}

/**
 * Encodes each segment of a local /images/... path so spaces and Nordic characters
 * work safely inside HTML srcset attributes (where raw spaces split entries).
 */
export function encodeImageUrlForSrcSet(url: string): string {
  if (!url.startsWith('/images/')) return url;
  const rest = url.slice('/images/'.length);
  return (
    '/images/' +
    rest
      .split('/')
      .map((seg) => {
        try {
          return encodeURIComponent(decodeURIComponent(seg));
        } catch {
          return encodeURIComponent(seg);
        }
      })
      .join('/')
  );
}

/**
 * Strictly verify that a URL is safe and persistent (no base64 data:, no blob:, no javascript:, no traversal).
 */
export function isValidPersistentImageUrl(url: string | undefined | null): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('javascript:') ||
    lower.startsWith('vbscript:')
  ) {
    return false;
  }
  if (trimmed.startsWith('/images/')) {
    let decoded = trimmed;
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      return false;
    }
    if (decoded.includes('..') || decoded.includes('\\') || decoded.includes('\0')) {
      return false;
    }
    return true;
  }
  if (lower.startsWith('https://')) return true;
  // Allow http:// only for localhost dev static assets
  if (lower.startsWith('http://localhost:') || lower.startsWith('http://127.0.0.1:')) {
    return true;
  }
  return false;
}

/**
 * Builds responsive srcSet strings grouped by format from stored local WebP/AVIF variants.
 */
export function buildResponsiveSources(
  _originalUrl: string,
  variants?: MediaVariant[],
  _naturalWidth?: number
): {
  avifSrcSet?: string;
  webpSrcSet?: string;
  fallbackSrcSet?: string;
} {
  if (variants && variants.length > 0) {
    const byFormat = (fmt: MediaFormat) => {
      const filtered = variants
        .filter((v) => v.format === fmt && isValidPersistentImageUrl(v.url) && v.width > 0)
        .sort((a, b) => a.width - b.width);
      if (filtered.length === 0) return undefined;
      return filtered.map((v) => `${encodeImageUrlForSrcSet(v.url)} ${v.width}w`).join(', ');
    };

    const avifSrcSet = byFormat('avif');
    const webpSrcSet = byFormat('webp');
    const jpegSrcSet = byFormat('jpeg');
    const pngSrcSet = byFormat('png');
    const fallbackSrcSet = jpegSrcSet || pngSrcSet || undefined;

    if (avifSrcSet || webpSrcSet || fallbackSrcSet) {
      return { avifSrcSet, webpSrcSet, fallbackSrcSet };
    }
  }

  return {};
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb < 10 ? 1 : 0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
}

export function formatDimensions(width?: number, height?: number): string {
  if (!width || !height) return '—';
  return `${Math.round(width)} × ${Math.round(height)}`;
}

export function formatAspectRatio(width?: number, height?: number): string {
  if (!width || !height || height <= 0) return '—';
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const w = Math.round(width);
  const h = Math.round(height);
  const d = gcd(w, h);
  const rw = w / d;
  const rh = h / d;
  if (rw <= 32 && rh <= 32) return `${rw}:${rh}`;
  return `${(w / h).toFixed(2)}:1`;
}

/**
 * Parses a user-entered aspect ratio string like "16/9", "4:3", "1.5", or "1200x800" into CSS aspect-ratio value.
 */
export function parseCssAspectRatio(input?: string): string | undefined {
  if (!input) return undefined;
  const cleaned = input.trim().replace(/\s+/g, '');
  if (!cleaned) return undefined;

  const pairMatch = cleaned.match(/^(\d+(?:\.\d+)?)[/:x×](\d+(?:\.\d+)?)$/i);
  if (pairMatch) {
    const w = parseFloat(pairMatch[1]);
    const h = parseFloat(pairMatch[2]);
    if (w > 0 && h > 0 && Number.isFinite(w / h)) {
      return `${w} / ${h}`;
    }
    return undefined;
  }

  const single = parseFloat(cleaned);
  if (single > 0.1 && single < 10 && Number.isFinite(single)) {
    return `${single} / 1`;
  }
  return undefined;
}

export function mimeTypeLabel(mimeType: string): string {
  const lower = (mimeType || '').toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'JPG';
  if (lower.includes('png')) return 'PNG';
  if (lower.includes('webp')) return 'WEBP';
  if (lower.includes('avif')) return 'AVIF';
  if (lower.includes('gif')) return 'GIF';
  if (lower.includes('svg')) return 'SVG';
  return 'IMG';
}

export function sanitizeFolderId(folder: string | undefined): string {
  if (!folder) return 'general';
  const trimmed = folder.trim();
  if (trimmed === 'root') return 'root';
  const cleaned = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);
  if (!cleaned || cleaned === '_variants') return 'general';
  return cleaned;
}

export function sanitizeDisplayFilename(name: string): string {
  return (name || 'image').trim().replace(/[<>:"/\\|?*\u0000-\u001F]/g, '').slice(0, 140) || 'image';
}

/**
 * Finds every place in the portfolio state where a given media asset (by mediaId or URL) is currently used.
 */
export function collectMediaUsage(
  state: PortfolioState,
  mediaId: string,
  originalUrl: string
): MediaUsageLocation[] {
  const usages: MediaUsageLocation[] = [];
  const normTargetUrl = normalizeComparableImageUrl(originalUrl);

  const matches = (src?: string, refId?: string) => {
    if (refId && refId === mediaId) return true;
    if (src && normTargetUrl && normalizeComparableImageUrl(src) === normTargetUrl) return true;
    return false;
  };

  if (matches(state.profile.portraitImage, state.profile.portraitMediaId)) {
    usages.push({ projectId: null, projectTitle: 'About', location: 'Studio Portrait' });
  }

  for (const project of state.projects) {
    const title = project.hoverTitle || project.slug || project.id;

    if (matches(project.cardConfig.imageSrc, project.cardConfig.mediaId)) {
      usages.push({ projectId: project.id, projectTitle: title, location: 'Cover Photo' });
    }
    if (matches(project.cardConfig.secondaryImageSrc)) {
      usages.push({ projectId: project.id, projectTitle: title, location: 'Cover Overlay' });
    }
    if (matches(project.heroImage.src, project.heroImage.mediaId)) {
      usages.push({ projectId: project.id, projectTitle: title, location: 'Hero Image' });
    }
    if (matches(project.backgroundSection.sideImage, project.backgroundSection.mediaId)) {
      usages.push({ projectId: project.id, projectTitle: title, location: 'Background Image' });
    }
    project.statsRow?.forEach((stat, idx) => {
      if (matches(stat.image)) {
        usages.push({ projectId: project.id, projectTitle: title, location: `Stat Card ${idx + 1}` });
      }
    });
    project.chapters.forEach((chapter, cIdx) => {
      if (chapter.wideBanner && matches(chapter.wideBanner.src, chapter.wideBanner.mediaId)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: `Chapter ${cIdx + 1} Banner`,
        });
      }
      chapter.items.forEach((item, iIdx) => {
        if (matches(item.src, item.mediaId)) {
          usages.push({
            projectId: project.id,
            projectTitle: title,
            location: `Chapter ${cIdx + 1} Photo ${iIdx + 1}`,
          });
        }
      });
    });
    project.featureSections?.forEach((feat, fIdx) => {
      if (matches(feat.mainImage)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: `Feature ${fIdx + 1} Main`,
        });
      }
      if (matches(feat.secondaryImage)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: `Feature ${fIdx + 1} Secondary`,
        });
      }
    });
    if (project.processSection) {
      const ps = project.processSection;
      if (matches(ps.leadImage)) {
        usages.push({ projectId: project.id, projectTitle: title, location: 'Process Lead Image' });
      }
      if (matches(ps.sideImage)) {
        usages.push({ projectId: project.id, projectTitle: title, location: 'Process Side Image' });
      }
      if (matches(ps.secondaryLeadImage)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: 'Process Secondary Lead',
        });
      }
      if (matches(ps.secondarySideImage)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: 'Process Secondary Side',
        });
      }
      ps.bottomGridImages.forEach((img, idx) => {
        if (matches(img.src)) {
          usages.push({
            projectId: project.id,
            projectTitle: title,
            location: `Process Grid ${idx + 1}`,
          });
        }
      });
    }
    project.flexibleBlocks?.forEach((blk, idx) => {
      if (blk.image1 && matches(blk.image1.src, blk.image1.mediaId)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: `Section ${idx + 1} Image 1`,
        });
      }
      if (blk.image2 && matches(blk.image2.src, blk.image2.mediaId)) {
        usages.push({
          projectId: project.id,
          projectTitle: title,
          location: `Section ${idx + 1} Image 2`,
        });
      }
    });
    if (project.gridFrames) {
      for (const [frameKey, frame] of Object.entries(project.gridFrames)) {
        if (matches(frame.src, frame.mediaId)) {
          usages.push({
            projectId: project.id,
            projectTitle: title,
            location: `Frame ${frameKey}`,
          });
        }
      }
    }
  }

  return usages;
}
