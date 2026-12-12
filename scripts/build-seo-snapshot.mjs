/**
 * Build one metadata-only snapshot for both sitemap generation and prerendering.
 *
 * Production builds are strict. Offline/local builds without credentials write
 * a valid empty snapshot so the sitemap and static routes still build.
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const DEFAULT_SNAPSHOT_PATH = resolve(
  ROOT_DIR,
  'node_modules/.cache/prompt-kit/seo-prompts.json'
);
export const PUBLIC_PROMPT_STATUSES = new Set(['published', 'active']);

const SNAPSHOT_SCHEMA_VERSION = 1;
const SAFE_PROMPT_ID = /^[A-Za-z0-9._-]+$/;

export function hasFirebaseCredentials(env = process.env) {
  return Boolean(
    env.FIREBASE_SERVICE_ACCOUNT ||
      env.GOOGLE_APPLICATION_CREDENTIALS
  );
}

export function isStrictSeoBuild(env = process.env) {
  return env.VERCEL_ENV === 'production' || env.BUILD_SEO_STRICT === '1';
}

export function resolveSnapshotPath(env = process.env) {
  return resolve(env.SEO_SNAPSHOT_PATH || DEFAULT_SNAPSHOT_PATH);
}

/**
 * The shared public visibility contract is explicit. Missing legacy fields are
 * intentionally excluded until the migration script fills them.
 */
export function isPublicPromptRecord(data) {
  return Boolean(
    data &&
      PUBLIC_PROMPT_STATUSES.has(data.status) &&
      data.visibility === 'public' &&
      data.isDeleted === false
  );
}

function toUpdatedAtMillis(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  if (value && typeof value.toMillis === 'function') {
    const millis = value.toMillis();
    return Number.isFinite(millis) ? millis : 0;
  }
  if (
    value &&
    typeof value.seconds === 'number' &&
    Number.isFinite(value.seconds)
  ) {
    return value.seconds * 1000;
  }
  return 0;
}

function cleanString(value, fallback = '') {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function cleanTags(value) {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((tag) => typeof tag === 'string' && tag.trim()).map((tag) => tag.trim()))];
}

export function sanitizePublicPrompt(id, data) {
  if (
    typeof id !== 'string' ||
    !SAFE_PROMPT_ID.test(id) ||
    id === '.' ||
    id === '..' ||
    !isPublicPromptRecord(data)
  ) {
    return null;
  }

  return {
    id,
    title: cleanString(data.title, 'Untitled Prompt'),
    summary: cleanString(data.summary),
    category: cleanString(data.category, 'General'),
    language: cleanString(data.language, 'zh-Hant'),
    tagNames: cleanTags(data.tagNames),
    updatedAt: toUpdatedAtMillis(data.updatedAt),
    status: data.status,
    visibility: 'public',
    isDeleted: false,
  };
}

export function buildSeoSnapshot(
  documents,
  {
    source = 'firestore',
    generatedAt = new Date().toISOString(),
    strict = false,
  } = {}
) {
  if (!Array.isArray(documents)) {
    throw new TypeError('SEO snapshot input must be an array');
  }

  const prompts = documents
    .map((document) => {
      if (!document || typeof document !== 'object') return null;
      return sanitizePublicPrompt(document.id, document.data);
    })
    .filter(Boolean)
    .sort(
      (left, right) =>
        right.updatedAt - left.updatedAt ||
        left.id.localeCompare(right.id)
    );

  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    generatedAt,
    source,
    strict,
    publicPromptCount: prompts.length,
    prompts,
  };
}

export function createEmptySeoSnapshot({
  generatedAt = new Date().toISOString(),
  strict = false,
  source = 'offline',
} = {}) {
  return {
    schemaVersion: SNAPSHOT_SCHEMA_VERSION,
    generatedAt,
    source,
    strict,
    publicPromptCount: 0,
    prompts: [],
  };
}

export function assertValidSeoSnapshot(snapshot) {
  if (!snapshot || snapshot.schemaVersion !== SNAPSHOT_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported SEO snapshot schema. Expected version ${SNAPSHOT_SCHEMA_VERSION}.`
    );
  }
  if (!Array.isArray(snapshot.prompts)) {
    throw new Error('SEO snapshot prompts must be an array.');
  }
  if (snapshot.publicPromptCount !== snapshot.prompts.length) {
    throw new Error('SEO snapshot publicPromptCount does not match prompts.length.');
  }

  for (const prompt of snapshot.prompts) {
    if (!isPublicPromptRecord(prompt) || !SAFE_PROMPT_ID.test(prompt.id)) {
      throw new Error(`SEO snapshot contains a non-public prompt: ${prompt?.id || '(unknown)'}`);
    }
  }

  return snapshot;
}

export function readSeoSnapshot(snapshotPath = resolveSnapshotPath()) {
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(snapshotPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `Unable to read SEO snapshot at ${snapshotPath}. Run "npm run seo:snapshot" before sitemap or prerender generation.`,
      { cause: error }
    );
  }
  return assertValidSeoSnapshot(parsed);
}

export function writeSeoSnapshot(
  snapshot,
  snapshotPath = resolveSnapshotPath()
) {
  assertValidSeoSnapshot(snapshot);
  mkdirSync(dirname(snapshotPath), { recursive: true });
  writeFileSync(snapshotPath, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8');
  return snapshotPath;
}

export async function createSeoSnapshot({
  loadPublicPrompts = loadFirestorePublicPrompts,
  credentialsAvailable = hasFirebaseCredentials(),
  strict = isStrictSeoBuild(),
  now = new Date().toISOString(),
} = {}) {
  if (!credentialsAvailable) {
    if (strict) {
      throw new Error(
        'Strict SEO build requires FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS.'
      );
    }
    return createEmptySeoSnapshot({ generatedAt: now, strict, source: 'offline' });
  }

  if (typeof loadPublicPrompts !== 'function') {
    throw new TypeError('loadPublicPrompts must be a function');
  }

  try {
    const documents = await loadPublicPrompts();
    return buildSeoSnapshot(documents, {
      source: 'firestore',
      generatedAt: now,
      strict,
    });
  } catch (error) {
    if (strict) {
      throw new Error('Strict SEO build failed while querying public prompts.', {
        cause: error,
      });
    }
    console.warn(
      `[seo] Prompt query failed; writing an empty snapshot: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
    return createEmptySeoSnapshot({ generatedAt: now, strict, source: 'offline' });
  }
}

export async function loadFirestorePublicPrompts(env = process.env) {
  const { applicationDefault, cert, getApps, initializeApp } = await import(
    'firebase-admin/app'
  );
  const { getFirestore } = await import('firebase-admin/firestore');

  const projectId = env.FIREBASE_PROJECT_ID || 'prompt-kit-7a67e';
  if (getApps().length === 0) {
    if (env.FIREBASE_SERVICE_ACCOUNT) {
      let serviceAccount;
      try {
        serviceAccount = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
      } catch (error) {
        throw new Error('FIREBASE_SERVICE_ACCOUNT is not valid JSON.', {
          cause: error,
        });
      }
      initializeApp({ credential: cert(serviceAccount), projectId });
    } else if (env.GOOGLE_APPLICATION_CREDENTIALS) {
      initializeApp({ credential: applicationDefault(), projectId });
    } else {
      throw new Error('Firebase credentials are not configured.');
    }
  }

  const snapshot = await getFirestore()
    .collection('prompts')
    .select(
      'title',
      'summary',
      'category',
      'language',
      'tagNames',
      'updatedAt',
      'status',
      'visibility',
      'isDeleted'
    )
    .get();

  return snapshot.docs.map((document) => ({
    id: document.id,
    data: document.data(),
  }));
}

async function main() {
  const strict = isStrictSeoBuild();
  const snapshot = await createSeoSnapshot({ strict });
  const outputPath = writeSeoSnapshot(snapshot);
  console.log(
    `[seo] Wrote ${snapshot.prompts.length} public prompt metadata records to ${outputPath} (${strict ? 'strict' : 'offline-safe'} mode).`
  );
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  main().catch((error) => {
    console.error(`[seo] Snapshot generation failed: ${error.message}`);
    if (error.cause) {
      console.error(`[seo] Cause: ${error.cause.message || error.cause}`);
    }
    process.exitCode = 1;
  });
}
