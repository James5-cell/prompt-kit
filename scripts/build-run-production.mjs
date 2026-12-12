/**
 * Explicit strict production build. Vercel also enables strict mode through
 * VERCEL_ENV=production, so this wrapper is primarily for local preflight.
 */

import { spawnSync } from 'node:child_process';

const childEnv = { ...process.env, BUILD_SEO_STRICT: '1' };
delete childEnv.VERCEL_ENV;

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const result = spawnSync(npmCommand, ['run', 'build'], {
  cwd: process.cwd(),
  env: childEnv,
  stdio: 'inherit',
});

if (result.error) {
  console.error(
    `[build:production] Unable to start npm: ${result.error.message}`
  );
  process.exit(1);
}

process.exit(result.status ?? 1);
