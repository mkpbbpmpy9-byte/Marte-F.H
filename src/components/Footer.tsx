import React from 'react';
import { useEditor } from '../context/EditorContext';
import { useAuth } from '../context/AuthContext';
import { EditableText } from './EditableText';
import { Lock } from 'lucide-react';

export const Footer: React.FC = () => {
  const { portfolioState, updateProfile, isEditMode, isPreviewMode } = useEditor();
  const { profile } = portfolioState;
  const { openAuthModal, isAdmin } = useAuth();

  return (
    <footer className="w-full bg-[#F6F6F6] mt-24 py-12">
      <div className="w-full px-2 flex flex-col sm:flex-row items-center justify-between text-[13px] text-black/60 gap-4">
        <div className="flex items-center gap-1.5 lowercase">
          {/* Subtle click on copyright opens designer admin login */}
          <button
            type="button"
            onClick={openAuthModal}
            title={isAdmin ? "Admin authenticated" : "Designer admin"}
            className="hover:text-black transition-colors cursor-pointer p-0 m-0 border-0 bg-transparent inline-flex items-center"
          >
            <span>©</span>
          </button>

          {isEditMode && !isPreviewMode ? (
            <EditableText
              value={profile.copyrightYear}
              onChange={(val) => updateProfile({ copyrightYear: val })}
              label="Copyright Year"
            />
          ) : (
            <span>{profile.copyrightYear}</span>
          )}

          {isEditMode && !isPreviewMode ? (
            <EditableText
              value={profile.fullName}
              onChange={(val) =>
                updateProfile({
                  fullName: val,
                  lowercaseName: val.toLowerCase(),
                })
              }
              label="Designer Name in Footer"
            />
          ) : (
            <span>{profile.fullName}</span>
          )}

          <span>, all rights reserved</span>
        </div>

        <div className="flex items-center gap-6">
          <a
            href={`mailto:${profile.connect.email}`}
            className="hover:text-black transition-colors"
          >
            {profile.connect.email}
          </a>
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="hover:text-black transition-colors cursor-pointer"
          >
            ↑ back to top
          </button>
        </div>
      </div>
    </footer>
  );
};
