import { applicationDefault, cert, getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { FieldValue, getFirestore, type Firestore } from 'firebase-admin/firestore';

let database: Firestore | null | undefined;

export function initDb(): Firestore | null {
  if (database !== undefined) return database;

  try {
    const projectId = process.env.FIREBASE_PROJECT_ID || 'prompt-kit-7a67e';
    const serviceAccount = process.env.FIREBASE_SERVICE_ACCOUNT;
    if (!getApps().some(app => app.name === '[DEFAULT]')) {
      if (process.env.FIRESTORE_EMULATOR_HOST && process.env.FIREBASE_AUTH_EMULATOR_HOST) {
        initializeApp({ projectId });
      } else if (serviceAccount) {
        initializeApp({ projectId, credential: cert(JSON.parse(serviceAccount)) });
      } else if (process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.K_SERVICE) {
        initializeApp({ projectId, credential: applicationDefault() });
      } else {
        database = null;
        return database;
      }
    }
    database = getFirestore(getApp());
  } catch {
    console.warn('[Firebase Admin] Initialization failed.');
    database = null;
  }
  return database;
}

export async function verifyFirebaseToken(authorization: unknown): Promise<DecodedIdToken | null> {
  const token = typeof authorization === 'string' ? /^Bearer ([^\s]+)$/i.exec(authorization)?.[1] : undefined;
  if (!token || !initDb()) return null;
  try {
    return await getAuth().verifyIdToken(token);
  } catch {
    return null;
  }
}

export async function getPlatformConfig() {
  const firestore = initDb();
  if (!firestore) return null;
  const config = await firestore.collection('platform_config').doc('default').get();
  const data = config.data();
  return data ? { defaultProvider: data.defaultProvider, defaultModel: data.defaultModel } : null;
}

export async function savePlatformConfig(config: {
  defaultProvider: string;
  defaultModel: string;
  updatedBy: string;
}) {
  const firestore = initDb();
  if (!firestore) throw new Error('Firebase is unavailable.');
  await firestore.collection('platform_config').doc('default').set({
    ...config,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
}
