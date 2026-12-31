import React, { useState, useEffect } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { EditorProvider, useEditor } from './context/EditorContext';
import { MediaLibraryProvider } from './context/MediaLibraryContext';
import { NavigationHeader } from './components/NavigationHeader';
import { ProjectGrid } from './components/ProjectGrid';
import { ProjectDetailPage } from './components/ProjectDetailPage';
import { AboutPage } from './components/AboutPage';
import { EditorToolbar } from './components/EditorToolbar';
import { ImageEditModal } from './components/ImageEditModal';
import { MediaLibraryModal } from './components/MediaLibraryModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { AdminLoginModal } from './components/AdminLoginModal';

const PortfolioAppContent: React.FC = () => {
  const { isAllowedToEdit, canUndo, canRedo, undo, redo, saveChanges } = useEditor();
  const { openAuthModal } = useAuth();

  const [currentTab, setCurrentTab] = useState<'work' | 'about'>('work');
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);

  // Check URL on boot for admin access request (e.g. /admin, ?admin, #admin)
  useEffect(() => {
    if (
      window.location.pathname === '/admin' ||
      window.location.search.includes('admin') ||
      window.location.hash === '#admin'
    ) {
      openAuthModal();
    }
  }, [openAuthModal]);

  // Global keyboard shortcuts for editing productivity (only active if allowed to edit)
  useEffect(() => {
    if (!isAllowedToEdit) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Cmd/Ctrl + S -> Save
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        saveChanges();
      }
      // Cmd/Ctrl + Z -> Undo / Redo
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (e.shiftKey) {
          if (canRedo) {
            e.preventDefault();
            redo();
          }
        } else {
          if (canUndo) {
            e.preventDefault();
            undo();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAllowedToEdit, saveChanges, canUndo, canRedo, undo, redo]);

  const handleGoHome = () => {
    setActiveProjectId(null);
    setCurrentTab('work');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSelectTab = (tab: 'work' | 'about') => {
    setActiveProjectId(null);
    setCurrentTab(tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenProject = (projectId: string) => {
    setActiveProjectId(projectId);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="min-h-screen flex flex-col bg-white text-black selection:bg-black selection:text-white">
      {/* Sticky Header */}
      <NavigationHeader
        currentTab={activeProjectId ? 'work' : currentTab}
        isProjectPage={Boolean(activeProjectId) || currentTab === 'about'}
        onSelectTab={handleSelectTab}
        onGoHome={handleGoHome}
      />

      {/* Main Views */}
      <main className="flex-1">
        {activeProjectId ? (
          <ProjectDetailPage
            projectId={activeProjectId}
            onBack={handleGoHome}
            onNavigateProject={handleOpenProject}
          />
        ) : currentTab === 'about' ? (
          <AboutPage />
        ) : (
          <ProjectGrid onOpenProject={handleOpenProject} />
        )}
      </main>

      {/* Visual Editor Toolbar & Dialog Modals - strictly protected for authenticated designer / admin */}
      {isAllowedToEdit && (
        <>
          <EditorToolbar />
          <ImageEditModal />
          <MediaLibraryModal />
          <ProjectManagerModal onOpenProject={handleOpenProject} />
        </>
      )}

      {/* Admin Authentication Dialog */}
      <AdminLoginModal />
    </div>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <EditorProvider>
        <MediaLibraryProvider>
          <PortfolioAppContent />
        </MediaLibraryProvider>
      </EditorProvider>
    </AuthProvider>
  );
}
