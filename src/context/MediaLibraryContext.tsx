import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { useAuth } from './AuthContext';
import { useEditor } from './EditorContext';
import type { MediaAsset, MediaStorageStatus, MediaUploadItem } from '../types/media';
import {
  fetchLocalMediaAssets,
  fetchMediaStorageStatus,
  uploadMediaAsset,
  updateLocalMediaAsset,
  optimizeLocalMediaAsset,
  deleteLocalMediaAsset,
} from '../utils/imageUpload';
import { sanitizeFolderId, normalizeComparableImageUrl } from '../utils/mediaUrl';

export interface OpenMediaLibraryOptions {
  mode?: 'browse' | 'select';
  folder?: string;
  onSelect?: (asset: MediaAsset) => void;
}

interface MediaLibraryContextType {
  assets: MediaAsset[];
  isLoading: boolean;
  loadError: string | null;
  storageStatus: MediaStorageStatus | null;
  uploads: MediaUploadItem[];
  isOpen: boolean;
  mode: 'browse' | 'select';
  initialFolder: string;
  openMediaLibrary: (options?: OpenMediaLibraryOptions) => void;
  closeMediaLibrary: () => void;
  selectAsset: (asset: MediaAsset) => void;
  refreshAssets: () => Promise<void>;
  uploadFiles: (files: FileList | File[], folder?: string) => Promise<MediaAsset[]>;
  clearCompletedUploads: () => void;
  renameAsset: (asset: MediaAsset, newFilename: string) => Promise<MediaAsset | undefined>;
  moveAssetToFolder: (asset: MediaAsset, folder: string) => Promise<void>;
  updateAssetMeta: (
    asset: MediaAsset,
    meta: { alt?: string; caption?: string }
  ) => Promise<void>;
  optimizeAsset: (asset: MediaAsset) => Promise<number>;
  deleteAsset: (asset: MediaAsset) => Promise<void>;
  findAssetById: (mediaId?: string) => MediaAsset | undefined;
  findAssetByUrl: (url?: string) => MediaAsset | undefined;
}

const MediaLibraryContext = createContext<MediaLibraryContextType | null>(null);

/**
 * Recursively updates exact image URL references inside a project/profile object
 * when a file is renamed or moved inside /public/images/ so links never break.
 */
function replaceMatchingImageUrls<T>(node: T, oldUrl: string, newUrl: string): T {
  const normOld = normalizeComparableImageUrl(oldUrl);
  if (!normOld || oldUrl === newUrl) return node;

  const visit = (value: unknown): unknown => {
    if (typeof value === 'string') {
      return normalizeComparableImageUrl(value) === normOld ? newUrl : value;
    }
    if (Array.isArray(value)) {
      let changed = false;
      const next = value.map((item) => {
        const res = visit(item);
        if (res !== item) changed = true;
        return res;
      });
      return changed ? next : value;
    }
    if (value && typeof value === 'object') {
      let changed = false;
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        const res = visit(v);
        if (res !== v) changed = true;
        out[k] = res;
      }
      return changed ? out : value;
    }
    return value;
  };

  return visit(node) as T;
}

export const MediaLibraryProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isVerifiedAdmin, openAuthModal } = useAuth();
  const { portfolioState, updateProfile, updateProject } = useEditor();

  const [assets, setAssets] = useState<MediaAsset[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<MediaStorageStatus | null>(null);
  const [uploads, setUploads] = useState<MediaUploadItem[]>([]);

  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [mode, setMode] = useState<'browse' | 'select'>('browse');
  const [initialFolder, setInitialFolder] = useState<string>('all');
  const [onSelectCallback, setOnSelectCallback] = useState<((asset: MediaAsset) => void) | null>(
    null
  );

  const refreshAssets = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const list = await fetchLocalMediaAssets();
      setAssets(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLoadError(msg);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAssets();
    fetchMediaStorageStatus().then(setStorageStatus).catch(() => {});
  }, [refreshAssets]);

  const openMediaLibrary = useCallback(
    (options?: OpenMediaLibraryOptions) => {
      setMode(options?.mode || 'browse');
      setInitialFolder(options?.folder || 'all');
      setOnSelectCallback(() => options?.onSelect || null);
      setIsOpen(true);
      refreshAssets();
      fetchMediaStorageStatus(true).then(setStorageStatus).catch(() => {});
    },
    [refreshAssets]
  );

  const closeMediaLibrary = useCallback(() => {
    setIsOpen(false);
    setOnSelectCallback(null);
  }, []);

  const selectAsset = useCallback(
    (asset: MediaAsset) => {
      if (onSelectCallback) {
        onSelectCallback(asset);
      }
      setIsOpen(false);
      setOnSelectCallback(null);
    },
    [onSelectCallback]
  );

  const ensureVerifiedAdmin = useCallback((): boolean => {
    if (!isVerifiedAdmin) {
      openAuthModal();
      return false;
    }
    return true;
  }, [isVerifiedAdmin, openAuthModal]);

  const syncPortfolioReferencesAfterMove = useCallback(
    (previousUrl: string, newUrl: string) => {
      if (!previousUrl || !newUrl || previousUrl === newUrl) return;
      const updatedProfile = replaceMatchingImageUrls(portfolioState.profile, previousUrl, newUrl);
      if (updatedProfile !== portfolioState.profile) {
        updateProfile(updatedProfile);
      }
      for (const project of portfolioState.projects) {
        const replaced = replaceMatchingImageUrls(project, previousUrl, newUrl);
        if (replaced !== project) {
          updateProject(project.id, (prev) =>
            replaceMatchingImageUrls(prev, previousUrl, newUrl)
          );
        }
      }
    },
    [portfolioState, updateProfile, updateProject]
  );

  const uploadFiles = useCallback(
    async (files: FileList | File[], folderInput = 'general'): Promise<MediaAsset[]> => {
      const fileArray = Array.from(files);
      if (fileArray.length === 0) return [];

      if (!ensureVerifiedAdmin()) {
        throw new Error('Please sign in as the verified administrator before uploading images.');
      }

      const folder = sanitizeFolderId(folderInput);
      const queueItems: MediaUploadItem[] = fileArray.map((file, idx) => ({
        id: `up_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
        filename: file.name,
        size: file.size,
        folder,
        progress: 0,
        status: 'queued',
      }));

      setUploads((prev) => [...queueItems, ...prev]);

      const completedAssets: MediaAsset[] = [];

      // Upload up to 3 files simultaneously for responsive batch uploads
      const concurrency = 3;
      let cursor = 0;

      const worker = async () => {
        while (cursor < fileArray.length) {
          const index = cursor++;
          const file = fileArray[index];
          const item = queueItems[index];

          try {
            setUploads((prev) =>
              prev.map((u) => (u.id === item.id ? { ...u, status: 'processing', progress: 5 } : u))
            );

            const asset = await uploadMediaAsset(file, {
              folder,
              onProgress: (progress, stage) => {
                setUploads((prev) =>
                  prev.map((u) => (u.id === item.id ? { ...u, status: stage, progress } : u))
                );
              },
            });

            completedAssets.push(asset);
            setAssets((prev) => [asset, ...prev.filter((a) => a.storagePath !== asset.storagePath)]);
            setUploads((prev) =>
              prev.map((u) =>
                u.id === item.id ? { ...u, status: 'done', progress: 100, asset } : u
              )
            );
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Upload failed.';
            setUploads((prev) =>
              prev.map((u) => (u.id === item.id ? { ...u, status: 'error', error: msg } : u))
            );
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(concurrency, fileArray.length) }, () => worker())
      );

      fetchMediaStorageStatus(true).then(setStorageStatus).catch(() => {});
      return completedAssets;
    },
    [ensureVerifiedAdmin]
  );

  const clearCompletedUploads = useCallback(() => {
    setUploads((prev) =>
      prev.filter((u) => u.status === 'queued' || u.status === 'processing' || u.status === 'uploading')
    );
  }, []);

  const renameAsset = useCallback(
    async (asset: MediaAsset, newFilename: string): Promise<MediaAsset | undefined> => {
      if (!ensureVerifiedAdmin()) return undefined;
      const res = await updateLocalMediaAsset({
        storagePath: asset.storagePath,
        filename: newFilename.trim(),
      });
      setAssets((prev) => prev.map((a) => (a.storagePath === asset.storagePath ? res.asset : a)));
      syncPortfolioReferencesAfterMove(res.previousUrl, res.newUrl);
      return res.asset;
    },
    [ensureVerifiedAdmin, syncPortfolioReferencesAfterMove]
  );

  const moveAssetToFolder = useCallback(
    async (asset: MediaAsset, folderInput: string) => {
      if (!ensureVerifiedAdmin()) return;
      const folder = sanitizeFolderId(folderInput);
      const res = await updateLocalMediaAsset({
        storagePath: asset.storagePath,
        folder,
      });
      setAssets((prev) => prev.map((a) => (a.storagePath === asset.storagePath ? res.asset : a)));
      syncPortfolioReferencesAfterMove(res.previousUrl, res.newUrl);
    },
    [ensureVerifiedAdmin, syncPortfolioReferencesAfterMove]
  );

  const updateAssetMeta = useCallback(
    async (asset: MediaAsset, meta: { alt?: string; caption?: string }) => {
      if (!ensureVerifiedAdmin()) return;
      const res = await updateLocalMediaAsset({
        storagePath: asset.storagePath,
        alt: meta.alt,
        caption: meta.caption,
      });
      setAssets((prev) => prev.map((a) => (a.storagePath === asset.storagePath ? res.asset : a)));
    },
    [ensureVerifiedAdmin]
  );

  const optimizeAsset = useCallback(
    async (asset: MediaAsset): Promise<number> => {
      if (!ensureVerifiedAdmin()) return 0;
      const { asset: updated, generatedCount } = await optimizeLocalMediaAsset(asset.storagePath);
      setAssets((prev) => prev.map((a) => (a.storagePath === asset.storagePath ? updated : a)));
      return generatedCount;
    },
    [ensureVerifiedAdmin]
  );

  const deleteAsset = useCallback(
    async (asset: MediaAsset) => {
      if (!ensureVerifiedAdmin()) return;
      await deleteLocalMediaAsset(asset);
      setAssets((prev) => prev.filter((a) => a.storagePath !== asset.storagePath));
      fetchMediaStorageStatus(true).then(setStorageStatus).catch(() => {});
    },
    [ensureVerifiedAdmin]
  );

  const findAssetById = useCallback(
    (mediaId?: string) => (mediaId ? assets.find((a) => a.id === mediaId) : undefined),
    [assets]
  );

  const findAssetByUrl = useCallback(
    (url?: string) => {
      if (!url) return undefined;
      const norm = normalizeComparableImageUrl(url);
      return assets.find((a) => normalizeComparableImageUrl(a.originalUrl) === norm);
    },
    [assets]
  );

  return (
    <MediaLibraryContext.Provider
      value={{
        assets,
        isLoading,
        loadError,
        storageStatus,
        uploads,
        isOpen,
        mode,
        initialFolder,
        openMediaLibrary,
        closeMediaLibrary,
        selectAsset,
        refreshAssets,
        uploadFiles,
        clearCompletedUploads,
        renameAsset,
        moveAssetToFolder,
        updateAssetMeta,
        optimizeAsset,
        deleteAsset,
        findAssetById,
        findAssetByUrl,
      }}
    >
      {children}
    </MediaLibraryContext.Provider>
  );
};

export const useMediaLibrary = () => {
  const ctx = useContext(MediaLibraryContext);
  if (!ctx) {
    throw new Error('useMediaLibrary must be used within a MediaLibraryProvider');
  }
  return ctx;
};
