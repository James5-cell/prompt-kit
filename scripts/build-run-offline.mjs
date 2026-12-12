/**
 * Run the normal production build without credentials or strict SEO fetching.
 * This is the PR/offline gate and produces static routes with zero dynamic
 * prompt detail pages.
 */

import { spawnSync } from 'node:child_process';

const childEnv = { ...process.env, BUILD_SEO_STRICT: '0' };
delete childEnv.FIREBASE_SERVICE_ACCOUNT;
delete childEnv.GOOGLE_APPLICATION_CREDENTIALS;
delete childEnv.SEO_SNAPSHOT_PATH;
delete childEnv.SEO_SNAPSHOT_SOURCE;
delete childEnv.VERCEL_ENV;

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const result = spawnSync(npmCommand, ['run', 'build'], {
  cwd: process.cwd(),
  env: childEnv,
  stdio: 'inherit',
});

if (result.error) {
  console.error(`[build:offline] Unable to start npm: ${result.error.message}`);
  process.exit(1);
}

process.exit(result.status ?? 1);
