import React, { useState } from 'react';
import { useEditor } from '../context/EditorContext';
import { useAuth } from '../context/AuthContext';
import { useMediaLibrary } from '../context/MediaLibraryContext';
import {
  Save,
  RotateCcw,
  Undo2,
  Redo2,
  Eye,
  EyeOff,
  Plus,
  Layers,
  Check,
  Download,
  RefreshCw,
  Trash2,
  Loader2,
  AlertCircle,
  LogOut,
  Edit3,
  Image as ImageIcon,
  Lock,
} from 'lucide-react';

export const EditorToolbar: React.FC = () => {
  const {
    isAllowedToEdit,
    isEditMode,
    isPreviewMode,
    saveStatus,
    saveErrorMessage,
    canUndo,
    canRedo,
    undo,
    redo,
    saveChanges,
    discardChanges,
    resetToDefaults,
    emptyAllImages,
    togglePreviewMode,
    toggleEditMode,
    openProjectManager,
    addProject,
    portfolioState,
  } = useEditor();

  const { currentUser, isVerifiedAdmin, openAuthModal, logOut } = useAuth();
  const { openMediaLibrary } = useMediaLibrary();

  const [showResetConfirm, setShowResetConfirm] = useState<boolean>(false);
  const [showExportMenu, setShowExportMenu] = useState<boolean>(false);

  if (!isAllowedToEdit) return null;

  // When not in edit mode, show a discreet "Edit Text" button ONLY for you in this workspace
  if (!isEditMode) {
    return (
      <div className="fixed bottom-6 right-6 z-50 animate-slideUp select-none">
        <button
          type="button"
          onClick={toggleEditMode}
          className="flex items-center gap-2 px-3.5 py-2 bg-black text-white text-xs font-normal shadow-2xl hover:bg-black/85 transition-all border border-white/20 cursor-pointer"
          style={{ fontFamily: 'var(--font-primary)' }}
          title="Only visible to you in this preview workspace. Click to edit any text on the website."
        >
          <Edit3 className="w-3.5 h-3.5 text-white/80" />
          <span>Edit Text</span>
        </button>
      </div>
    );
  }

  // If in Preview Mode, show only a minimal floating "Exit Preview" pill
  if (isPreviewMode) {
    return (
      <div className="fixed bottom-6 right-6 z-50 animate-bounce-subtle">
        <button
          type="button"
          onClick={togglePreviewMode}
          className="flex items-center gap-2 px-4 py-2.5 bg-black text-white text-xs font-medium shadow-2xl hover:bg-black/85 transition-all border border-white/20"
        >
          <EyeOff className="w-4 h-4" />
          <span>Exit Preview (Back to Editing)</span>
        </button>
      </div>
    );
  }

  const handleExportJSON = () => {
    const dataStr =
      'data:text/json;charset=utf-8,' +
      encodeURIComponent(JSON.stringify(portfolioState, null, 2));
    const downloadAnchor = document.createElement('a');
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute(
      'download',
      `portfolio-backup-${new Date().toISOString().slice(0, 10)}.json`
    );
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
    setShowExportMenu(false);
  };

  return (
    <aside
      aria-label="Visual website editing controls"
      className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[95vw] w-auto animate-slideUp select-none"
    >
      <div className="bg-black/95 backdrop-blur-md text-white border border-white/15 shadow-2xl px-3 py-2 sm:px-4 sm:py-2.5 flex items-center gap-2 sm:gap-3 text-xs">
        {/* Status indicator */}
        <div
          className="flex items-center gap-2 pr-2 border-r border-white/20"
          title={saveErrorMessage || 'Connected to Firebase Firestore & persistent storage'}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              saveStatus === 'saved'
                ? 'bg-emerald-400'
                : saveStatus === 'saving'
                ? 'bg-blue-400 animate-ping'
                : saveStatus === 'error'
                ? 'bg-red-500 animate-pulse'
                : 'bg-amber-400'
            }`}
          />
          <span className="hidden sm:inline text-[11px] text-white/70">
            {saveStatus === 'saved'
              ? 'Saved'
              : saveStatus === 'saving'
              ? 'Saving...'
              : saveStatus === 'error'
              ? 'Save Error'
              : 'Unsaved'}
          </span>
        </div>

        {/* Text editing guidance */}
        <div className="flex items-center gap-1.5 px-2 py-0.5 bg-blue-500/20 border border-blue-400/30 text-blue-200 text-[11px]">
          <Edit3 className="w-3 h-3 text-blue-300 shrink-0" />
          <span>Click text to edit</span>
        </div>

        {/* Undo / Redo */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={!canUndo}
            onClick={undo}
            title="Undo (Ctrl+Z)"
            className="p-1.5 text-white/70 hover:text-white disabled:opacity-25 hover:bg-white/10 rounded transition-colors"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={redo}
            title="Redo (Ctrl+Shift+Z)"
            className="p-1.5 text-white/70 hover:text-white disabled:opacity-25 hover:bg-white/10 rounded transition-colors"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="h-4 w-px bg-white/20" />

        {/* Add Project */}
        <button
          type="button"
          onClick={() => addProject('product')}
          className="flex items-center gap-1.5 px-2.5 py-1 text-white/90 hover:text-white hover:bg-white/10 rounded transition-colors"
          title="Add a new project"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Add Project</span>
        </button>

        {/* Media Library Modal */}
        <button
          type="button"
          onClick={() => openMediaLibrary({ mode: 'browse', folder: 'all' })}
          className="flex items-center gap-1.5 px-2.5 py-1 text-white/90 hover:text-white hover:bg-white/10 rounded transition-colors cursor-pointer"
          title="Open permanent Media Library"
        >
          <ImageIcon className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Media</span>
        </button>

        {/* Manage Projects Modal */}
        <button
          type="button"
          onClick={openProjectManager}
          className="flex items-center gap-1.5 px-2.5 py-1 text-white/90 hover:text-white hover:bg-white/10 rounded transition-colors"
          title="Reorder and manage all projects"
        >
          <Layers className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Projects</span>
        </button>

        {/* Preview as visitor */}
        <button
          type="button"
          onClick={togglePreviewMode}
          className="flex items-center gap-1.5 px-2.5 py-1 text-white/90 hover:text-white hover:bg-white/10 rounded transition-colors"
          title="Preview website without editing controls"
        >
          <Eye className="w-3.5 h-3.5" />
          <span className="hidden md:inline">Preview</span>
        </button>

        <div className="h-4 w-px bg-white/20" />

        {/* Manual Save button */}
        <button
          type="button"
          disabled={saveStatus === 'saving'}
          onClick={() => saveChanges()}
          className="flex items-center gap-1.5 px-3 py-1 bg-white text-black font-medium hover:bg-white/90 disabled:opacity-50 transition-colors cursor-pointer"
          title="Save changes to Firebase Cloud Firestore and server disk"
        >
          {saveStatus === 'saving' ? (
            <Loader2 className="w-3 h-3 animate-spin text-black" />
          ) : (
            <Save className="w-3 h-3" />
          )}
          <span>{saveStatus === 'saving' ? 'Saving...' : 'Save'}</span>
        </button>

        {/* Cancel / Discard */}
        <button
          type="button"
          onClick={discardChanges}
          title="Discard unsaved changes since last save"
          className="hidden lg:flex items-center gap-1 px-2 py-1 text-white/60 hover:text-white transition-colors"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Cancel</span>
        </button>

        {/* Backup / Export dropdown toggle */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setShowExportMenu((v) => !v)}
            title="Backup & Reset Options"
            className="p-1.5 text-white/70 hover:text-white hover:bg-white/10 rounded transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
          </button>

          {showExportMenu && (
            <div className="absolute bottom-full mb-2 right-0 w-48 bg-[#1A1A1A] border border-white/15 shadow-xl p-1 text-xs text-white space-y-1">
              <button
                type="button"
                onClick={handleExportJSON}
                className="w-full text-left px-2.5 py-1.5 hover:bg-white/10 flex items-center gap-2"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Export JSON Backup</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExportMenu(false);
                  if (confirm('Empty all image boxes on the website?')) {
                    emptyAllImages();
                  }
                }}
                className="w-full text-left px-2.5 py-1.5 hover:bg-white/10 text-amber-300 flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Empty All Photos</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowExportMenu(false);
                  setShowResetConfirm(true);
                }}
                className="w-full text-left px-2.5 py-1.5 hover:bg-red-950 text-red-400 flex items-center gap-2"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reset to Defaults</span>
              </button>
            </div>
          )}
        </div>

        {/* Done / Exit Editing */}
        <button
          type="button"
          onClick={toggleEditMode}
          className="flex items-center gap-1 px-3 py-1 bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition-colors"
          title="Exit visual editing mode"
        >
          <Check className="w-3 h-3" />
          <span>Done</span>
        </button>

        {/* Sign in / Sign out */}
        {currentUser ? (
          <button
            type="button"
            onClick={() => logOut()}
            title={`Sign out (${currentUser.email || 'Admin'})`}
            className="p-1.5 text-white/60 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
          </button>
        ) : !isVerifiedAdmin ? (
          <button
            type="button"
            onClick={openAuthModal}
            title="Sign in as administrator to upload images and save to cloud"
            className="p-1.5 text-amber-300 hover:text-white transition-colors cursor-pointer"
          >
            <Lock className="w-3.5 h-3.5" />
          </button>
        ) : null}
      </div>

      {/* Error notification if save failed */}
      {saveStatus === 'error' && saveErrorMessage && (
        <div className="mt-2 bg-red-600 text-white text-[11px] px-3 py-1.5 flex items-center gap-2 shadow-lg animate-fadeIn">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{saveErrorMessage}</span>
        </div>
      )}

      {/* Reset Confirmation Dialog */}
      {showResetConfirm && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
        >
          <div className="bg-[#1A1A1A] border border-white/20 p-5 max-w-sm w-full text-white space-y-4 shadow-2xl">
            <h3 className="text-sm font-semibold text-red-400">
              Reset Entire Portfolio?
            </h3>
            <p className="text-xs text-white/70 leading-relaxed">
              This will reset all project details, text, and photos back to the
              initial portfolio template across Firestore and disk storage.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowResetConfirm(false)}
                className="px-3 py-1.5 text-xs text-white/70 hover:text-white border border-white/20 rounded"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  setShowResetConfirm(false);
                  await resetToDefaults();
                }}
                className="px-3 py-1.5 text-xs bg-red-600 hover:bg-red-500 text-white font-medium rounded"
              >
                Yes, Reset All
              </button>
            </div>
          </div>
        </div>
      )}
    </aside>
  );
};
