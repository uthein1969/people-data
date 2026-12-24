import { initializeApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive',
  'https://www.googleapis.com/auth/gmail.send',
];

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

// Flag to indicate if we are in the middle of a sign-in flow.
let isSigningIn = false;
// Cache the access token strictly in memory (never localStorage/sessionStorage).
let cachedAccessToken: string | null = null;

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleSignIn = async (
  loginHint?: string
): Promise<{
  user: User;
  accessToken: string;
} | null> => {
  try {
    isSigningIn = true;
    const trimmedHint = (loginHint || '').trim();
    provider.setCustomParameters(
      trimmedHint
        ? { prompt: 'select_account', login_hint: trimmedHint }
        : { prompt: 'select_account' }
    );
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error('Failed to obtain Google Sheets access token.');
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;

export const clearAccessToken = () => {
  cachedAccessToken = null;
};

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;

export const formatGoogleAuthError = (err: unknown): string => {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';
  const hostname =
    typeof window !== 'undefined' && window.location?.hostname
      ? window.location.hostname
      : 'this domain';

  if (code === 'auth/unauthorized-domain') {
    return `Domain "${hostname}" is not authorized in Firebase Authentication. Open Firebase Console (Project: ${FIREBASE_PROJECT_ID}) → Authentication → Settings → Authorized domains, add "${hostname}", and try again.`;
  }
  if (code === 'auth/popup-blocked') {
    return `Your browser or an extension blocked the Google Sign-In pop-up on "${hostname}". Allow pop-ups for this site and try again.`;
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google Sign-In was closed before completing. Click "Connect with Google" to try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return `Google Sign-In is disabled in Firebase Console (Project: ${FIREBASE_PROJECT_ID}) → Authentication → Sign-in method.`;
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while connecting to Google Sign-In. Check your connection or disable browser trackers/ad-blockers for this site and try again.';
  }
  if (code) {
    return `Google Sign-In failed (${code}). Ensure "${hostname}" is added to Firebase Authorized domains and pop-ups are allowed.`;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Google Sign-In failed. Please allow pop-ups and try again.';
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  await auth.signOut();
};
