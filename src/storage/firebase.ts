// Firebase Firestore 数据存储层
// IndexedDB stores prompts only in explicitly local mode.

import { initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  initializeAuth,
  indexedDBLocalPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  browserPopupRedirectResolver,
  type Auth,
  GoogleAuthProvider,
  getIdTokenResult,
  signInWithPopup,
  signOut,
  type User,
  type UserCredential,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDocs,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  query,
  runTransaction,
  where,
  orderBy,
  onSnapshot,
  Timestamp,
  serverTimestamp,
} from 'firebase/firestore';
import { type Prompt, type Tag } from '../types';
import { db as indexedDB } from './db';
import { isPublicPrompt, PUBLIC_PROMPT_STATUSES } from '../utils/promptVisibility';

export type PromptScope = 'public' | 'admin';

// Firebase 配置
const firebaseConfig = {
  apiKey: 'AIzaSyBH2m8ygeTm74ziq5sZhkoXyGkGeXU4ik0',
  authDomain: 'prompt-kit-7a67e.firebaseapp.com',
  projectId: 'prompt-kit-7a67e',
  storageBucket: 'prompt-kit-7a67e.firebasestorage.app',
  messagingSenderId: '922333705782',
  appId: '1:922333705782:web:9cccb79fc85613403a0a97',
  measurementId: 'G-ZN6GNLLSQH',
};

// 初始化 Firebase
let app: ReturnType<typeof initializeApp> | null = null;
let firestore: ReturnType<typeof getFirestore> | null = null;
let auth: Auth | null = null;

let isFirebaseEnabled = false;
let useLocalPrompts = false;

export function initFirebase(config?: FirebaseOptions): void {
  try {
    useLocalPrompts = false;
    const configured = import.meta.env.VITE_FIREBASE_CONFIG;
    const configToUse: FirebaseOptions = config ?? (configured ? JSON.parse(configured) : firebaseConfig);
    if (configured && (!configToUse?.apiKey || !configToUse.projectId)) {
      throw new Error('VITE_FIREBASE_CONFIG must include apiKey and projectId.');
    }
    // 检查配置是否完整
    if (
      configToUse.apiKey &&
      configToUse.projectId &&
      configToUse.apiKey !== 'YOUR_API_KEY'
    ) {
      app = initializeApp(configToUse);
      firestore = getFirestore(app);
      // Restore existing sessions without loading the OAuth iframe on page load.
      auth = initializeAuth(app, {
        persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
      });
      isFirebaseEnabled = true;
      console.log('Firebase initialized successfully');
    } else {
      useLocalPrompts = true;
      console.warn('Firebase config not provided, using IndexedDB only');
      isFirebaseEnabled = false;
    }
  } catch (error) {
    console.error('Failed to initialize Firebase:', error);
    isFirebaseEnabled = false;
  }
}

export function getFirebaseAuth(): Auth | null {
  return auth;
}

export function getFirebaseUser(): User | null {
  return auth?.currentUser ?? null;
}

export async function isCurrentUserAdmin(): Promise<boolean> {
  const user = auth?.currentUser ?? null;
  if (!user) return false;
  try {
    const tokenResult = await getIdTokenResult(user, false);
    return tokenResult?.claims?.admin === true;
  } catch {
    return false;
  }
}

export async function signInWithGoogle(): Promise<UserCredential> {
  if (!auth) {
    throw new Error('Firebase Auth is not initialized');
  }
  const provider = new GoogleAuthProvider();
  return await signInWithPopup(auth, provider, browserPopupRedirectResolver);
}

export async function signOutFirebase(): Promise<void> {
  if (!auth) return;
  await signOut(auth);
}

function readMillis(value: unknown): number | undefined {
  if (value instanceof Timestamp) return value.toMillis();
  return typeof value === 'number' && Number.isFinite(new Date(value).getTime()) ? value : undefined;
}

function cloudFirestore() {
  if (!firestore || !isFirebaseEnabled) throw new Error('Firestore 暂不可用，请稍后重试。');
  return firestore;
}

function promptQuery(scope: PromptScope) {
  const prompts = collection(cloudFirestore(), 'prompts');
  if (scope === 'admin') return query(prompts);
  return query(prompts,
    where('visibility', '==', 'public'),
    where('isDeleted', '==', false),
    where('status', 'in', PUBLIC_PROMPT_STATUSES));
}

function visiblePrompts(prompts: Prompt[], scope: PromptScope): Prompt[] {
  return (scope === 'public' ? prompts.filter(isPublicPrompt) : prompts).sort((a, b) => b.createdAt - a.createdAt);
}

// 将 Firestore 文档转换为 Prompt
// Handles both old documents (minimal fields) and new ones (full schema)
function docToPrompt(docData: any): Prompt {
  const data = docData.data();
  return {
    id: docData.id,
    title: data.title || '',
    content: data.content || '',
    createdAt: readMillis(data.createdAt) ?? Date.now(),
    updatedAt: readMillis(data.updatedAt) ?? readMillis(data.createdAt) ?? 0,
    favorite: data.favorite ?? false,
    usageCount: data.usageCount ?? 0,
    lastUsedAt: readMillis(data.lastUsedAt),
    // New schema fields — read if present, undefined otherwise
    slug: data.slug,
    summary: data.summary,
    category: data.category,
    language: data.language,
    status: data.status,
    visibility: data.visibility,
    tagIds: data.tagIds ?? [],
    tagNames: data.tagNames ?? [],
    searchTokens: data.searchTokens ?? [],
    runCount: data.runCount ?? 0,
    createdBy: data.createdBy,
    updatedBy: data.updatedBy,
    isDeleted: data.isDeleted,
    sampleOutput: data.sampleOutput,
    sampleInput: data.sampleInput,
    usageMode: data.usageMode,
    inputHint: data.inputHint,
    outputHint: data.outputHint,
    usageNotes: data.usageNotes,
    trialInputMaxChars: data.trialInputMaxChars,
  };
}

// 将 Firestore 文档转换为 Tag
function docToTag(docData: any): Tag {
  const data = docData.data();
  return {
    id: docData.id,
    slug: data.slug || '',
    name: data.name || '',
    description: data.description,
    color: data.color,
    aliases: data.aliases ?? [],
    parentId: data.parentId,
    path: data.path,
    promptCount: data.promptCount ?? 0,
    usageCount: data.usageCount ?? 0,
    isActive: data.isActive ?? true,
    isSystem: data.isSystem ?? false,
    createdAt: readMillis(data.createdAt) ?? Date.now(),
    updatedAt: readMillis(data.updatedAt) ?? readMillis(data.createdAt) ?? 0,
  };
}


class FirebaseService {
  // Listeners for non-Firebase mode: notified after local mutations
  // so we don't need to poll IndexedDB every second.
  private localListeners = new Set<(prompts: Prompt[]) => void>();

  /**
   * Notify all local listeners by reading current IndexedDB state.
   * Only used when Firebase is disabled (no Firestore onSnapshot).
   */
  private async notifyLocalListeners(): Promise<void> {
    if (this.localListeners.size === 0) return;
    try {
      const prompts = await indexedDB.getAllPrompts();
      this.localListeners.forEach((cb) => cb(prompts));
    } catch (error) {
      console.error('Failed to notify local listeners:', error);
    }
  }

  async savePrompt(prompt: Prompt): Promise<void> {
    if (useLocalPrompts) {
      await indexedDB.init();
      await indexedDB.savePrompt(prompt);
      await this.notifyLocalListeners();
      return;
    }

    const { id, createdAt, updatedAt: _updatedAt, lastUsedAt, ...fields } = prompt;
    const data = Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));
    const store = cloudFirestore();
    const ref = doc(store, 'prompts', id);
    await runTransaction(store, async transaction => {
      const existing = await transaction.get(ref);
      if (existing.exists()) throw new Error('该指令 ID 已存在。');
      transaction.set(ref, {
        ...data,
        createdAt: Timestamp.fromMillis(createdAt),
        updatedAt: serverTimestamp(),
        lastUsedAt: lastUsedAt === undefined ? null : Timestamp.fromMillis(lastUsedAt),
      });
    });
  }

  async updatePromptDoc(id: string, updates: Partial<Prompt>, expectedUpdatedAt?: number): Promise<void> {
    if (useLocalPrompts) {
      await indexedDB.init();
      const existing = await indexedDB.getPrompt(id);
      if (!existing) throw new Error('找不到这条指令。');
      await indexedDB.savePrompt({ ...existing, ...updates, id, updatedAt: Date.now() });
      await this.notifyLocalListeners();
      return;
    }

    const data = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
    const store = cloudFirestore();
    const ref = doc(store, 'prompts', id);
    await runTransaction(store, async transaction => {
      const current = await transaction.get(ref);
      if (!current.exists()) throw new Error('找不到这条指令。');
      if (expectedUpdatedAt !== undefined && docToPrompt(current).updatedAt !== expectedUpdatedAt) {
        throw new Error('指令已在其他位置更新。请重新加载后再保存。');
      }
      transaction.update(ref, { ...data, updatedAt: serverTimestamp() });
    });
  }

  async getPrompt(id: string, scope: PromptScope = 'public'): Promise<Prompt | null> {
    if (useLocalPrompts) {
      await indexedDB.init();
      const local = await indexedDB.getPrompt(id);
      return local && (scope === 'admin' || isPublicPrompt(local)) ? local : null;
    }
    const ref = doc(cloudFirestore(), 'prompts', id);
    try {
      const snapshot = await getDocFromServer(ref);
      if (scope === 'public' && snapshot.metadata.hasPendingWrites) return null;
      if (!snapshot.exists() || (scope === 'public' && !isPublicPrompt(snapshot.data()))) {
        return null;
      }
      return docToPrompt(snapshot);
    } catch (error) {
      if (scope === 'public' && (error as { code?: string }).code === 'permission-denied') {
        return null;
      }
      throw error;
    }
  }

  async getAllPrompts(scope: PromptScope = 'public'): Promise<Prompt[]> {
    if (useLocalPrompts) {
      await indexedDB.init();
      return visiblePrompts(await indexedDB.getAllPrompts(), scope);
    }
    const snapshot = await getDocsFromServer(promptQuery(scope));
    const confirmed = scope === 'public' ? snapshot.docs.filter(item => !item.metadata.hasPendingWrites) : snapshot.docs;
    return visiblePrompts(confirmed.map(docToPrompt), scope);
  }

  async getPromptsWithTag(tagId: string): Promise<Prompt[]> {
    const prompts = collection(cloudFirestore(), 'prompts');
    const snapshot = await getDocsFromServer(query(prompts, where('tagIds', 'array-contains', tagId)));
    return snapshot.docs.map(docToPrompt);
  }

  subscribeToPublishedPrompt(id: string, callback: (prompt: Prompt | null) => void, onError?: (error: unknown) => void): (() => void) | null {
    if (useLocalPrompts) return this.subscribeToPrompts(prompts => callback(prompts.find(prompt => prompt.id === id) ?? null), onError);

    let confirmed = false;
    const offline = () => onError?.(new Error('无法连接指令库，请恢复网络后重试。'));
    const unavailable = () => callback(null);
    try {
      const ref = doc(cloudFirestore(), 'prompts', id);
      const unsubscribe = onSnapshot(ref, { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache) {
          if (confirmed || !navigator.onLine) offline();
          return;
        }
        if (snapshot.metadata.hasPendingWrites) return;
        confirmed = true;
        if (!snapshot.exists() || !isPublicPrompt(snapshot.data())) unavailable();
        else callback(docToPrompt(snapshot));
      }, error => {
        if (error.code === 'permission-denied') unavailable();
        else onError?.(error);
      });
      window.addEventListener('offline', offline);
      return () => {
        unsubscribe();
        window.removeEventListener('offline', offline);
      };
    } catch (error) {
      onError?.(error);
      return null;
    }
  }

  async deletePrompt(id: string): Promise<void> {
    if (useLocalPrompts) {
      await indexedDB.init();
      await indexedDB.deletePrompt(id);
      await this.notifyLocalListeners();
      return;
    }

    const store = cloudFirestore();
    await runTransaction(store, async transaction => {
      transaction.delete(doc(store, 'prompts', id));
    });
  }

  async searchPrompts(searchQuery: string): Promise<Prompt[]> {
    const text = searchQuery.toLowerCase();
    return (await this.getAllPrompts()).filter(prompt =>
      prompt.title.toLowerCase().includes(text) || prompt.content.toLowerCase().includes(text));
  }

  subscribeToPrompts(
    callback: (prompts: Prompt[]) => void,
    onError?: (error: unknown) => void,
    scope: PromptScope = 'public',
  ): (() => void) | null {
    if (useLocalPrompts) {
      let active = true;
      const notify = (prompts: Prompt[]) => {
        if (active) callback(visiblePrompts([...prompts], scope));
      };
      this.localListeners.add(notify);
      void indexedDB.init().then(() => indexedDB.getAllPrompts()).then(notify).catch(error => {
        if (active) onError?.(error);
      });
      return () => { active = false; this.localListeners.delete(notify); };
    }

    let waitingForServer = true;
    const reportOffline = () => {
      callback([]);
      onError?.(new Error('无法连接指令库，请恢复网络后重试。'));
    };

    try {
      const unsubscribe = onSnapshot(promptQuery(scope), { includeMetadataChanges: true }, snapshot => {
        if (snapshot.metadata.fromCache) {
          if (!waitingForServer || !navigator.onLine) reportOffline();
          return;
        }
        if (snapshot.metadata.hasPendingWrites) return;
        waitingForServer = false;
        callback(visiblePrompts(snapshot.docs.map(docToPrompt), scope));
      }, error => {
        callback([]);
        onError?.(error);
      });
      window.addEventListener('offline', reportOffline);
      return () => {
        unsubscribe();
        window.removeEventListener('offline', reportOffline);
      };
    } catch (error) {
      onError?.(error);
      return null;
    }
  }

  // ─── Tag CRUD ────────────────────────────────────────────────

  /**
   * Save a tag to Firestore
   */
  async saveTag(tag: Tag): Promise<void> {
    const store = cloudFirestore();
    await runTransaction(store, async transaction => {
      const tagRef = doc(store, 'tags', tag.id);
      transaction.set(tagRef, {
        slug: tag.slug,
        name: tag.name,
        description: tag.description ?? null,
        color: tag.color ?? null,
        aliases: tag.aliases ?? [],
        parentId: tag.parentId ?? null,
        path: tag.path ?? null,
        promptCount: tag.promptCount ?? 0,
        usageCount: tag.usageCount ?? 0,
        isActive: tag.isActive ?? true,
        isSystem: tag.isSystem ?? false,
        createdAt: Timestamp.fromMillis(tag.createdAt),
        updatedAt: serverTimestamp(),
      }, { merge: true });
    });
  }

  /**
   * Get a single tag by ID
   */
  async getTag(id: string): Promise<Tag | null> {
    if (!isFirebaseEnabled || !firestore) return null;
    try {
      const tagRef = doc(firestore, 'tags', id);
      const tagSnap = await getDoc(tagRef);
      if (tagSnap.exists()) {
        return docToTag(tagSnap);
      }
    } catch (error) {
      console.error('Failed to get tag from Firestore:', error);
    }
    return null;
  }

  /**
   * Get all tags
   */
  async getAllTags(): Promise<Tag[]> {
    if (!isFirebaseEnabled || !firestore) return [];
    try {
      const q = query(collection(firestore, 'tags'), orderBy('name', 'asc'));
      const snapshot = await getDocs(q);
      return snapshot.docs.map((d) => docToTag(d));
    } catch (error) {
      console.error('Failed to get tags from Firestore:', error);
      return [];
    }
  }

  /**
   * Delete a tag from Firestore
   */
  async deleteTag(id: string): Promise<void> {
    const store = cloudFirestore();
    await runTransaction(store, async transaction => {
      transaction.delete(doc(store, 'tags', id));
    });
  }

  /**
   * Subscribe to real-time tag updates
   */
  subscribeToTags(
    callback: (tags: Tag[]) => void
  ): (() => void) | null {
    if (!isFirebaseEnabled || !firestore) {
      // No tags in offline mode
      callback([]);
      return () => {};
    }
    try {
      const q = query(collection(firestore, 'tags'), orderBy('name', 'asc'));
      const unsubscribe = onSnapshot(
        q,
        (snapshot) => {
          const tags = snapshot.docs.map((d) => docToTag(d));
          callback(tags);
        },
        (error) => {
          console.error('Firestore tags subscription error:', error);
          callback([]);
        }
      );
      return unsubscribe;
    } catch (error) {
      console.error('Failed to subscribe to tags:', error);
      return null;
    }
  }

  // ─── Settings CRUD ───────────────────────────────────────────

  /**
   * Get dynamic AI models configuration from Firestore
   */
  async getAiModelsConfig(): Promise<any[] | null> {
    if (isFirebaseEnabled && firestore) {
      try {
        const docRef = doc(firestore, 'settings', 'ai_models');
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          const data = snap.data();
          if (data.providers && Array.isArray(data.providers)) {
            return data.providers;
          }
        }
      } catch (error) {
        console.error('Failed to load AI models from Firestore:', error);
      }
    }
    return null;
  }
}

export const firebaseService = new FirebaseService();

// 导出初始化函数
