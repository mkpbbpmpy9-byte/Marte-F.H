import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  X,
  Upload,
  Search,
  Folder,
  FolderOpen,
  Trash2,
  Check,
  Copy,
  Edit2,
  RefreshCw,
  AlertCircle,
  Loader2,
  Lock,
  Info,
  Image as ImageIcon,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { useMediaLibrary } from '../context/MediaLibraryContext';
import { useEditor } from '../context/EditorContext';
import { useAuth, ADMIN_EMAIL } from '../context/AuthContext';
import type { MediaAsset } from '../types/media';
import {
  formatBytes,
  formatDimensions,
  formatAspectRatio,
  mimeTypeLabel,
  collectMediaUsage,
} from '../utils/mediaUrl';

export const MediaLibraryModal: React.FC = () => {
  const {
    assets,
    isLoading,
    loadError,
    storageStatus,
    uploads,
    isOpen,
    mode,
    initialFolder,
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
  } = useMediaLibrary();

  const { portfolioState } = useEditor();
  const { isVerifiedAdmin, openAuthModal, currentUser } = useAuth();

  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const [showStorageGuide, setShowStorageGuide] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string | null>(null);

  // Inspector edit states
  const [editingName, setEditingName] = useState<string>('');
  const [editingAlt, setEditingAlt] = useState<string>('');
  const [editingCaption, setEditingCaption] = useState<string>('');
  const [isSavingMeta, setIsSavingMeta] = useState<boolean>(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [isOptimizing, setIsOptimizing] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setSelectedFolder(initialFolder || 'all');
      setActionError(null);
      setConfirmDeleteId(null);
    }
  }, [isOpen, initialFolder]);

  const folders = useMemo(() => {
    const projectFolders = portfolioState.projects.map((p) => ({
      id: p.id,
      label: p.hoverTitle || p.slug || p.id,
    }));
    const knownIds = new Set(['all', 'root', 'general', ...projectFolders.map((p) => p.id)]);
    const extraFolders: Array<{ id: string; label: string }> = [];
    for (const a of assets) {
      if (a.folder && !knownIds.has(a.folder)) {
        knownIds.add(a.folder);
        extraFolders.push({ id: a.folder, label: a.folder });
      }
    }
    const hasRootAssets = assets.some((a) => a.folder === 'root');
    return [
      { id: 'all', label: 'All Media' },
      ...(hasRootAssets ? [{ id: 'root', label: '/images (Root)' }] : []),
      { id: 'general', label: 'General' },
      ...projectFolders,
      ...extraFolders,
    ];
  }, [portfolioState.projects, assets]);

  const folderCounts = useMemo(() => {
    const counts: Record<string, number> = { all: assets.length, root: 0, general: 0 };
    for (const p of portfolioState.projects) counts[p.id] = 0;
    for (const a of assets) {
      counts[a.folder] = (counts[a.folder] || 0) + 1;
    }
    return counts;
  }, [assets, portfolioState.projects]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (selectedFolder !== 'all' && a.folder !== selectedFolder) return false;
      if (!q) return true;
      return (
        a.filename.toLowerCase().includes(q) ||
        a.originalFilename.toLowerCase().includes(q) ||
        (a.alt || '').toLowerCase().includes(q) ||
        (a.caption || '').toLowerCase().includes(q)
      );
    });
  }, [assets, selectedFolder, searchQuery]);

  const selectedAsset: MediaAsset | null = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) || null,
    [assets, selectedAssetId]
  );

  useEffect(() => {
    if (selectedAsset) {
      setEditingName(selectedAsset.filename);
      setEditingAlt(selectedAsset.alt || '');
      setEditingCaption(selectedAsset.caption || '');
      setConfirmDeleteId(null);
    }
  }, [selectedAsset?.id]);

  const usageMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof collectMediaUsage>>();
    for (const asset of assets) {
      map.set(asset.id, collectMediaUsage(portfolioState, asset.id, asset.originalUrl));
    }
    return map;
  }, [assets, portfolioState]);

  if (!isOpen) return null;

  const activeUploadFolder = selectedFolder === 'all' ? 'general' : selectedFolder;

  const handleFilesSelected = async (files: FileList | File[]) => {
    setActionError(null);
    if (!isVerifiedAdmin) {
      openAuthModal();
      return;
    }
    try {
      const uploaded = await uploadFiles(files, activeUploadFolder);
      if (uploaded.length > 0) {
        setSelectedAssetId(uploaded[0].id);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingOver(false);
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFilesSelected(e.dataTransfer.files);
    }
  };

  const handleSaveDetails = async () => {
    if (!selectedAsset) return;
    setActionError(null);
    setIsSavingMeta(true);
    try {
      let currentAsset = selectedAsset;
      if (editingName.trim() && editingName.trim() !== currentAsset.filename) {
        const renamed = await renameAsset(currentAsset, editingName.trim());
        if (renamed) currentAsset = renamed;
      }
      if (
        editingAlt !== (currentAsset.alt || '') ||
        editingCaption !== (currentAsset.caption || '')
      ) {
        await updateAssetMeta(currentAsset, {
          alt: editingAlt,
          caption: editingCaption,
        });
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update image details.');
    } finally {
      setIsSavingMeta(false);
    }
  };

  const handleMoveFolder = async (folder: string) => {
    if (!selectedAsset || folder === selectedAsset.folder) return;
    setActionError(null);
    try {
      await moveAssetToFolder(selectedAsset, folder);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to move image.');
    }
  };

  const handleOptimizeAsset = async () => {
    if (!selectedAsset) return;
    setActionError(null);
    setIsOptimizing(true);
    try {
      await optimizeAsset(selectedAsset);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to generate WebP versions.');
    } finally {
      setIsOptimizing(false);
    }
  };

  const handleConfirmDelete = async (asset: MediaAsset) => {
    setActionError(null);
    setIsDeleting(true);
    try {
      await deleteAsset(asset);
      if (selectedAssetId === asset.id) setSelectedAssetId(null);
      setConfirmDeleteId(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to delete image.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleCopyUrl = (asset: MediaAsset) => {
    navigator.clipboard?.writeText(asset.originalUrl).catch(() => {});
    setCopiedId(asset.id);
    setTimeout(() => setCopiedId((prev) => (prev === asset.id ? null : prev)), 1800);
  };

  const selectedUsages = selectedAsset ? usageMap.get(selectedAsset.id) || [] : [];
  const hasActiveUploads = uploads.some(
    (u) => u.status === 'queued' || u.status === 'processing' || u.status === 'uploading'
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-library-title"
      className="fixed inset-0 z-[60] flex items-center justify-center bg-black/65 backdrop-blur-xs p-3 sm:p-5"
      onClick={closeMediaLibrary}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          setIsDraggingOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setIsDraggingOver(false);
        }}
        onDrop={handleDrop}
        className="relative w-full max-w-[1280px] h-[88vh] bg-white border border-black/15 shadow-2xl flex flex-col text-black overflow-hidden"
        style={{ fontFamily: 'var(--font-primary)' }}
      >
        {/* Top Header */}
        <header className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-black/10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <ImageIcon className="w-4 h-4 text-black/75 shrink-0" />
            <div className="min-w-0">
              <h2 id="media-library-title" className="text-sm font-medium tracking-tight truncate">
                {mode === 'select' ? 'Select Image from Media Library' : 'Media Library'}
              </h2>
              <p className="text-[11px] text-black/50 truncate">
                {`Local Project Files (/public/images/) — Full-res originals + responsive WebP`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isVerifiedAdmin ? (
              <button
                type="button"
                onClick={openAuthModal}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] border border-amber-400 bg-amber-50 text-amber-900 hover:bg-amber-100 transition-colors cursor-pointer"
                title={`Sign in as ${ADMIN_EMAIL} to upload or manage media`}
              >
                <Lock className="w-3 h-3" />
                <span className="hidden sm:inline">Admin Sign-In</span>
              </button>
            ) : (
              <span
                className="hidden md:flex items-center gap-1 text-[11px] text-emerald-700 px-2 py-1 bg-emerald-50 border border-emerald-200"
                title={`Signed in as ${currentUser?.email || ADMIN_EMAIL}`}
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>Admin</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => setShowStorageGuide((v) => !v)}
              className={`p-1.5 border transition-colors cursor-pointer ${
                showStorageGuide
                  ? 'border-black bg-black text-white'
                  : 'border-black/15 text-black/65 hover:border-black hover:text-black'
              }`}
              title="Storage configuration & setup guide"
              aria-label="Storage configuration guide"
            >
              <Info className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={refreshAssets}
              disabled={isLoading}
              className="p-1.5 border border-black/15 text-black/65 hover:border-black hover:text-black transition-colors disabled:opacity-40 cursor-pointer"
              title="Refresh media library"
              aria-label="Refresh media library"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            </button>

            <button
              type="button"
              onClick={closeMediaLibrary}
              className="p-1.5 text-black/55 hover:text-black hover:bg-black/5 transition-colors cursor-pointer"
              aria-label="Close media library"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Production / Read-Only Notice */}
        {storageStatus && storageStatus.writable === false && (
          <div className="bg-amber-50 border-b border-amber-200 px-5 py-2.5 text-[11px] text-amber-950 flex items-start gap-2 shrink-0">
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-700" />
            <p className="leading-relaxed">
              <strong>Read-only on live published site:</strong> To keep images permanently bundled
              inside <code className="font-mono">/public/images/</code>, upload, rename, move, or
              delete files inside the <strong>Google AI Studio preview workspace</strong>, then
              republish.
            </p>
          </div>
        )}

        {/* Optional Local Storage Info Drawer */}
        {showStorageGuide && (
          <div className="bg-[#FAFAFA] border-b border-black/10 px-5 py-3 text-[11px] text-black/80 space-y-2 shrink-0">
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-4xl">
                <p className="font-medium text-black">
                  Storage Location: Project Files (/public/images/&lt;project&gt;/)
                </p>
                <p className="leading-relaxed text-black/65">
                  All uploaded images are stored directly inside your project files with zero
                  external storage services, API keys, or billing requirements. Original files are
                  never compressed or resized. High-quality responsive WebP versions (q=92) are
                  saved separately under <code className="font-mono">/public/images/_variants/</code>{' '}
                  only when smaller than the original.
                </p>
                <p className="leading-relaxed text-black/65">
                  After uploading or reorganizing images in the AI Studio preview, republish the
                  site so the updated <code className="font-mono">/public/images/</code> files are
                  included in the live build.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowStorageGuide(false)}
                className="text-black/40 hover:text-black cursor-pointer"
                aria-label="Hide storage guide"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Body Layout: Folders Sidebar | Main Grid | Inspector */}
        <div className="flex-1 flex min-h-0 overflow-hidden">
          {/* Left Sidebar: Project Folders */}
          <aside className="hidden sm:flex flex-col w-48 lg:w-52 border-r border-black/10 bg-[#FAFAFA] shrink-0 overflow-y-auto py-3 px-2">
            <span className="px-2 pb-1.5 text-[10px] uppercase tracking-wider text-black/45">
              Folders
            </span>
            <nav className="space-y-0.5">
              {folders.map((folder) => {
                const isActive = selectedFolder === folder.id;
                const count = folderCounts[folder.id] || 0;
                return (
                  <button
                    key={folder.id}
                    type="button"
                    onClick={() => setSelectedFolder(folder.id)}
                    className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 text-xs text-left transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-black text-white'
                        : 'text-black/75 hover:bg-black/5 hover:text-black'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {isActive ? (
                        <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Folder className="w-3.5 h-3.5 shrink-0 opacity-60" />
                      )}
                      <span className="truncate">{folder.label}</span>
                    </span>
                    <span
                      className={`text-[10px] font-mono shrink-0 ${
                        isActive ? 'text-white/70' : 'text-black/40'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>

          {/* Main Area: Toolbar + Upload Dropzone + Asset Grid */}
          <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
            {/* Search & Upload Controls */}
            <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-black/10 shrink-0">
              {/* Mobile Folder Select */}
              <select
                value={selectedFolder}
                onChange={(e) => setSelectedFolder(e.target.value)}
                className="sm:hidden text-xs border border-black/20 px-2 py-1.5 bg-white"
              >
                {folders.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label} ({folderCounts[f.id] || 0})
                  </option>
                ))}
              </select>

              <div className="relative flex-1 min-w-[160px]">
                <Search className="w-3.5 h-3.5 text-black/40 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search filename, alt text, caption..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-black/15 focus:outline-none focus:border-black bg-white"
                />
              </div>

              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/avif,image/gif,image/svg+xml"
                className="hidden"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    handleFilesSelected(e.target.files);
                    e.target.value = '';
                  }
                }}
              />

              <button
                type="button"
                onClick={() => {
                  if (!isVerifiedAdmin) {
                    openAuthModal();
                    return;
                  }
                  fileInputRef.current?.click();
                }}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-black text-white text-xs font-medium hover:bg-black/85 transition-colors cursor-pointer shrink-0"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  Upload Images
                  {selectedFolder !== 'all' ? ` to ${folders.find((f) => f.id === selectedFolder)?.label || selectedFolder}` : ''}
                </span>
              </button>
            </div>

            {/* Inline Errors */}
            {(actionError || loadError) && (
              <div className="mx-4 mt-3 px-3 py-2 bg-red-50 border border-red-200 text-red-800 text-xs flex items-start justify-between gap-2 shrink-0">
                <span className="flex items-start gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{actionError || loadError}</span>
                </span>
                {actionError && (
                  <button
                    type="button"
                    onClick={() => setActionError(null)}
                    className="text-red-500 hover:text-red-800 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Active Upload Queue */}
            {uploads.length > 0 && (
              <div className="mx-4 mt-3 border border-black/10 bg-[#FAFAFA] max-h-36 overflow-y-auto shrink-0">
                <div className="flex items-center justify-between px-3 py-1.5 border-b border-black/10 text-[11px]">
                  <span className="font-medium text-black">
                    Uploads ({uploads.filter((u) => u.status === 'done').length}/{uploads.length})
                  </span>
                  {!hasActiveUploads && (
                    <button
                      type="button"
                      onClick={clearCompletedUploads}
                      className="text-black/50 hover:text-black cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="divide-y divide-black/5">
                  {uploads.map((u) => (
                    <div key={u.id} className="px-3 py-1.5 text-[11px] flex items-center gap-3">
                      <span className="truncate flex-1 font-medium text-black/80">{u.filename}</span>
                      <span className="text-[10px] text-black/45 shrink-0">
                        {formatBytes(u.size)}
                      </span>
                      {u.status === 'error' ? (
                        <span className="text-red-600 text-[10px] truncate max-w-[240px]" title={u.error}>
                          {u.error}
                        </span>
                      ) : u.status === 'done' ? (
                        <span className="text-emerald-700 text-[10px] flex items-center gap-1 shrink-0">
                          <Check className="w-3 h-3" /> Saved
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-black/60 text-[10px] shrink-0">
                          <Loader2 className="w-3 h-3 animate-spin" />
                          <span>{u.status === 'processing' ? 'Optimizing' : `${u.progress}%`}</span>
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Grid Container */}
            <div className="flex-1 overflow-y-auto p-4 relative">
              {isLoading && assets.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-black/45 text-xs gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>Loading media library...</span>
                </div>
              ) : filteredAssets.length === 0 ? (
                <div
                  onClick={() => {
                    if (!isVerifiedAdmin) {
                      openAuthModal();
                      return;
                    }
                    fileInputRef.current?.click();
                  }}
                  className="h-full min-h-[260px] border border-dashed border-black/20 hover:border-black/50 transition-colors flex flex-col items-center justify-center text-center p-8 cursor-pointer bg-[#FAFAFA]"
                >
                  <Upload className="w-7 h-7 text-black/35 mb-3" />
                  <p className="text-xs font-medium text-black/80">
                    {searchQuery
                      ? 'No images match your search.'
                      : 'Drop multiple images here or click to upload'}
                  </p>
                  <p className="text-[11px] text-black/45 mt-1 max-w-sm">
                    JPG, PNG, WebP, AVIF, GIF, and SVG supported (up to 50 MB each). Original files
                    are saved untouched in /public/images/ with responsive WebP versions where
                    smaller.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {filteredAssets.map((asset) => {
                    const isSelected = selectedAssetId === asset.id;
                    const usageCount = (usageMap.get(asset.id) || []).length;
                    const hasResponsive = (asset.variants || []).length > 0;
                    const thumbSrc =
                      asset.variants?.find((v) => v.format === 'webp' && v.width <= 640)?.url ||
                      asset.originalUrl;

                    return (
                      <div
                        key={asset.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedAssetId(asset.id)}
                        onDoubleClick={() => {
                          if (mode === 'select') selectAsset(asset);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            if (mode === 'select') selectAsset(asset);
                            else setSelectedAssetId(asset.id);
                          }
                        }}
                        className={`group flex flex-col border transition-all cursor-pointer bg-white overflow-hidden ${
                          isSelected
                            ? 'border-black ring-1 ring-black'
                            : 'border-black/10 hover:border-black/40'
                        }`}
                      >
                        <div className="relative aspect-square bg-[#F4F4F4] flex items-center justify-center overflow-hidden p-1.5">
                          <img
                            src={thumbSrc}
                            alt={asset.alt || asset.filename}
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-contain"
                          />
                          <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 text-[9px] font-mono bg-black/75 text-white uppercase">
                            {mimeTypeLabel(asset.mimeType)}
                          </span>
                          {hasResponsive && (
                            <span
                              className="absolute top-1.5 right-1.5 px-1.5 py-0.5 text-[9px] font-mono bg-white/90 text-black/80 border border-black/10"
                              title={`${asset.variants.length} responsive variants generated`}
                            >
                              {asset.variants.some((v) => v.format === 'avif') ? 'AVIF/WebP' : 'WebP'}
                            </span>
                          )}
                          {usageCount > 0 && (
                            <span
                              className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 text-[9px] bg-black/70 text-white"
                              title={`Used in ${usageCount} portfolio location${usageCount > 1 ? 's' : ''}`}
                            >
                              {usageCount} in use
                            </span>
                          )}
                        </div>
                        <div className="p-2 border-t border-black/5 space-y-0.5">
                          <p className="text-[11px] font-medium text-black truncate" title={asset.filename}>
                            {asset.filename}
                          </p>
                          <div className="flex items-center justify-between text-[10px] text-black/45 font-mono">
                            <span>{formatDimensions(asset.width, asset.height)}</span>
                            <span>{formatBytes(asset.bytes)}</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Full-area Drag Overlay */}
              {isDraggingOver && (
                <div className="absolute inset-0 bg-white/90 border-2 border-dashed border-black flex flex-col items-center justify-center z-20 pointer-events-none">
                  <Upload className="w-8 h-8 text-black mb-2" />
                  <p className="text-sm font-medium text-black">
                    Drop images to upload to{' '}
                    {folders.find((f) => f.id === activeUploadFolder)?.label || activeUploadFolder}
                  </p>
                  <p className="text-xs text-black/55 mt-1">
                    Multiple files supported — full resolution preserved
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Right Inspector Panel */}
          {selectedAsset && (
            <aside className="hidden md:flex flex-col w-72 lg:w-80 border-l border-black/10 bg-[#FAFAFA] shrink-0 overflow-y-auto">
              <div className="p-4 space-y-4">
                {/* Preview */}
                <div className="aspect-[4/3] bg-white border border-black/10 flex items-center justify-center p-2 overflow-hidden">
                  <img
                    src={selectedAsset.originalUrl}
                    alt={selectedAsset.alt || selectedAsset.filename}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>

                {/* Primary Select Action in picker mode */}
                {mode === 'select' && (
                  <button
                    type="button"
                    onClick={() => selectAsset(selectedAsset)}
                    className="w-full py-2 bg-black text-white text-xs font-medium hover:bg-black/85 transition-colors cursor-pointer"
                  >
                    Use Selected Image
                  </button>
                )}

                {/* Technical Specs */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11px] border-y border-black/10 py-3">
                  <span className="text-black/45">Dimensions</span>
                  <span className="font-mono text-right">
                    {formatDimensions(selectedAsset.width, selectedAsset.height)} px
                  </span>
                  <span className="text-black/45">Aspect Ratio</span>
                  <span className="font-mono text-right">
                    {formatAspectRatio(selectedAsset.width, selectedAsset.height)}
                  </span>
                  <span className="text-black/45">Original Size</span>
                  <span className="font-mono text-right">{formatBytes(selectedAsset.bytes)}</span>
                  <span className="text-black/45">Format</span>
                  <span className="font-mono text-right">{mimeTypeLabel(selectedAsset.mimeType)}</span>
                  <span className="text-black/45">Storage</span>
                  <span className="text-right font-mono text-[10px]">/public/images</span>
                  <span className="text-black/45">WebP Versions</span>
                  <span className="font-mono text-right">
                    {(selectedAsset.variants || []).length}
                  </span>
                </div>

                {isVerifiedAdmin &&
                  storageStatus?.writable !== false &&
                  selectedAsset.mimeType !== 'image/svg+xml' &&
                  (selectedAsset.variants || []).length === 0 && (
                    <button
                      type="button"
                      onClick={handleOptimizeAsset}
                      disabled={isOptimizing}
                      className="w-full py-1.5 border border-black/20 text-[11px] text-black hover:border-black transition-colors disabled:opacity-50 cursor-pointer bg-white"
                    >
                      {isOptimizing
                        ? 'Generating responsive WebP...'
                        : 'Generate Responsive WebP Versions'}
                    </button>
                  )}

                {/* Rename & Metadata Form */}
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-black/50 mb-1">
                      <Edit2 className="w-2.5 h-2.5" /> Filename
                    </label>
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      disabled={!isVerifiedAdmin}
                      className="w-full px-2.5 py-1.5 text-xs border border-black/15 bg-white focus:outline-none focus:border-black disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-black/50 mb-1">
                      Project Folder
                    </label>
                    <select
                      value={selectedAsset.folder}
                      onChange={(e) => handleMoveFolder(e.target.value)}
                      disabled={!isVerifiedAdmin}
                      className="w-full px-2.5 py-1.5 text-xs border border-black/15 bg-white focus:outline-none focus:border-black disabled:opacity-60"
                    >
                      {folders
                        .filter((f) => f.id !== 'all')
                        .map((f) => (
                          <option key={f.id} value={f.id}>
                            {f.label}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-black/50 mb-1">
                      Default Alt Text
                    </label>
                    <input
                      type="text"
                      value={editingAlt}
                      onChange={(e) => setEditingAlt(e.target.value)}
                      disabled={!isVerifiedAdmin}
                      placeholder="Describe the material, form, or context..."
                      className="w-full px-2.5 py-1.5 text-xs border border-black/15 bg-white focus:outline-none focus:border-black disabled:opacity-60"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-wider text-black/50 mb-1">
                      Default Caption
                    </label>
                    <textarea
                      rows={2}
                      value={editingCaption}
                      onChange={(e) => setEditingCaption(e.target.value)}
                      disabled={!isVerifiedAdmin}
                      placeholder="Optional caption..."
                      className="w-full px-2.5 py-1.5 text-xs border border-black/15 bg-white focus:outline-none focus:border-black resize-none disabled:opacity-60"
                    />
                  </div>

                  {isVerifiedAdmin && (
                    <button
                      type="button"
                      onClick={handleSaveDetails}
                      disabled={isSavingMeta}
                      className="w-full py-1.5 border border-black text-black text-xs hover:bg-black hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      {isSavingMeta ? 'Saving...' : 'Save Details'}
                    </button>
                  )}
                </div>

                {/* Where Used */}
                <div className="border-t border-black/10 pt-3 space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-black/50 block">
                    Used On ({selectedUsages.length})
                  </span>
                  {selectedUsages.length === 0 ? (
                    <p className="text-[11px] text-black/45">Not currently placed on any page.</p>
                  ) : (
                    <ul className="space-y-1 max-h-28 overflow-y-auto">
                      {selectedUsages.map((u, idx) => (
                        <li
                          key={idx}
                          className="text-[11px] text-black/75 flex items-center justify-between gap-2 bg-white px-2 py-1 border border-black/5"
                        >
                          <span className="truncate font-medium">{u.projectTitle}</span>
                          <span className="text-[10px] text-black/45 shrink-0">{u.location}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {/* Utility & Delete Actions */}
                <div className="border-t border-black/10 pt-3 space-y-2">
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyUrl(selectedAsset)}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 text-[11px] border border-black/15 hover:border-black bg-white transition-colors cursor-pointer"
                    >
                      {copiedId === selectedAsset.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-600" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy URL
                        </>
                      )}
                    </button>
                    <a
                      href={selectedAsset.originalUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center justify-center px-2.5 py-1.5 text-[11px] border border-black/15 hover:border-black bg-white transition-colors"
                      title="Open untouched full-resolution original"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>

                  {isVerifiedAdmin &&
                    (confirmDeleteId === selectedAsset.id ? (
                      <div className="p-2.5 bg-red-50 border border-red-200 space-y-2 text-[11px]">
                        <p className="text-red-800 leading-snug">
                          {selectedUsages.length > 0
                            ? `This image is used in ${selectedUsages.length} place${selectedUsages.length > 1 ? 's' : ''}. Deleting it permanently removes the file from /public/images/.`
                            : 'Permanently delete this image and its responsive WebP versions from /public/images/?'}
                        </p>
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 border border-black/15 bg-white text-black cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleConfirmDelete(selectedAsset)}
                            className="px-2 py-1 bg-red-600 text-white hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                          >
                            {isDeleting ? 'Deleting...' : 'Delete Permanently'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(selectedAsset.id)}
                        className="w-full flex items-center justify-center gap-1.5 py-1.5 text-[11px] text-red-600 hover:bg-red-50 border border-red-200 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Delete Image</span>
                      </button>
                    ))}
                </div>
              </div>
            </aside>
          )}
        </div>

        {/* Footer for Picker Mode on small screens */}
        {mode === 'select' && selectedAsset && (
          <div className="md:hidden px-4 py-3 border-t border-black/10 bg-white flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <p className="text-xs font-medium truncate">{selectedAsset.filename}</p>
              <p className="text-[10px] text-black/45 font-mono">
                {formatDimensions(selectedAsset.width, selectedAsset.height)} ·{' '}
                {formatBytes(selectedAsset.bytes)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => selectAsset(selectedAsset)}
              className="px-4 py-2 bg-black text-white text-xs font-medium shrink-0 cursor-pointer"
            >
              Use Image
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
