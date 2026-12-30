import type { DiscoveryPrompt } from './discovery-types.js';

export const DEFAULT_SITE_URL: string;
export function renderHome(snapshot: { prompts: DiscoveryPrompt[] }, siteUrl: string, template: string): string;
export function renderPromptsIndex(snapshot: { prompts: DiscoveryPrompt[] }, siteUrl: string, template: string, filters?: { query?: string; category?: string }): string;
export function renderPromptDetail(prompt: DiscoveryPrompt, siteUrl: string, template: string, options?: { includeBody?: boolean }): string;
export function renderNotFound(template: string): string;
