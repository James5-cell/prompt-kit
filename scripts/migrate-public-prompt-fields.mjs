/**
 * Backfill missing public metadata fields on legacy prompts.
 *
 * The default command writes a reviewable plan and performs no Firestore
 * writes. Apply reads that exact plan, requires an explicit confirmation, and
 * uses every document's captured updateTime as a concurrency precondition.
 */

import {
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_STATUSES = new Set(['published', 'active']);
const PLAN_SCHEMA_VERSION = 1;
const SAFE_PROMPT_ID = /^[A-Za-z0-9._-]+$/;
const SAFE_UPDATE_FIELDS = new Set(['status', 'visibility', 'isDeleted']);

export const DEFAULT_MIGRATION_PLAN_PATH = resolve(
  ROOT_DIR,
  'node_modules/.cache/prompt-kit/public-prompt-migration-plan.json'
);

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function serializeUpdateTime(value) {
  if (
    value &&
    Number.isFinite(value.seconds) &&
    Number.isFinite(value.nanoseconds)
  ) {
    return {
      seconds: value.seconds,
      nanoseconds: value.nanoseconds,
    };
  }
  if (
    value &&
    Number.isFinite(value._seconds) &&
    Number.isFinite(value._nanoseconds)
  ) {
    return {
      seconds: value._seconds,
      nanoseconds: value._nanoseconds,
    };
  }
  return null;
}

/**
 * Legacy records with missing fields are treated as public by the current UI.
 * Only those records are eligible, and only their missing fields are filled.
 */
export function planPublicPromptBackfill(id, data, updateTime) {
  if (!id || !data || typeof data !== 'object') return null;

  const effectiveStatus = hasOwn(data, 'status') ? data.status : 'active';
  const effectiveVisibility = hasOwn(data, 'visibility')
    ? data.visibility
    : 'public';
  const effectiveDeleted = hasOwn(data, 'isDeleted')
    ? data.isDeleted
    : false;

  if (
    !PUBLIC_STATUSES.has(effectiveStatus) ||
    effectiveVisibility !== 'public' ||
    effectiveDeleted !== false
  ) {
    return null;
  }

  const updates = {};
  if (!hasOwn(data, 'visibility')) updates.visibility = 'public';
  if (!hasOwn(data, 'status')) updates.status = 'active';
  if (!hasOwn(data, 'isDeleted')) updates.isDeleted = false;

  if (Object.keys(updates).length === 0) return null;

  const serializedUpdateTime = serializeUpdateTime(updateTime);
  if (!serializedUpdateTime) {
    throw new Error(`Missing updateTime precondition for prompt ${id}.`);
  }

  return {
    id,
    updates,
    updateTime: serializedUpdateTime,
  };
}

export async function loadLegacyBackfillPlan(env = process.env) {
  const { applicationDefault, cert, getApps, initializeApp } = await import(
    'firebase-admin/app'
  );
  const { getFirestore } = await import('firebase-admin/firestore');

  const projectId = env.FIREBASE_PROJECT_ID || 'prompt-kit-7a67e';
  if (getApps().length === 0) {
    if (env.FIREBASE_SERVICE_ACCOUNT) {
      initializeApp({
        credential: cert(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT)),
        projectId,
      });
    } else if (env.GOOGLE_APPLICATION_CREDENTIALS) {
      initializeApp({ credential: applicationDefault(), projectId });
    } else {
      throw new Error(
        'Firebase credentials are required for migration planning. Set FIREBASE_SERVICE_ACCOUNT or GOOGLE_APPLICATION_CREDENTIALS.'
      );
    }
  }

  const db = getFirestore();
  const snapshot = await db
    .collection('prompts')
    .select('status', 'visibility', 'isDeleted')
    .get();
  return snapshot.docs
    .map((document) =>
      planPublicPromptBackfill(
        document.id,
        document.data(),
        document.updateTime
      )
    )
    .filter(Boolean);
}

export function writeMigrationPlan(
  plan,
  planPath = DEFAULT_MIGRATION_PLAN_PATH,
  {
    generatedAt = new Date().toISOString(),
    projectId = process.env.FIREBASE_PROJECT_ID || 'prompt-kit-7a67e',
  } = {}
) {
  const document = {
    schemaVersion: PLAN_SCHEMA_VERSION,
    generatedAt,
    projectId,
    plan,
  };
  mkdirSync(dirname(planPath), { recursive: true });
  writeFileSync(planPath, `${JSON.stringify(document, null, 2)}\n`, 'utf8');
  return planPath;
}

export function readMigrationPlan(planPath = DEFAULT_MIGRATION_PLAN_PATH) {
  let document;
  try {
    document = JSON.parse(readFileSync(planPath, 'utf8'));
  } catch (error) {
    throw new Error(
      `Unable to read reviewed migration plan at ${planPath}. Run the dry-run command first.`,
      { cause: error }
    );
  }

  if (
    document?.schemaVersion !== PLAN_SCHEMA_VERSION ||
    !Array.isArray(document.plan) ||
    typeof document.projectId !== 'string' ||
    !document.projectId
  ) {
    throw new Error('Migration plan has an unsupported schema.');
  }

  for (const item of document.plan) {
    if (!SAFE_PROMPT_ID.test(item.id || '')) {
      throw new Error(`Migration plan contains an invalid prompt id: ${item.id}`);
    }
    if (
      !item.updates ||
      typeof item.updates !== 'object' ||
      Object.keys(item.updates).length === 0 ||
      Object.keys(item.updates).some((key) => !SAFE_UPDATE_FIELDS.has(key))
    ) {
      throw new Error(`Migration plan contains invalid updates for prompt ${item.id}.`);
    }
    if (
      ('status' in item.updates && item.updates.status !== 'active') ||
      ('visibility' in item.updates && item.updates.visibility !== 'public') ||
      ('isDeleted' in item.updates && item.updates.isDeleted !== false)
    ) {
      throw new Error(`Migration plan contains an unsafe value for prompt ${item.id}.`);
    }
    const updateTime = serializeUpdateTime(item.updateTime);
    if (!updateTime) {
      throw new Error(`Migration plan is missing updateTime for prompt ${item.id}.`);
    }
    item.updateTime = updateTime;
  }

  return document;
}

export async function applyLegacyBackfillPlan(plan, env = process.env) {
  if (plan.length === 0) return;
  if (plan.length > 450) {
    throw new Error(
      `The reviewed plan has ${plan.length} records, which exceeds the safe single-batch limit of 450. Split the reviewed plan into smaller batches.`
    );
  }

  for (const item of plan) {
    if (!serializeUpdateTime(item.updateTime)) {
      throw new Error(`Missing updateTime precondition for prompt ${item.id}.`);
    }
  }

  const { Timestamp, getFirestore } = await import(
    'firebase-admin/firestore'
  );
  const { applicationDefault, cert, getApps, initializeApp } = await import(
    'firebase-admin/app'
  );

  const projectId = env.FIREBASE_PROJECT_ID || 'prompt-kit-7a67e';
  if (getApps().length === 0) {
    if (env.FIREBASE_SERVICE_ACCOUNT) {
      initializeApp({
        credential: cert(JSON.parse(env.FIREBASE_SERVICE_ACCOUNT)),
        projectId,
      });
    } else if (env.GOOGLE_APPLICATION_CREDENTIALS) {
      initializeApp({ credential: applicationDefault(), projectId });
    } else {
      throw new Error(
        'Firebase credentials are required to apply a migration plan.'
      );
    }
  }

  const db = getFirestore();
  const batch = db.batch();

  for (const item of plan) {
    const updateTime = serializeUpdateTime(item.updateTime);
    batch.update(
      db.collection('prompts').doc(item.id),
      item.updates,
      {
        lastUpdateTime: new Timestamp(
          updateTime.seconds,
          updateTime.nanoseconds
        ),
      }
    );
  }

  await batch.commit();
}

export function parseMigrationMode(argv = process.argv.slice(2)) {
  const apply = argv.includes('--apply');
  const reviewed = argv.includes('--confirm-reviewed-publication');
  const planFlagIndex = argv.indexOf('--plan');
  const planPath =
    planFlagIndex >= 0 && argv[planFlagIndex + 1]
      ? resolve(argv[planFlagIndex + 1])
      : DEFAULT_MIGRATION_PLAN_PATH;

  if (apply && !reviewed) {
    throw new Error(
      'Refusing to write. Review the dry-run plan, then pass --apply --confirm-reviewed-publication.'
    );
  }

  return { apply, reviewed, planPath };
}

async function main() {
  const { apply, planPath } = parseMigrationMode();

  if (apply) {
    const reviewedDocument = readMigrationPlan(planPath);
    const activeProjectId =
      process.env.FIREBASE_PROJECT_ID || 'prompt-kit-7a67e';
    if (reviewedDocument.projectId !== activeProjectId) {
      throw new Error(
        `Reviewed plan targets ${reviewedDocument.projectId}, but the active project is ${activeProjectId}.`
      );
    }
    console.log(
      `[migrate] Applying the reviewed plan generated at ${reviewedDocument.generatedAt}.`
    );
    await applyLegacyBackfillPlan(reviewedDocument.plan);
    console.log(
      `[migrate] Applied ${reviewedDocument.plan.length} prompt metadata update(s).`
    );
    return;
  }

  const plan = await loadLegacyBackfillPlan();
  const outputPath = writeMigrationPlan(plan, planPath);
  console.log(
    `[migrate] DRY RUN: ${plan.length} legacy public prompt(s) need field backfill.`
  );
  console.log(JSON.stringify(plan, null, 2));
  console.log(
    `[migrate] Review ${outputPath}, back up Firestore, then run the apply command with --confirm-reviewed-publication.`
  );
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  main().catch((error) => {
    console.error(`[migrate] Migration failed: ${error.message}`);
    process.exitCode = 1;
  });
}
