import type { DiscoveryPrompt } from './discovery-types.js';

export function buildLlmFeed(prompts: DiscoveryPrompt[], options?: { siteUrl?: string; full?: boolean }): string;
