import React, { useState } from 'react';
import { useAuth, ADMIN_EMAIL } from '../context/AuthContext';
import { Lock, X, AlertCircle, ShieldCheck } from 'lucide-react';

export const AdminLoginModal: React.FC = () => {
  const {
    isAuthModalOpen,
    closeAuthModal,
    signInAdmin,
    signInWithGoogle,
    loginError,
    currentUser,
    isVerifiedAdmin,
    logOut,
  } = useAuth();

  const [email, setEmail] = useState<string>(ADMIN_EMAIL);
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  if (!isAuthModalOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email || !password) return;
    setLoading(true);
    await signInAdmin(email, password);
    setLoading(false);
  };

  const handleGoogleSignIn = async () => {
    setLoading(true);
    await signInWithGoogle();
    setLoading(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-login-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/60 backdrop-blur-xs p-4"
      onClick={closeAuthModal}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white border border-black/15 shadow-2xl p-6 text-black"
        style={{ fontFamily: 'var(--font-primary)' }}
      >
        <div className="flex items-center justify-between pb-3 mb-4 border-b border-black/10">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-black/70" />
            <h2 id="admin-login-title" className="text-sm font-medium tracking-tight">
              Administrator Sign-In
            </h2>
          </div>
          <button
            type="button"
            onClick={closeAuthModal}
            className="p-1 text-black/40 hover:text-black transition-colors cursor-pointer"
            aria-label="Close sign-in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {currentUser && isVerifiedAdmin ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Verified admin: <strong>{currentUser.email}</strong>
              </span>
            </div>
            <p className="text-xs text-black/60 leading-relaxed">
              You are authenticated for permanent media uploads, renaming, deletions, and portfolio saves.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={closeAuthModal}
                className="px-3 py-1.5 text-xs bg-black text-white hover:bg-black/80 transition-colors cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={logOut}
                className="px-3 py-1.5 text-xs border border-black/20 hover:border-black text-black transition-colors cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-xs text-black/65 leading-relaxed">
              Sign in with the verified administrator account (<strong>{ADMIN_EMAIL}</strong>) to upload, rename, or delete images in the permanent media library.
            </p>

            {currentUser && !isVerifiedAdmin && (
              <div className="flex items-start justify-between gap-2 p-2.5 bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                <span>
                  Currently signed in as <strong>{currentUser.email || 'guest'}</strong> (no admin access).
                </span>
                <button
                  type="button"
                  onClick={logOut}
                  className="underline shrink-0 hover:text-black cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            )}

            {loginError && (
              <div className="flex items-start gap-1.5 p-2.5 bg-red-50 border border-red-200 text-red-700 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{loginError}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="w-full py-2.5 bg-black text-white text-xs font-medium hover:bg-black/85 disabled:opacity-50 transition-colors cursor-pointer"
            >
              {loading ? 'Signing in...' : 'Continue with Google'}
            </button>

            <div className="relative my-2">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-black/10" />
              </div>
              <div className="relative flex justify-center text-[10px] uppercase tracking-wider">
                <span className="bg-white px-2 text-black/40">Or email &amp; password</span>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3">
              <div>
                <label className="block text-[11px] uppercase tracking-wider text-black/50 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="w-full px-2.5 py-1.5 text-xs border border-black/20 focus:outline-none focus:border-black"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-wider text-black/50 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder="Enter password"
                  className="w-full px-2.5 py-1.5 text-xs border border-black/20 focus:outline-none focus:border-black"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2 border border-black text-black text-xs font-medium hover:bg-black hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                {loading ? 'Verifying...' : 'Sign In'}
              </button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
