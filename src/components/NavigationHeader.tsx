import React, { useState, useEffect } from 'react';
import { useEditor } from '../context/EditorContext';
import { EditableText } from './EditableText';

interface NavigationHeaderProps {
  currentTab: 'work' | 'about';
  isProjectPage?: boolean;
  onSelectTab: (tab: 'work' | 'about') => void;
  onGoHome: () => void;
}

export const NavigationHeader: React.FC<NavigationHeaderProps> = ({
  currentTab,
  isProjectPage = false,
  onSelectTab,
  onGoHome,
}) => {
  const { portfolioState } = useEditor();
  const { profile } = portfolioState;

  // Track scroll position for header title transition (~60px threshold)
  const [isScrolled, setIsScrolled] = useState<boolean>(false);

  useEffect(() => {
    const handleScroll = () => {
      const scrolled = window.scrollY > 60;
      setIsScrolled((prev) => (prev !== scrolled ? scrolled : prev));
    };

    // Check initial scroll position
    handleScroll();

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  return (
    <header className="sticky top-0 z-40 w-full bg-transparent transition-all pt-2.5 pb-2">
      <div className="w-full px-2 flex items-baseline justify-between bg-transparent">
        {/* Left: Designer Name
            - On all individual project pages: displays full name "marte frantzen håheim" matching exact current font size of "martefh" (text-[18px] sm:text-[20px] md:text-[22px]) on one line
            - On homepage: displays full name at top size (text-[32px] sm:text-[38px] md:text-[40px])
            - On scroll down: smoothly transitions from full name to "martefh" at exact same font size
            - Anchored to exact same top-left position with subtle crossfade
            - Fully transparent header background with no background, overlay, blur, or shadow
        */}
        <div className="flex items-baseline">
          <h1
            onClick={onGoHome}
            className="cursor-pointer text-black font-normal lowercase hover:opacity-80 transition-opacity select-none leading-none"
            style={{ fontFamily: 'var(--font-primary)' }}
            aria-label={profile.fullName}
          >
            <span className="relative inline-flex items-baseline">
              {/* Full name: "marte frantzen håheim" */}
              <span
                className={`whitespace-nowrap transition-all duration-300 motion-reduce:transition-none origin-left leading-none font-normal text-black ${
                  isProjectPage
                    ? 'text-[18px] sm:text-[20px] md:text-[22px] tracking-[-0.01em]'
                    : isScrolled
                    ? 'text-[32px] sm:text-[38px] md:text-[40px] tracking-[-0.02em] scale-95'
                    : 'text-[32px] sm:text-[38px] md:text-[40px] tracking-[-0.02em] scale-100'
                } ${
                  isScrolled
                    ? 'opacity-0 pointer-events-none absolute left-0 top-0'
                    : 'opacity-100 relative'
                }`}
              >
                {profile.lowercaseName || profile.fullName.toLowerCase()}
              </span>

              {/* Condensed name: "martefh" on scroll */}
              <span
                className={`whitespace-nowrap transition-all duration-300 motion-reduce:transition-none origin-left text-[18px] sm:text-[20px] md:text-[22px] tracking-[-0.01em] leading-none font-normal text-black ${
                  isScrolled
                    ? 'opacity-100 relative'
                    : 'opacity-0 pointer-events-none absolute left-0 top-0'
                }`}
              >
                martefh
              </span>
            </span>
          </h1>
        </div>

        {/* Right: work & about navigation
            - Shares the exact same right-alignment reference (max-w-[1440px] px-2) as the project image grid
            - The rightmost edge of the letter "t" in "about" aligns perfectly with the right edge of the image grid
            - Zero trailing elements or buttons pushing the navigation inward
            - Preserves exact typography, font size, and spacing between work and about
        */}
        <nav
          className="flex items-baseline gap-3 sm:gap-4 text-[13px] sm:text-[14px] lowercase tracking-normal m-0 p-0 leading-none"
          style={{ fontFamily: 'var(--font-primary)' }}
        >
          <button
            type="button"
            onClick={() => onSelectTab('work')}
            className={`transition-colors cursor-pointer p-0 m-0 border-0 bg-transparent leading-none inline-block ${
              currentTab === 'work'
                ? 'text-black font-normal'
                : 'text-black/35 hover:text-black font-normal'
            }`}
          >
            {profile.navWorkLabel || 'work'}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('about')}
            className={`transition-colors cursor-pointer p-0 m-0 border-0 bg-transparent leading-none inline-block text-right ${
              currentTab === 'about'
                ? 'text-black font-normal'
                : 'text-black/35 hover:text-black font-normal'
            }`}
          >
            {profile.navAboutLabel || 'about'}
          </button>
        </nav>
      </div>
    </header>
  );
};
