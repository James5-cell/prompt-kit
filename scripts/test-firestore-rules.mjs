import assert from 'node:assert/strict';
import { deleteApp as deleteAdminApp, initializeApp as initAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminStore } from 'firebase-admin/firestore';
import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from 'firebase/auth';
import {
  collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer,
  getFirestore, query, setDoc, where,
} from 'firebase/firestore';

const projectId = 'demo-prompt-kit';
const placeholderPassword = 'emulator-fixture-password-123';
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const storeHost = process.env.FIRESTORE_EMULATOR_HOST;
for (const host of [authHost, storeHost]) {
  assert.match(host ?? '', /^(?:127\.0\.0\.1|localhost):\d+$/, 'Start the Firebase emulators on loopback.');
}
const [firestoreHost, firestorePort] = storeHost.split(':');
const adminApp = initAdminApp({ projectId }, 'rules-admin-fixtures');
const adminStore = getAdminStore(adminApp);
const adminAuth = getAdminAuth(adminApp);
const clientApps = [];

async function client(role) {
  const app = initializeApp({ projectId, apiKey: 'emulator-fixture-key' }, 'rules-' + role);
  clientApps.push(app);
  const store = getFirestore(app);
  connectFirestoreEmulator(store, firestoreHost, Number(firestorePort));
  if (role !== 'guest') {
    const auth = getAuth(app);
    connectAuthEmulator(auth, 'http://' + authHost, { disableWarnings: true });
    const email = role + '@example.invalid';
    const user = await adminAuth.createUser({ email, password: placeholderPassword });
    if (role === 'admin') await adminAuth.setCustomUserClaims(user.uid, { admin: true });
    await signInWithEmailAndPassword(auth, email, placeholderPassword);
  }
  return store;
}

function catalog(store) {
  return query(collection(store, 'prompts'),
    where('visibility', '==', 'public'),
    where('isDeleted', '==', false),
    where('status', 'in', ['published', 'active']));
}

const permissionDenied = error => error.code === 'permission-denied';
try {
  const metadata = { title: 'Fixture', content: 'Example', visibility: 'public', isDeleted: false, status: 'published' };
  const fixtures = {
    published: metadata,
    legacyActive: { ...metadata, status: 'active' },
    draft: { ...metadata, status: 'draft' },
    private: { ...metadata, visibility: 'private' },
    team: { ...metadata, visibility: 'team' },
    deleted: { ...metadata, isDeleted: true },
    unknown: { title: 'Legacy metadata missing' },
  };
  await Promise.all(Object.entries(fixtures).map(([id, value]) => adminStore.collection('prompts').doc(id).set(value)));
  const [guest, member, admin] = await Promise.all(['guest', 'member', 'admin'].map(client));
  for (const store of [guest, member]) {
    const result = await getDocsFromServer(catalog(store));
    assert.deepEqual(result.docs.map(item => item.id).sort(), ['legacyActive', 'published']);
    assert.equal((await getDocFromServer(doc(store, 'prompts', 'published'))).exists(), true);
    for (const id of ['draft', 'private', 'team', 'deleted', 'unknown']) {
      await assert.rejects(getDocFromServer(doc(store, 'prompts', id)), permissionDenied);
    }
    await assert.rejects(getDocsFromServer(collection(store, 'prompts')), permissionDenied);
    await assert.rejects(setDoc(doc(store, 'prompts', 'published'), { usageCount: 1 }, { merge: true }), permissionDenied);
  }
  assert.equal((await getDocsFromServer(collection(admin, 'prompts'))).size, Object.keys(fixtures).length);
  assert.equal((await getDocFromServer(doc(admin, 'prompts', 'private'))).exists(), true);
  await setDoc(doc(admin, 'prompts', 'published'), { status: 'draft' }, { merge: true });
  await assert.rejects(getDocFromServer(doc(guest, 'prompts', 'published')), permissionDenied);
  assert.deepEqual((await getDocsFromServer(catalog(guest))).docs.map(item => item.id), ['legacyActive']);
  console.log('Passed Firestore Rules: guest/member/admin catalog, document access, writes and unpublish.');
} finally {
  await Promise.all(clientApps.map(deleteApp));
  await deleteAdminApp(adminApp);
}
