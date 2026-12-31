import 'dotenv/config';
import express, { Request, Response, NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import multer from 'multer';
import sharp from 'sharp';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'martehaaheim@hotmail.com').trim().toLowerCase();
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB
const RESPONSIVE_WIDTHS = [640, 1200, 1920, 2400];
const ALLOWED_RASTER_FORMATS = new Set(['jpeg', 'jpg', 'png', 'webp', 'avif', 'gif']);
const ALLOWED_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.svg']);
const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/svg+xml',
];
const VARIANTS_DIR_NAME = '_variants';

const FORMAT_TO_MIME: Record<string, string> = {
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  svg: 'image/svg+xml',
};

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
};

const FORMAT_TO_EXT: Record<string, string> = {
  jpeg: '.jpg',
  jpg: '.jpg',
  png: '.png',
  webp: '.webp',
  avif: '.avif',
  gif: '.gif',
  svg: '.svg',
};

interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
  firestoreDatabaseId?: string;
}

let firebaseConfig: FirebaseAppletConfig = { projectId: '', apiKey: '' };
try {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    firebaseConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirebaseAppletConfig;
  }
} catch (err) {
  console.warn('[Server] Could not read firebase-applet-config.json:', err);
}

interface VerifiedAdminUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

interface AuthenticatedRequest extends Request {
  adminUser?: VerifiedAdminUser;
}

interface MediaVariantRecord {
  width: number;
  height: number;
  format: 'webp' | 'avif';
  url: string;
  bytes: number;
  storagePath: string;
}

interface SidecarMediaMeta {
  id: string;
  originalFilename?: string;
  alt?: string;
  caption?: string;
  uploadedByUid?: string;
  createdAt: string;
  updatedAt: string;
  variants?: MediaVariantRecord[];
}

interface CachedDimensionInfo {
  mtimeMs: number;
  size: number;
  width: number;
  height: number;
  mimeType: string;
}

const dimensionCache = new Map<string, CachedDimensionInfo>();

/**
 * Generates a deterministic ID for a relative path under /public/images/
 * so scanned files always have stable IDs across refreshes.
 */
function idForRelPath(relPath: string): string {
  const hash = crypto.createHash('sha256').update(relPath.normalize('NFC')).digest('hex').slice(0, 16);
  return `local_${hash}`;
}

function toPosixPath(p: string): string {
  return p.split(path.sep).join('/');
}

function encodeRelPathToUrl(relPath: string): string {
  return (
    '/images/' +
    toPosixPath(relPath)
      .split('/')
      .filter(Boolean)
      .map((seg) => encodeURIComponent(seg))
      .join('/')
  );
}

function sanitizeFolderName(input: string | undefined): string {
  if (!input) return 'general';
  const trimmed = input.trim();
  if (!trimmed || trimmed === 'root' || trimmed === '.') return 'root';
  const cleaned = trimmed
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 64);
  if (!cleaned || cleaned === VARIANTS_DIR_NAME) return 'general';
  return cleaned;
}

/**
 * Sanitizes a user-supplied filename while keeping readable project names and safe characters.
 * Strictly strips directory separators, traversal tokens, and control characters.
 */
function sanitizeDiskFilename(rawName: string, fallbackExt = ''): string {
  const baseOnly = path.basename((rawName || 'image').replace(/\\/g, '/'));
  let ext = path.extname(baseOnly).toLowerCase();
  let stem = ext ? baseOnly.slice(0, -ext.length) : baseOnly;

  if (!ext && fallbackExt) {
    ext = fallbackExt.startsWith('.') ? fallbackExt.toLowerCase() : `.${fallbackExt.toLowerCase()}`;
  }
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    ext = ALLOWED_EXTENSIONS.has(fallbackExt.toLowerCase()) ? fallbackExt.toLowerCase() : '.png';
  }

  stem = stem
    .normalize('NFC')
    .replace(/[<>:"/\\|?*\u0000-\u001F]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '')
    .slice(0, 110);

  if (!stem) stem = 'image';
  return `${stem}${ext}`;
}

/**
 * Strictly confines a relative path inside baseDir using path.resolve + trailing path.sep check.
 * Rejects absolute paths, null bytes, traversal segments, dotfiles, and the internal _variants folder.
 */
function resolveSafeImagePath(baseDir: string, relInput: string, allowVariants = false): string | null {
  if (!relInput || typeof relInput !== 'string') return null;
  const normalizedInput = relInput.replace(/\\/g, '/').trim();
  if (!normalizedInput || normalizedInput.includes('\0') || normalizedInput.startsWith('/')) {
    return null;
  }

  const parts = normalizedInput.split('/').filter(Boolean);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === '.' || part === '..' || part.startsWith('.')) return null;
    if (!allowVariants && part === VARIANTS_DIR_NAME) return null;
  }

  const baseResolved = path.resolve(baseDir);
  const resolved = path.resolve(baseResolved, ...parts);
  if (!resolved.startsWith(baseResolved + path.sep)) {
    return null;
  }
  return resolved;
}

/**
 * Verifies an existing filesystem entry does not escape baseDir through a symlink.
 */
function isRealPathInside(baseDir: string, targetPath: string): boolean {
  try {
    const realBase = fs.realpathSync(baseDir);
    const realTarget = fs.realpathSync(targetPath);
    return realTarget.startsWith(realBase + path.sep);
  } catch {
    return false;
  }
}

/**
 * Validates SVG markup safely: blocks scripts, active HTML embeds, inline event handlers,
 * javascript:/vbscript:/data:text/html URIs, and external entity/DOCTYPE declarations.
 */
function validateAndMeasureSvg(buffer: Buffer): { valid: boolean; width: number; height: number; error?: string } {
  const text = buffer.toString('utf-8').replace(/^\uFEFF/, '').trim();
  if (!text || text.length > 10 * 1024 * 1024) {
    return { valid: false, width: 0, height: 0, error: 'SVG file is empty or too large (max 10 MB).' };
  }
  if (!/(?:^<\?xml[\s\S]*?)?<svg[\s>]/i.test(text)) {
    return { valid: false, width: 0, height: 0, error: 'File does not contain valid SVG root markup.' };
  }

  const forbiddenPatterns: Array<{ re: RegExp; reason: string }> = [
    { re: /<!doctype|<!entity/i, reason: 'SVG contains disallowed DOCTYPE or ENTITY declarations.' },
    { re: /<\s*(script|foreignObject|iframe|object|embed|applet)\b/i, reason: 'SVG contains disallowed active elements.' },
    { re: /\son[a-z]+\s*=/i, reason: 'SVG contains disallowed inline event handlers.' },
    { re: /(?:javascript|vbscript)\s*:/i, reason: 'SVG contains disallowed script URI.' },
    { re: /data\s*:\s*text\/html/i, reason: 'SVG contains disallowed embedded HTML data URI.' },
  ];

  for (const rule of forbiddenPatterns) {
    if (rule.re.test(text)) {
      return { valid: false, width: 0, height: 0, error: rule.reason };
    }
  }

  const svgTagMatch = text.match(/<svg\b[^>]*>/i);
  const tag = svgTagMatch ? svgTagMatch[0] : '';

  let width = 0;
  let height = 0;
  const viewBoxMatch = tag.match(/\bviewBox\s*=\s*["']\s*[\d.\-+eE]+[\s,]+[\d.\-+eE]+[\s,]+([\d.]+)(?:[\s,]+)([\d.]+)\s*["']/i);
  if (viewBoxMatch) {
    width = Math.round(parseFloat(viewBoxMatch[1]) || 0);
    height = Math.round(parseFloat(viewBoxMatch[2]) || 0);
  }
  if (!width || !height) {
    const wMatch = tag.match(/\bwidth\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
    const hMatch = tag.match(/\bheight\s*=\s*["']\s*([\d.]+)(?:px)?\s*["']/i);
    if (wMatch) width = Math.round(parseFloat(wMatch[1]) || 0);
    if (hMatch) height = Math.round(parseFloat(hMatch[1]) || 0);
  }

  if (width <= 0 || height <= 0) {
    width = 1000;
    height = 1000;
  }

  return { valid: true, width, height };
}

function getUniqueDestPath(dirPath: string, desiredFilename: string): { fullPath: string; filename: string } {
  const ext = path.extname(desiredFilename);
  const stem = desiredFilename.slice(0, -ext.length);
  let candidate = desiredFilename;
  let counter = 2;
  while (fs.existsSync(path.join(dirPath, candidate))) {
    candidate = `${stem}-${counter}${ext}`;
    counter++;
  }
  return { fullPath: path.join(dirPath, candidate), filename: candidate };
}

function getVariantFolderRel(imageRelPath: string): string {
  const posix = toPosixPath(imageRelPath);
  const ext = path.extname(posix);
  const withoutExt = ext ? posix.slice(0, -ext.length) : posix;
  return `${VARIANTS_DIR_NAME}/${withoutExt}`;
}

function removeEmptyParentDirs(startDir: string, stopAtDir: string) {
  let current = path.resolve(startDir);
  const stop = path.resolve(stopAtDir);
  while (current !== stop && current.startsWith(stop + path.sep)) {
    try {
      const entries = fs.readdirSync(current);
      if (entries.length === 0) {
        fs.rmdirSync(current);
        current = path.dirname(current);
      } else {
        break;
      }
    } catch {
      break;
    }
  }
}

function findExistingVariants(imagesDir: string, imageRelPath: string): MediaVariantRecord[] {
  const variantRelDir = getVariantFolderRel(imageRelPath);
  const variantAbsDir = resolveSafeImagePath(imagesDir, variantRelDir, true);
  if (!variantAbsDir || !fs.existsSync(variantAbsDir)) return [];

  const results: MediaVariantRecord[] = [];
  try {
    const entries = fs.readdirSync(variantAbsDir);
    for (const file of entries) {
      const match = file.match(/^w(\d+)\.(webp|avif)$/i);
      if (!match) continue;
      const width = parseInt(match[1], 10);
      const format = match[2].toLowerCase() as 'webp' | 'avif';
      const absFile = path.join(variantAbsDir, file);
      if (!isRealPathInside(imagesDir, absFile)) continue;
      const stat = fs.statSync(absFile);
      if (!stat.isFile()) continue;
      const relFile = `${variantRelDir}/${file}`;
      results.push({
        width,
        height: 0,
        format,
        url: encodeRelPathToUrl(relFile),
        bytes: stat.size,
        storagePath: relFile,
      });
    }
  } catch {
    return [];
  }
  return results.sort((a, b) => a.width - b.width);
}

/**
 * Generates high-quality responsive WebP variants ONLY where beneficial (no upscaling,
 * preserves color profile via withMetadata(), skips variants >= 95% of original file size).
 */
async function generateResponsiveWebpVariants(
  imagesDir: string,
  imageRelPath: string,
  buffer: Buffer,
  origWidth: number,
  origHeight: number,
  detectedFormat: string,
  isAnimated: boolean
): Promise<MediaVariantRecord[]> {
  if (isAnimated || detectedFormat === 'svg' || origWidth <= 0 || origHeight <= 0) {
    return [];
  }

  const origBytes = buffer.length;
  const candidateWidths: number[] = RESPONSIVE_WIDTHS.filter((w) => w < origWidth);

  // Include a full-resolution WebP only when converting from a heavier format or large file
  const isAlreadyLightWebp = detectedFormat === 'webp' && origBytes <= 250 * 1024;
  if (origWidth <= 2400 && !isAlreadyLightWebp) {
    candidateWidths.push(origWidth);
  } else if (origWidth > 2400 && !isAlreadyLightWebp && candidateWidths.length === 0) {
    candidateWidths.push(2400);
  }

  const uniqueWidths = Array.from(new Set(candidateWidths)).sort((a, b) => a - b);
  if (uniqueWidths.length === 0) return [];

  const variantRelDir = getVariantFolderRel(imageRelPath);
  const variantAbsDir = resolveSafeImagePath(imagesDir, variantRelDir, true);
  if (!variantAbsDir) return [];

  const created: MediaVariantRecord[] = [];
  for (const targetW of uniqueWidths) {
    const targetH = Math.max(1, Math.round((origHeight * targetW) / origWidth));
    try {
      const webpBuf = await sharp(buffer)
        .rotate()
        .resize({ width: targetW, withoutEnlargement: true, kernel: 'lanczos3' })
        .withMetadata()
        .webp({ quality: 92, alphaQuality: 98, effort: 4, smartSubsample: true })
        .toBuffer();

      // Avoid generating unnecessary duplicates when WebP does not meaningfully save bytes
      if (webpBuf.length >= origBytes * 0.95) {
        continue;
      }

      if (!fs.existsSync(variantAbsDir)) {
        fs.mkdirSync(variantAbsDir, { recursive: true });
      }

      const fileName = `w${targetW}.webp`;
      const absOut = path.join(variantAbsDir, fileName);
      if (!absOut.startsWith(path.resolve(imagesDir) + path.sep)) continue;
      fs.writeFileSync(absOut, webpBuf);

      const relOut = `${variantRelDir}/${fileName}`;
      created.push({
        width: targetW,
        height: targetH,
        format: 'webp',
        url: encodeRelPathToUrl(relOut),
        bytes: webpBuf.length,
        storagePath: relOut,
      });
    } catch (err) {
      console.warn(`[Media] WebP variant skipped for ${imageRelPath} (${targetW}w):`, err);
    }
  }

  return created;
}

/**
 * Verifies a Firebase Auth ID token via Google Identity Toolkit REST API
 * and confirms the caller is the verified portfolio administrator.
 */
async function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'Administrator sign-in required.' });
    }
    const idToken = authHeader.slice('Bearer '.length).trim();
    if (!idToken || idToken.length > 4096) {
      return res.status(401).json({ error: 'Invalid authentication token.' });
    }
    if (!firebaseConfig.apiKey) {
      return res.status(503).json({ error: 'Firebase authentication is not configured on the server.' });
    }

    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );

    if (!lookupRes.ok) {
      return res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    }

    const lookupJson = (await lookupRes.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
    };
    const user = lookupJson.users?.[0];
    if (!user || !user.localId || user.disabled) {
      return res.status(401).json({ error: 'User account not found or disabled.' });
    }

    const email = (user.email || '').toLowerCase();
    const emailVerified = Boolean(user.emailVerified);

    if (!emailVerified || email !== ADMIN_EMAIL) {
      return res.status(403).json({
        error: `Administrator access is restricted to verified account ${ADMIN_EMAIL}.`,
      });
    }

    req.adminUser = { uid: user.localId, email, emailVerified };
    next();
  } catch (err) {
    console.error('[Auth] Admin verification failed:', err);
    return res.status(500).json({ error: 'Failed to verify administrator credentials.' });
  }
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
    files: 1,
  },
});

async function startServer() {
  const app = express();
  const PORT = process.env.PORT || 3000;
  const isProd = process.env.NODE_ENV === 'production';

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const storageFilePath = path.join(dataDir, 'portfolio-state.json');
  const mediaMetaPath = path.join(dataDir, 'media-metadata.json');

  const publicImagesDir = path.resolve(process.cwd(), 'public/images');
  const distImagesDir = path.resolve(process.cwd(), 'dist/images');
  if (!isProd && !fs.existsSync(publicImagesDir)) {
    fs.mkdirSync(publicImagesDir, { recursive: true });
  }
  const readImagesDir = isProd && fs.existsSync(distImagesDir) ? distImagesDir : publicImagesDir;

  function loadMediaMeta(): Record<string, SidecarMediaMeta> {
    try {
      if (fs.existsSync(mediaMetaPath)) {
        const parsed = JSON.parse(fs.readFileSync(mediaMetaPath, 'utf-8'));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, SidecarMediaMeta>;
        }
      }
    } catch (err) {
      console.warn('[Media] Failed reading media-metadata.json:', err);
    }
    return {};
  }

  function saveMediaMeta(meta: Record<string, SidecarMediaMeta>) {
    try {
      fs.writeFileSync(mediaMetaPath, JSON.stringify(meta, null, 2), 'utf-8');
    } catch (err) {
      console.error('[Media] Failed saving media-metadata.json:', err);
    }
  }

  function requireWritablePreview(_req: Request, res: Response, next: NextFunction) {
    if (isProd) {
      return res.status(403).json({
        error:
          'This live published site cannot permanently save files to disk. Upload, rename, move, or delete images inside the Google AI Studio preview workspace, then republish.',
      });
    }
    next();
  }

  // Serve project-local /images with hardened headers for SVGs
  app.use(
    '/images',
    (req: Request, res: Response, next: NextFunction) => {
      if (req.path.toLowerCase().endsWith('.svg')) {
        res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
        res.setHeader('X-Content-Type-Options', 'nosniff');
      }
      next();
    },
    express.static(readImagesDir, { maxAge: isProd ? '7d' : 0 })
  );

  async function inspectImageFile(absPath: string, relPath: string, stat: fs.Stats) {
    const cacheKey = relPath;
    const cached = dimensionCache.get(cacheKey);
    if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      return cached;
    }

    const ext = path.extname(relPath).toLowerCase();
    let width = 0;
    let height = 0;
    let mimeType = EXT_TO_MIME[ext] || 'image/png';

    try {
      if (ext === '.svg') {
        const buf = fs.readFileSync(absPath);
        const svgInfo = validateAndMeasureSvg(buf);
        width = svgInfo.width;
        height = svgInfo.height;
        mimeType = 'image/svg+xml';
      } else {
        const meta = await sharp(absPath, { limitInputPixels: 200_000_000 }).metadata();
        const rawW = meta.width || 0;
        const rawH = meta.height || 0;
        const orientation = meta.orientation || 1;
        const rotated = orientation >= 5 && orientation <= 8;
        width = rotated ? rawH : rawW;
        height = rotated ? rawW : rawH;
        const fmt = (meta.format || '').toLowerCase();
        if (FORMAT_TO_MIME[fmt]) mimeType = FORMAT_TO_MIME[fmt];
      }
    } catch {
      width = 0;
      height = 0;
    }

    const info: CachedDimensionInfo = {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      width,
      height,
      mimeType,
    };
    dimensionCache.set(cacheKey, info);
    return info;
  }

  async function buildAssetFromFile(
    baseDir: string,
    relPath: string,
    metaMap: Record<string, SidecarMediaMeta>
  ) {
    const absPath = resolveSafeImagePath(baseDir, relPath, false);
    if (!absPath || !fs.existsSync(absPath) || !isRealPathInside(baseDir, absPath)) return null;
    const stat = fs.statSync(absPath);
    if (!stat.isFile()) return null;

    const ext = path.extname(relPath).toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext)) return null;

    const info = await inspectImageFile(absPath, relPath, stat);
    const posixRel = toPosixPath(relPath);
    const filename = path.posix.basename(posixRel);
    const dirPart = path.posix.dirname(posixRel);
    const folder = dirPart === '.' ? 'root' : dirPart;
    const sidecar = metaMap[posixRel];

    // Prefer disk-verified variants so manual deletions/renames never leave broken srcset entries
    const diskVariants = findExistingVariants(baseDir, posixRel).map((dv) => {
      const recorded = sidecar?.variants?.find(
        (sv) => sv.width === dv.width && sv.format === dv.format
      );
      return {
        ...dv,
        height:
          recorded?.height ||
          (info.width > 0 && info.height > 0
            ? Math.max(1, Math.round((info.height * dv.width) / info.width))
            : 0),
      };
    });

    const createdAt = sidecar?.createdAt || stat.birthtime.toISOString();
    const updatedAt = sidecar?.updatedAt || stat.mtime.toISOString();
    const width = info.width || 0;
    const height = info.height || 0;

    return {
      id: sidecar?.id || idForRelPath(posixRel),
      filename,
      originalFilename: sidecar?.originalFilename || filename,
      folder,
      mimeType: info.mimeType,
      bytes: stat.size,
      width,
      height,
      aspectRatio: height > 0 ? Number((width / height).toFixed(4)) : 1,
      storageProvider: 'local-files' as const,
      originalUrl: encodeRelPathToUrl(posixRel),
      storagePath: posixRel,
      variants: diskVariants,
      alt: sidecar?.alt || '',
      caption: sidecar?.caption || '',
      uploadedByUid: sidecar?.uploadedByUid || 'local',
      createdAt,
      updatedAt,
    };
  }

  function scanImageFilesRecursive(rootDir: string, currentDir = rootDir, out: string[] = []): string[] {
    if (!fs.existsSync(currentDir)) return out;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.name === VARIANTS_DIR_NAME) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (!isRealPathInside(rootDir, fullPath)) continue;
      if (entry.isDirectory()) {
        scanImageFilesRecursive(rootDir, fullPath, out);
      } else if (entry.isFile()) {
        const ext = path.extname(entry.name).toLowerCase();
        if (ALLOWED_EXTENSIONS.has(ext)) {
          out.push(toPosixPath(path.relative(rootDir, fullPath)));
        }
      }
    }
    return out;
  }

  // Health check
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Local project-file storage status
  app.get('/api/media/status', (_req: Request, res: Response) => {
    const files = scanImageFilesRecursive(readImagesDir);
    let totalBytes = 0;
    for (const rel of files) {
      const abs = resolveSafeImagePath(readImagesDir, rel, false);
      if (abs && fs.existsSync(abs)) {
        try {
          totalBytes += fs.statSync(abs).size;
        } catch {
          // ignore unreadable entry
        }
      }
    }

    res.json({
      provider: 'local-files',
      baseDir: '/public/images',
      writable: !isProd,
      isProduction: isProd,
      sharpEnabled: true,
      maxFileSizeBytes: MAX_UPLOAD_BYTES,
      allowedMimeTypes: ALLOWED_MIME_TYPES,
      totalFiles: files.length,
      totalBytes,
    });
  });

  // GET /api/media/list — recursively scans /public/images/ (read-only, works in dev & production)
  app.get('/api/media/list', async (_req: Request, res: Response) => {
    try {
      const metaMap = loadMediaMeta();
      const relPaths = scanImageFilesRecursive(readImagesDir);
      const assets = [];

      for (const rel of relPaths) {
        const asset = await buildAssetFromFile(readImagesDir, rel, metaMap);
        if (asset) assets.push(asset);
      }

      assets.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

      return res.json({
        assets,
        baseDir: '/public/images',
        writable: !isProd,
      });
    } catch (err) {
      console.error('[Media] Error scanning local images:', err);
      return res.status(500).json({ error: 'Failed to scan /public/images directory.' });
    }
  });

  /**
   * POST /api/media/upload (Admin only, preview workspace only)
   * Saves untouched original bytes inside /public/images/<folder>/<filename>
   * and generates high-quality responsive WebP copies only where beneficial.
   */
  app.post(
    '/api/media/upload',
    requireWritablePreview,
    requireAdmin,
    upload.single('file'),
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const file = req.file;
        if (!file || !file.buffer || file.buffer.length === 0) {
          return res.status(400).json({ error: 'No image file provided.' });
        }

        const requestedFolder = typeof req.body?.folder === 'string' ? req.body.folder : 'general';
        const folder = sanitizeFolderName(requestedFolder);
        const origExt = path.extname(file.originalname || '').toLowerCase();
        const isSvgAttempt = file.mimetype === 'image/svg+xml' || origExt === '.svg';

        let width = 0;
        let height = 0;
        let detectedFormat = '';
        let isAnimated = false;

        if (isSvgAttempt) {
          const svgCheck = validateAndMeasureSvg(file.buffer);
          if (!svgCheck.valid) {
            return res.status(400).json({ error: svgCheck.error || 'Invalid SVG file.' });
          }
          width = svgCheck.width;
          height = svgCheck.height;
          detectedFormat = 'svg';
        } else {
          const meta = await sharp(file.buffer, {
            failOn: 'error',
            limitInputPixels: 200_000_000,
          }).metadata();
          detectedFormat = (meta.format || '').toLowerCase();
          if (!ALLOWED_RASTER_FORMATS.has(detectedFormat)) {
            return res.status(400).json({
              error: 'Unsupported image format. Allowed: JPG, PNG, WebP, AVIF, GIF, SVG.',
            });
          }
          const orientation = meta.orientation || 1;
          const rotated = orientation >= 5 && orientation <= 8;
          width = rotated ? meta.height || 0 : meta.width || 0;
          height = rotated ? meta.width || 0 : meta.height || 0;
          isAnimated = Boolean(meta.pages && meta.pages > 1);
          if (width <= 0 || height <= 0) {
            return res.status(400).json({ error: 'Could not read valid image dimensions.' });
          }
        }

        const targetDir =
          folder === 'root'
            ? publicImagesDir
            : resolveSafeImagePath(publicImagesDir, folder, false);
        if (!targetDir) {
          return res.status(400).json({ error: 'Invalid project folder name.' });
        }
        if (!fs.existsSync(targetDir)) {
          fs.mkdirSync(targetDir, { recursive: true });
        }

        const safeName = sanitizeDiskFilename(file.originalname, FORMAT_TO_EXT[detectedFormat] || '.png');
        const { fullPath, filename } = getUniqueDestPath(targetDir, safeName);
        if (!fullPath.startsWith(path.resolve(publicImagesDir) + path.sep)) {
          return res.status(400).json({ error: 'Invalid destination path.' });
        }

        // Write untouched full-resolution original binary directly to disk
        fs.writeFileSync(fullPath, file.buffer);

        const relPath = toPosixPath(path.relative(publicImagesDir, fullPath));

        // Automatically generate high-quality responsive WebP variants where beneficial
        const variants = await generateResponsiveWebpVariants(
          publicImagesDir,
          relPath,
          file.buffer,
          width,
          height,
          detectedFormat,
          isAnimated
        );

        const now = new Date().toISOString();
        const metaMap = loadMediaMeta();
        metaMap[relPath] = {
          id: idForRelPath(relPath),
          originalFilename: file.originalname.slice(0, 200),
          alt: typeof req.body?.alt === 'string' ? req.body.alt.slice(0, 500) : '',
          caption: typeof req.body?.caption === 'string' ? req.body.caption.slice(0, 1000) : '',
          uploadedByUid: req.adminUser?.uid || 'admin',
          createdAt: now,
          updatedAt: now,
          variants,
        };
        saveMediaMeta(metaMap);

        dimensionCache.delete(relPath);
        const asset = await buildAssetFromFile(publicImagesDir, relPath, metaMap);
        if (!asset) {
          return res.status(500).json({ error: 'Saved file could not be read back.' });
        }

        return res.status(201).json({ asset });
      } catch (err) {
        console.error('[Media] Local upload error:', err);
        return res.status(400).json({
          error:
            'Could not save image file. Verify it is a valid, uncorrupted JPG, PNG, WebP, AVIF, GIF, or SVG.',
        });
      }
    }
  );

  /**
   * POST /api/media/optimize (Admin only, preview workspace only)
   * Generates responsive WebP copies for an existing file in /public/images/
   * without touching or overwriting the original file.
   */
  app.post(
    '/api/media/optimize',
    requireWritablePreview,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const storagePath = typeof req.body?.storagePath === 'string' ? req.body.storagePath : '';
        const absPath = resolveSafeImagePath(publicImagesDir, storagePath, false);
        if (!absPath || !fs.existsSync(absPath) || !isRealPathInside(publicImagesDir, absPath)) {
          return res.status(404).json({ error: 'Image file not found in /public/images.' });
        }

        const ext = path.extname(absPath).toLowerCase();
        if (ext === '.svg') {
          return res.status(400).json({ error: 'SVG files are vector graphics and do not need WebP conversion.' });
        }

        const buffer = fs.readFileSync(absPath);
        const meta = await sharp(buffer, { failOn: 'error', limitInputPixels: 200_000_000 }).metadata();
        const detectedFormat = (meta.format || '').toLowerCase();
        if (!ALLOWED_RASTER_FORMATS.has(detectedFormat)) {
          return res.status(400).json({ error: 'Unsupported raster image format.' });
        }
        const orientation = meta.orientation || 1;
        const rotated = orientation >= 5 && orientation <= 8;
        const width = rotated ? meta.height || 0 : meta.width || 0;
        const height = rotated ? meta.width || 0 : meta.height || 0;
        const isAnimated = Boolean(meta.pages && meta.pages > 1);

        const relPath = toPosixPath(path.relative(publicImagesDir, absPath));
        const variants = await generateResponsiveWebpVariants(
          publicImagesDir,
          relPath,
          buffer,
          width,
          height,
          detectedFormat,
          isAnimated
        );

        const metaMap = loadMediaMeta();
        const now = new Date().toISOString();
        metaMap[relPath] = {
          ...(metaMap[relPath] || { id: idForRelPath(relPath), createdAt: now }),
          updatedAt: now,
          variants,
        };
        saveMediaMeta(metaMap);

        const asset = await buildAssetFromFile(publicImagesDir, relPath, metaMap);
        return res.json({ asset, generatedCount: variants.length });
      } catch (err) {
        console.error('[Media] Optimize error:', err);
        return res.status(500).json({ error: 'Failed to generate responsive WebP versions.' });
      }
    }
  );

  /**
   * PATCH /api/media/update (Admin only, preview workspace only)
   * Renames or moves a file (plus its responsive WebP variants) inside /public/images/
   * and updates its alt text / caption in data/media-metadata.json.
   */
  app.patch(
    '/api/media/update',
    requireWritablePreview,
    requireAdmin,
    async (req: AuthenticatedRequest, res: Response) => {
      try {
        const storagePath = typeof req.body?.storagePath === 'string' ? req.body.storagePath : '';
        const absOld = resolveSafeImagePath(publicImagesDir, storagePath, false);
        if (!absOld || !fs.existsSync(absOld) || !isRealPathInside(publicImagesDir, absOld)) {
          return res.status(404).json({ error: 'Image file not found in /public/images.' });
        }

        const oldRel = toPosixPath(path.relative(publicImagesDir, absOld));
        const oldDirPart = path.posix.dirname(oldRel);
        const oldFolder = oldDirPart === '.' ? 'root' : oldDirPart;
        const oldFilename = path.posix.basename(oldRel);
        const oldExt = path.extname(oldFilename).toLowerCase();

        const targetFolder =
          typeof req.body?.folder === 'string' ? sanitizeFolderName(req.body.folder) : oldFolder;
        const requestedName =
          typeof req.body?.filename === 'string' && req.body.filename.trim()
            ? sanitizeDiskFilename(
                path.extname(req.body.filename.trim())
                  ? req.body.filename.trim()
                  : `${req.body.filename.trim()}${oldExt}`,
                oldExt
              )
            : oldFilename;

        // Preserve original file extension when renaming so image format stays truthful
        const nameWithOrigExt =
          path.extname(requestedName).toLowerCase() === oldExt
            ? requestedName
            : `${requestedName.slice(0, -path.extname(requestedName).length)}${oldExt}`;

        const targetDir =
          targetFolder === 'root'
            ? publicImagesDir
            : resolveSafeImagePath(publicImagesDir, targetFolder, false);
        if (!targetDir) {
          return res.status(400).json({ error: 'Invalid destination folder.' });
        }

        let newAbs = path.join(targetDir, nameWithOrigExt);
        if (!newAbs.startsWith(path.resolve(publicImagesDir) + path.sep)) {
          return res.status(400).json({ error: 'Invalid destination path.' });
        }

        const movingOrRenaming = path.resolve(newAbs) !== path.resolve(absOld);
        if (movingOrRenaming) {
          if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
          }
          if (fs.existsSync(newAbs)) {
            const unique = getUniqueDestPath(targetDir, nameWithOrigExt);
            newAbs = unique.fullPath;
          }
          fs.renameSync(absOld, newAbs);
          removeEmptyParentDirs(path.dirname(absOld), publicImagesDir);
        }

        const newRel = toPosixPath(path.relative(publicImagesDir, newAbs));

        // Move matching responsive _variants folder alongside the original
        const oldVarRel = getVariantFolderRel(oldRel);
        const newVarRel = getVariantFolderRel(newRel);
        if (movingOrRenaming) {
          const oldVarAbs = resolveSafeImagePath(publicImagesDir, oldVarRel, true);
          const newVarAbs = resolveSafeImagePath(publicImagesDir, newVarRel, true);
          if (oldVarAbs && newVarAbs && fs.existsSync(oldVarAbs)) {
            fs.mkdirSync(path.dirname(newVarAbs), { recursive: true });
            fs.renameSync(oldVarAbs, newVarAbs);
            removeEmptyParentDirs(path.dirname(oldVarAbs), path.join(publicImagesDir, VARIANTS_DIR_NAME));
          }
        }

        const metaMap = loadMediaMeta();
        const existingMeta = metaMap[oldRel];
        const now = new Date().toISOString();

        const updatedVariants = findExistingVariants(publicImagesDir, newRel).map((dv) => {
          const prev = existingMeta?.variants?.find(
            (v) => v.width === dv.width && v.format === dv.format
          );
          return { ...dv, height: prev?.height || dv.height };
        });

        const nextMeta: SidecarMediaMeta = {
          id: existingMeta?.id || idForRelPath(newRel),
          originalFilename: existingMeta?.originalFilename || oldFilename,
          alt:
            typeof req.body?.alt === 'string'
              ? req.body.alt.slice(0, 500)
              : existingMeta?.alt || '',
          caption:
            typeof req.body?.caption === 'string'
              ? req.body.caption.slice(0, 1000)
              : existingMeta?.caption || '',
          uploadedByUid: existingMeta?.uploadedByUid || req.adminUser?.uid || 'admin',
          createdAt: existingMeta?.createdAt || now,
          updatedAt: now,
          variants: updatedVariants,
        };

        if (newRel !== oldRel) {
          delete metaMap[oldRel];
          dimensionCache.delete(oldRel);
        }
        metaMap[newRel] = nextMeta;
        saveMediaMeta(metaMap);

        const asset = await buildAssetFromFile(publicImagesDir, newRel, metaMap);
        return res.json({
          asset,
          previousUrl: encodeRelPathToUrl(oldRel),
          newUrl: encodeRelPathToUrl(newRel),
          previousPath: oldRel,
          newPath: newRel,
        });
      } catch (err) {
        console.error('[Media] Update/rename/move error:', err);
        return res.status(500).json({ error: 'Failed to update image file.' });
      }
    }
  );

  /**
   * DELETE /api/media/delete (Admin only, preview workspace only)
   * Deletes the original file and its generated responsive variants strictly inside /public/images/.
   */
  app.delete(
    '/api/media/delete',
    requireWritablePreview,
    requireAdmin,
    (req: AuthenticatedRequest, res: Response) => {
      try {
        const storagePath =
          typeof req.body?.storagePath === 'string'
            ? req.body.storagePath
            : typeof req.query?.storagePath === 'string'
            ? req.query.storagePath
            : '';

        const absPath = resolveSafeImagePath(publicImagesDir, storagePath, false);
        if (!absPath || !fs.existsSync(absPath) || !isRealPathInside(publicImagesDir, absPath)) {
          return res.status(404).json({ error: 'Image file not found in /public/images.' });
        }

        const relPath = toPosixPath(path.relative(publicImagesDir, absPath));
        fs.unlinkSync(absPath);
        removeEmptyParentDirs(path.dirname(absPath), publicImagesDir);

        // Remove generated responsive WebP variants folder if present
        const varRelDir = getVariantFolderRel(relPath);
        const varAbsDir = resolveSafeImagePath(publicImagesDir, varRelDir, true);
        if (varAbsDir && fs.existsSync(varAbsDir) && isRealPathInside(publicImagesDir, varAbsDir)) {
          fs.rmSync(varAbsDir, { recursive: true, force: true });
          const variantsRoot = path.join(publicImagesDir, VARIANTS_DIR_NAME);
          if (fs.existsSync(variantsRoot)) {
            removeEmptyParentDirs(path.dirname(varAbsDir), variantsRoot);
            if (fs.readdirSync(variantsRoot).length === 0) {
              fs.rmdirSync(variantsRoot);
            }
          }
        }

        const metaMap = loadMediaMeta();
        if (metaMap[relPath]) {
          delete metaMap[relPath];
          saveMediaMeta(metaMap);
        }
        dimensionCache.delete(relPath);

        return res.json({ success: true, deletedPath: relPath });
      } catch (err) {
        console.error('[Media] Delete error:', err);
        return res.status(500).json({ error: 'Failed to delete image file.' });
      }
    }
  );

  // API: Get portfolio state from disk (read-only public fallback)
  app.get('/api/portfolio', (_req: Request, res: Response) => {
    try {
      if (fs.existsSync(storageFilePath)) {
        const raw = fs.readFileSync(storageFilePath, 'utf-8');
        const data = JSON.parse(raw);
        return res.json({ data, source: 'disk' });
      }
      return res.json({ data: null, source: 'none' });
    } catch (err) {
      console.error('[Portfolio] Error reading portfolio state:', err);
      return res.status(500).json({ error: 'Failed to read portfolio state' });
    }
  });

  // API: Save portfolio state to disk (Admin only)
  app.post('/api/portfolio', requireAdmin, (req: AuthenticatedRequest, res: Response) => {
    try {
      const { data } = req.body;
      if (!data || typeof data !== 'object') {
        return res.status(400).json({ error: 'No valid data provided in request body' });
      }
      fs.writeFileSync(storageFilePath, JSON.stringify(data, null, 2), 'utf-8');
      return res.json({ success: true, timestamp: Date.now() });
    } catch (err) {
      console.error('[Portfolio] Error writing portfolio state:', err);
      return res.status(500).json({ error: 'Failed to save portfolio state' });
    }
  });

  // API: Reset portfolio state on disk (Admin only)
  app.post('/api/reset-portfolio', requireAdmin, (_req: AuthenticatedRequest, res: Response) => {
    try {
      if (fs.existsSync(storageFilePath)) {
        fs.unlinkSync(storageFilePath);
      }
      return res.json({ success: true, message: 'Portfolio state reset on disk' });
    } catch (err) {
      console.error('[Portfolio] Error resetting portfolio state:', err);
      return res.status(500).json({ error: 'Failed to reset portfolio state' });
    }
  });

  // Handle multer upload errors cleanly
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      'code' in err &&
      (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
    ) {
      return res.status(413).json({ error: 'Image file exceeds the 50 MB upload limit.' });
    }
    next(err);
  });

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : undefined,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.resolve(process.cwd(), 'dist')));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(process.cwd(), 'dist/index.html'));
    });
  }

  app.listen(Number(PORT), '0.0.0.0', () => {
    console.log(
      `Portfolio server running at http://0.0.0.0:${PORT} [${isProd ? 'production' : 'development'}]`
    );
  });
}

startServer().catch((err) => {
  console.error('Fatal error starting server:', err);
  process.exit(1);
});
