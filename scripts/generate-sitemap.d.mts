import type { DiscoveryPrompt } from './discovery-types.js';

export function buildSitemapXml(snapshot: { prompts: DiscoveryPrompt[] }, options?: { siteUrl?: string }): string;
