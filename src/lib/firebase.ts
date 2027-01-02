import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  type UserCredential,
  createUserWithEmailAndPassword,
  getAuth,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
auth.languageCode = 'id';
export const googleAuthProvider = new GoogleAuthProvider();

export const signInWithGoogle = () => signInWithPopup(auth, googleAuthProvider);
export const logOut = () => signOut(auth);

export async function registerWithEmailPassword(params: {
  displayName: string;
  email: string;
  password: string;
}): Promise<UserCredential> {
  const credential = await createUserWithEmailAndPassword(
    auth,
    params.email.trim(),
    params.password,
  );
  const cleanName = params.displayName.trim();
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName });
  }
  auth.languageCode = 'id';
  await sendEmailVerification(credential.user);
  return credential;
}

export async function signInWithEmail(params: {
  email: string;
  password: string;
}): Promise<UserCredential> {
  return signInWithEmailAndPassword(auth, params.email.trim(), params.password);
}

export async function sendResetPassword(email: string): Promise<void> {
  auth.languageCode = 'id';
  await sendPasswordResetEmail(auth, email.trim());
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('Tidak ada sesi pengguna yang aktif.');
  }
  auth.languageCode = 'id';
  await sendEmailVerification(auth.currentUser);
}

export async function reloadCurrentUser(): Promise<boolean> {
  if (!auth.currentUser) return false;
  await auth.currentUser.reload();
  if (auth.currentUser.emailVerified) {
    await auth.currentUser.getIdToken(true);
  }
  return Boolean(auth.currentUser.emailVerified);
}

export async function ensureVerifiedUserToken(): Promise<void> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Sesi login tidak ditemukan. Silakan masuk kembali.');
  }
  if (!currentUser.emailVerified) {
    await currentUser.reload();
    if (!currentUser.emailVerified) {
      throw new Error(
        'Email akun Anda belum terverifikasi (emailVerified = false). Periksa kotak masuk atau folder Spam untuk email dari VentureLedger ERP, lalu klik "Sudah Verifikasi".',
      );
    }
    await currentUser.getIdToken(true);
  }
}

export async function refreshAuthTokenAfterPermissionDenied(): Promise<{
  emailVerified: boolean;
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    return { emailVerified: false };
  }
  await currentUser.reload();
  await currentUser.getIdToken(true);
  return { emailVerified: Boolean(currentUser.emailVerified) };
}


async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  const token = await user.getIdToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
