// Prompt backup export utilities.

import { type ExportFormat, type Prompt } from '../types';
import {
  PROMPT_BACKUP_FORMAT,
  PROMPT_BACKUP_VERSION,
} from './import';

export const CSV_HEADERS = [
  'ID',
  '标题',
  '内容',
  'Tags',
  'Category',
  '创建时间',
  '更新时间',
  'Favorite',
  'Usage Count',
  'Last Used At',
  'Slug',
  'Summary',
  'Language',
  'Status',
  'Visibility',
  'Tag IDs',
  'Search Tokens',
  'Run Count',
  'Created By',
  'Updated By',
  'Is Deleted',
  'Sample Output',
  'Sample Input',
  'Usage Mode',
  'Input Hint',
  'Output Hint',
  'Usage Notes',
  'Trial Input Max Chars',
] as const;

interface PromptBackupV1 {
  format: typeof PROMPT_BACKUP_FORMAT;
  version: typeof PROMPT_BACKUP_VERSION;
  exportedAt: string;
  count: number;
  prompts: Prompt[];
}

function serializeCell(value: unknown): string {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return JSON.stringify(value);
  return String(value);
}

function escapeCsvCell(value: unknown): string {
  return `"${serializeCell(value).replace(/"/g, '""')}"`;
}

/**
 * Export a versioned JSON backup. All defined Prompt schema fields are retained.
 */
export function exportToJSON(prompts: Prompt[]): string {
  const backup: PromptBackupV1 = {
    format: PROMPT_BACKUP_FORMAT,
    version: PROMPT_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    count: prompts.length,
    prompts,
  };
  return JSON.stringify(backup, null, 2);
}

/**
 * Export a full-schema CSV. The first seven headers remain compatible with
 * historical Prompt Kit exports.
 */
export function exportToCSV(prompts: Prompt[]): string {
  const rows = prompts.map((prompt) => [
    prompt.id,
    prompt.title,
    prompt.content,
    prompt.tagNames,
    prompt.category,
    prompt.createdAt,
    prompt.updatedAt,
    prompt.favorite,
    prompt.usageCount,
    prompt.lastUsedAt,
    prompt.slug,
    prompt.summary,
    prompt.language,
    prompt.status,
    prompt.visibility,
    prompt.tagIds,
    prompt.searchTokens,
    prompt.runCount,
    prompt.createdBy,
    prompt.updatedBy,
    prompt.isDeleted,
    prompt.sampleOutput,
    prompt.sampleInput,
    prompt.usageMode,
    prompt.inputHint,
    prompt.outputHint,
    prompt.usageNotes,
    prompt.trialInputMaxChars,
  ]);

  return [CSV_HEADERS, ...rows]
    .map((row) => row.map(escapeCsvCell).join(','))
    .join('\r\n');
}

/**
 * Export a readable Markdown document.
 */
export function exportToMarkdown(prompts: Prompt[]): string {
  let markdown = '# Prompt 知识库导出\n\n';
  markdown += `导出时间: ${new Date().toLocaleString()}\n`;
  markdown += `总计: ${prompts.length} 个 Prompt\n\n`;
  markdown += '---\n\n';

  prompts.forEach((prompt, index) => {
    markdown += `## ${index + 1}. ${prompt.title}\n\n`;

    markdown += `**内容**:\n\`\`\`\n${prompt.content}\n\`\`\`\n\n`;

    markdown += '**元数据**:\n';
    markdown += `- ID: ${prompt.id}\n`;
    if (prompt.category) markdown += `- Category: ${prompt.category}\n`;
    if (prompt.tagNames && prompt.tagNames.length > 0) {
      markdown += `- Tags: ${prompt.tagNames.join(', ')}\n`;
    }
    if (prompt.language) markdown += `- Language: ${prompt.language}\n`;
    markdown += `- 创建时间: ${new Date(prompt.createdAt).toLocaleString()}\n`;
    markdown += `- 更新时间: ${new Date(prompt.updatedAt).toLocaleString()}\n\n`;

    markdown += '---\n\n';
  });

  return markdown;
}

export function exportPrompts(prompts: Prompt[], format: ExportFormat): string {
  switch (format) {
    case 'json':
      return exportToJSON(prompts);
    case 'csv':
      return exportToCSV(prompts);
    case 'markdown':
      return exportToMarkdown(prompts);
    default:
      throw new Error(`Unsupported format: ${format}`);
  }
}

export function downloadFile(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportAndDownload(prompts: Prompt[], format: ExportFormat): void {
  const content = exportPrompts(prompts, format);
  const extensions = {
    json: '.json',
    csv: '.csv',
    markdown: '.md',
  };
  const mimeTypes = {
    json: 'application/json',
    csv: 'text/csv',
    markdown: 'text/markdown',
  };
  const filename = `prompt-kit-export-${Date.now()}${extensions[format]}`;
  downloadFile(content, filename, mimeTypes[format]);
}
