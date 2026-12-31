import React, { createContext, useContext, useState, useEffect } from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  GoogleAuthProvider,
  signInWithPopup,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db } from '../firebase';

export const ADMIN_EMAIL = 'martehaaheim@hotmail.com';

interface AuthContextType {
  currentUser: User | null;
  authReady: boolean;
  /** True only when signed in as a verified administrator (required for uploads, deletes & cloud saves). */
  isVerifiedAdmin: boolean;
  /** Backwards-compatible alias for verified admin status. */
  isAdmin: boolean;
  isLoadingAuth: boolean;
  loginError: string | null;
  signInAdmin: (email: string, pass: string) => Promise<boolean>;
  signInWithGoogle: () => Promise<boolean>;
  getIdToken: () => Promise<string | null>;
  logOut: () => Promise<void>;
  isAuthModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
}

const AuthContext = createContext<AuthContextType | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [hasAdminDoc, setHasAdminDoc] = useState<boolean>(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState<boolean>(true);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState<boolean>(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setCurrentUser(user);
      if (user && !user.isAnonymous) {
        const emailMatches =
          Boolean(user.emailVerified) &&
          (user.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase();
        if (emailMatches) {
          setHasAdminDoc(true);
        } else {
          try {
            const adminSnap = await getDoc(doc(db, 'admins', user.uid));
            setHasAdminDoc(adminSnap.exists());
          } catch {
            setHasAdminDoc(false);
          }
        }
      } else {
        setHasAdminDoc(false);
      }
      setIsLoadingAuth(false);
    });
    return () => unsubscribe();
  }, []);

  const isVerifiedAdmin = Boolean(
    currentUser &&
      !currentUser.isAnonymous &&
      ((currentUser.emailVerified &&
        (currentUser.email || '').toLowerCase() === ADMIN_EMAIL.toLowerCase()) ||
        hasAdminDoc)
  );

  const signInAdmin = async (email: string, pass: string): Promise<boolean> => {
    setLoginError(null);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), pass);
      const user = cred.user;
      if (
        !user.emailVerified ||
        (user.email || '').toLowerCase() !== ADMIN_EMAIL.toLowerCase()
      ) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          if (!adminSnap.exists()) {
            setLoginError(
              `Signed in as ${user.email || 'user'}, but media management requires the verified admin account (${ADMIN_EMAIL}).`
            );
            return false;
          }
        } catch {
          setLoginError(
            `Administrator access is restricted to verified account ${ADMIN_EMAIL}.`
          );
          return false;
        }
      }
      setIsAuthModalOpen(false);
      return true;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Authentication failed. Check your credentials.';
      setLoginError(message);
      return false;
    }
  };

  const signInWithGoogle = async (): Promise<boolean> => {
    setLoginError(null);
    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      const cred = await signInWithPopup(auth, provider);
      const user = cred.user;
      if (
        !user.emailVerified ||
        (user.email || '').toLowerCase() !== ADMIN_EMAIL.toLowerCase()
      ) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', user.uid));
          if (!adminSnap.exists()) {
            setLoginError(
              `Signed in as ${user.email || 'account'}, which is not authorized as administrator. Please sign in with ${ADMIN_EMAIL}.`
            );
            return false;
          }
        } catch {
          setLoginError(
            `Please sign in with the authorized administrator Google account (${ADMIN_EMAIL}).`
          );
          return false;
        }
      }
      setIsAuthModalOpen(false);
      return true;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Google Sign-In was cancelled or failed.';
      setLoginError(message);
      return false;
    }
  };

  const getIdToken = async (): Promise<string | null> => {
    if (!auth.currentUser || auth.currentUser.isAnonymous) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  };

  const logOut = async () => {
    await signOut(auth);
    setHasAdminDoc(false);
  };

  return (
    <AuthContext.Provider
      value={{
        currentUser,
        authReady: !isLoadingAuth,
        isVerifiedAdmin,
        isAdmin: isVerifiedAdmin,
        isLoadingAuth,
        loginError,
        signInAdmin,
        signInWithGoogle,
        getIdToken,
        logOut,
        isAuthModalOpen,
        openAuthModal: () => setIsAuthModalOpen(true),
        closeAuthModal: () => {
          setIsAuthModalOpen(false);
          setLoginError(null);
        },
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
