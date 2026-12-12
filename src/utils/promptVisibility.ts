export const PUBLIC_PROMPT_STATUSES = ['published', 'active'] as const;

export function isPublicPrompt(prompt: {
  status?: unknown;
  visibility?: unknown;
  isDeleted?: unknown;
}): boolean {
  return PUBLIC_PROMPT_STATUSES.some(status => status === prompt.status)
    && prompt.visibility === 'public'
    && prompt.isDeleted === false;
}
