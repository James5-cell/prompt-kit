export interface DiscoveryPrompt {
  id: string;
  title: string;
  summary: string;
  category: string;
  language: string;
  tagNames: string[];
  updatedAt: number;
  createdAt?: number;
  favorite?: boolean;
  content?: string;
  usageNotes?: string;
  inputHint?: string;
  outputHint?: string;
}
