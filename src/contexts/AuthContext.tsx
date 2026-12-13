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
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  signUpWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  resendVerification: () => Promise<void>;
  logout: () => Promise<void>;
  deleteAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function syncUserToFirestoreAndBackend(firebaseUser: User): Promise<boolean> {
  try {
    await apiFetch('/api/auth/verify', { method: 'POST' });
  } catch (err) {
    console.error('Backend token verification warning:', err);
    return false;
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

  return true;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [backendVerified, setBackendVerified] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        const ok = await syncUserToFirestoreAndBackend(nextUser);
        setBackendVerified(ok);
      } else {
        setBackendVerified(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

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
