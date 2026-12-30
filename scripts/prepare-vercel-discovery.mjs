import { copyFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const dist = resolve('dist');

// Keep an asset-resolved shell for the Node function. Live public routes must
// reach the function before a build-time copy can serve stale public metadata.
copyFileSync(resolve(dist, 'dashboard.html'), resolve(dist, 'workspace.html'));
for (const file of ['index.html', 'prompts', 'prompts.html', 'p', 'sitemap.xml', 'llms.txt', 'llms-full.txt']) {
  rmSync(resolve(dist, file), { recursive: true, force: true });
}
