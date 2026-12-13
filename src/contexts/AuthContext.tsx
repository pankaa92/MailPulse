import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import { apiFetch } from '../lib/apiClient.ts';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  backendVerified: boolean;
  backendError: string | null;
  retryBackendSync: () => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function syncUserToFirestoreAndBackend(
  firebaseUser: User,
): Promise<{ ok: boolean; error: string | null }> {
  try {
    await apiFetch('/api/auth/verify', { method: 'POST' });
  } catch (err) {
    console.error('Backend token verification warning:', err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach MailPulse API backend.',
    };
  }

  // Strictly enforce verified email before writing to Firestore (per security rules)
  if (firebaseUser.emailVerified && firebaseUser.email) {
    const userPath = `users/${firebaseUser.uid}`;
    try {
      const userRef = doc(db, 'users', firebaseUser.uid);
      const snap = await getDoc(userRef);
      if (!snap.exists()) {
        await setDoc(userRef, {
          uid: firebaseUser.uid,
          email: firebaseUser.email,
          displayName: firebaseUser.displayName || firebaseUser.email.split('@')[0],
          plan: 'starter',
          privacyConsentAccepted: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const prefRef = doc(db, 'users', firebaseUser.uid, 'preferences', 'default');
      const prefSnap = await getDoc(prefRef);
      if (!prefSnap.exists()) {
        await setDoc(prefRef, {
          userId: firebaseUser.uid,
          globalTrackingEnabled: true,
          defaultComposeTracking: false,
          gmailEnabled: true,
          outlookEnabled: true,
          yahooEnabled: true,
          trackLinksByDefault: true,
          retentionDays: 90,
          updatedAt: serverTimestamp(),
        });
      }

      const notifRef = doc(db, 'users', firebaseUser.uid, 'notificationSettings', 'default');
      const notifSnap = await getDoc(notifRef);
      if (!notifSnap.exists()) {
        await setDoc(notifRef, {
          userId: firebaseUser.uid,
          openNotifications: true,
          clickNotifications: true,
          issueNotifications: true,
          quietHoursEnabled: false,
          quietHoursStart: '22:00',
          quietHoursEnd: '07:00',
          soundEnabled: true,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }
  }

  return { ok: true, error: null };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [backendVerified, setBackendVerified] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  const runSync = async (nextUser: User) => {
    const result = await syncUserToFirestoreAndBackend(nextUser);
    setBackendVerified(result.ok);
    setBackendError(result.error);
  };

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        await runSync(nextUser);
      } else {
        setBackendVerified(false);
        setBackendError(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const retryBackendSync = async () => {
    if (auth.currentUser) {
      await runSync(auth.currentUser);
    }
  };

  const signInWithGoogle = async () => {
    await signInWithPopup(auth, googleProvider);
  };

  const signInWithEmail = async (email: string, password: string) => {
    await signInWithEmailAndPassword(auth, email, password);
  };

  const signUpWithEmail = async (email: string, password: string, displayName: string) => {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    if (displayName.trim()) {
      await updateProfile(credential.user, { displayName: displayName.trim() });
    }
    await sendEmailVerification(credential.user);
  };

  const resetPassword = async (email: string) => {
    await sendPasswordResetEmail(auth, email);
  };

  const resendVerification = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const logout = async () => {
    await signOut(auth);
  };

  const deleteAccount = async () => {
    if (!auth.currentUser) return;
    await apiFetch('/api/account', { method: 'DELETE' });
    await deleteUser(auth.currentUser);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        backendVerified,
        backendError,
        retryBackendSync,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        resetPassword,
        resendVerification,
        logout,
        deleteAccount,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
