/**
 * Add a controlled response for API routes on the Firebase static demo.
 * Vercel remains the only target with same-origin functions.
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function writeFirebaseStaticResponse({
  distDir = process.env.SEO_DIST_DIR || resolve(ROOT_DIR, 'dist'),
} = {}) {
  const outputPath = resolve(distDir, 'api-unavailable.json');
  const body = {
    code: 'firebase_static_demo',
    error:
      'API functions are available on the canonical Vercel deployment. This Firebase Hosting target is a static demo.',
  };
  mkdirSync(distDir, { recursive: true });
  writeFileSync(outputPath, `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  return outputPath;
}

async function main() {
  const outputPath = writeFirebaseStaticResponse();
  console.log(`[firebase-static] Wrote API fallback response to ${outputPath}.`);
}

const isMain =
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  main().catch((error) => {
    console.error(
      `[firebase-static] Static API response generation failed: ${error.message}`
    );
    process.exitCode = 1;
  });
}
