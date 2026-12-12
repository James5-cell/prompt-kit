// Prompt backup import utilities.

import { z } from 'zod';
import type { Prompt } from '../types';
import { generateId } from './id';

export const PROMPT_BACKUP_FORMAT = 'prompt-kit-backup';
export const PROMPT_BACKUP_VERSION = 1;

export interface PromptImportError {
  row: number;
  message: string;
}

export interface ImportedPromptRecord {
  row: number;
  prompt: Prompt;
}

export interface PromptImportResult {
  records: ImportedPromptRecord[];
  errors: PromptImportError[];
  totalRows: number;
}

export class PromptImportValidationError extends Error {
  readonly errors: PromptImportError[];
  readonly totalRows: number;

  constructor(message: string, errors: PromptImportError[], totalRows: number) {
    super(message);
    this.name = 'PromptImportValidationError';
    this.errors = errors;
    this.totalRows = totalRows;
  }
}

const optionalString = z.string().optional();
const optionalNumber = z.number().optional();
const optionalCount = z.int().nonnegative().optional();
const optionalStrings = z.array(z.string()).optional();
const backupRecord = z.object({
  id: optionalString,
  title: optionalString,
  content: optionalString,
  createdAt: optionalNumber,
  updatedAt: optionalNumber,
  favorite: z.boolean().optional(),
  usageCount: optionalCount,
  lastUsedAt: optionalNumber,
  slug: optionalString,
  summary: optionalString,
  category: optionalString,
  language: optionalString,
  status: z.enum(['draft', 'published', 'private', 'active', 'archived']).optional(),
  visibility: z.enum(['private', 'public', 'team']).optional(),
  tagIds: optionalStrings,
  tagNames: optionalStrings,
  searchTokens: optionalStrings,
  runCount: optionalCount,
  createdBy: optionalString,
  updatedBy: optionalString,
  isDeleted: z.boolean().optional(),
  sampleOutput: optionalString,
  sampleInput: optionalString,
  usageMode: z.enum(['direct', 'text', 'external']).optional(),
  inputHint: optionalString,
  outputHint: optionalString,
  usageNotes: optionalString,
  trialInputMaxChars: optionalCount,
  template: z.object({ content: optionalString, goal: optionalString }).optional(),
});

const STRING_FIELDS = new Set<keyof Prompt>([
  'id',
  'title',
  'content',
  'slug',
  'summary',
  'category',
  'language',
  'createdBy',
  'updatedBy',
  'sampleOutput',
  'sampleInput',
  'inputHint',
  'outputHint',
  'usageNotes',
]);

const NUMBER_FIELDS = new Set<keyof Prompt>([
  'usageCount',
  'lastUsedAt',
  'runCount',
  'trialInputMaxChars',
]);

const ARRAY_FIELDS = new Set<keyof Prompt>([
  'tagIds',
  'tagNames',
  'searchTokens',
]);

const CSV_HEADER_ALIASES: Record<string, keyof Prompt> = {
  id: 'id',
  title: 'title',
  '标题': 'title',
  content: 'content',
  '内容': 'content',
  tags: 'tagNames',
  'tag names': 'tagNames',
  tagnames: 'tagNames',
  category: 'category',
  'created at': 'createdAt',
  createdat: 'createdAt',
  '创建时间': 'createdAt',
  'updated at': 'updatedAt',
  updatedat: 'updatedAt',
  '更新时间': 'updatedAt',
  favorite: 'favorite',
  'usage count': 'usageCount',
  usagecount: 'usageCount',
  'last used at': 'lastUsedAt',
  lastusedat: 'lastUsedAt',
  slug: 'slug',
  summary: 'summary',
  language: 'language',
  status: 'status',
  visibility: 'visibility',
  'tag ids': 'tagIds',
  tagids: 'tagIds',
  'search tokens': 'searchTokens',
  searchtokens: 'searchTokens',
  'run count': 'runCount',
  runcount: 'runCount',
  'created by': 'createdBy',
  createdby: 'createdBy',
  'updated by': 'updatedBy',
  updatedby: 'updatedBy',
  'is deleted': 'isDeleted',
  isdeleted: 'isDeleted',
  'sample output': 'sampleOutput',
  sampleoutput: 'sampleOutput',
  'sample input': 'sampleInput',
  sampleinput: 'sampleInput',
  'usage mode': 'usageMode',
  usagemode: 'usageMode',
  'input hint': 'inputHint',
  inputhint: 'inputHint',
  'output hint': 'outputHint',
  outputhint: 'outputHint',
  'usage notes': 'usageNotes',
  usagenotes: 'usageNotes',
  'trial input max chars': 'trialInputMaxChars',
  trialinputmaxchars: 'trialInputMaxChars',
};

interface ParsedCsvRows {
  rows: string[][];
  rowNumbers: number[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function normalizePrompt(data: unknown): { prompt: Prompt | null; errors: string[] } {
  const parsed = backupRecord.safeParse(data);
  if (!parsed.success) {
    const errors = parsed.error.issues.map(issue => {
      const field = issue.path.join('.');
      return field ? `${field} has an invalid value.` : 'Record must be a JSON object.';
    });
    return { prompt: null, errors };
  }

  const { template, ...fields } = parsed.data;
  const now = Date.now();
  const prompt: Prompt = {
    ...fields,
    id: generateId(),
    title: fields.title ?? '',
    content: fields.content || template?.content || template?.goal || '',
    createdAt: now,
    updatedAt: now,
  };
  return { prompt, errors: [] };
}

function validationError(
  message: string,
  errors: PromptImportError[],
  totalRows: number,
): PromptImportValidationError {
  return new PromptImportValidationError(message, errors, totalRows);
}

function promptsOrThrow(
  result: PromptImportResult,
  format: 'JSON' | 'CSV',
): Prompt[] {
  if (result.errors.length > 0) {
    throw validationError(
      `${format} import contains ${result.errors.length} invalid row${result.errors.length === 1 ? '' : 's'}.`,
      result.errors,
      result.totalRows,
    );
  }
  return result.records.map(({ prompt }) => prompt);
}

/**
 * Parse a v1 JSON backup, a legacy prompt array, or a legacy single record.
 * Invalid rows are returned separately so callers can commit valid copies.
 */
export function parseJSONBackup(json: string): PromptImportResult {
  let data: unknown;
  try {
    data = JSON.parse(json.replace(/^\uFEFF/, ''));
  } catch {
    throw validationError(
      'Invalid JSON backup. The file is not valid JSON.',
      [{ row: 1, message: 'The file is not valid JSON.' }],
      0,
    );
  }

  let records: unknown[];
  if (Array.isArray(data)) {
    records = data;
  } else if (isRecord(data) && hasOwn(data, 'prompts')) {
    if (!Array.isArray(data.prompts)) {
      throw validationError(
        'Invalid JSON backup. prompts must be an array.',
        [{ row: 1, message: 'prompts must be an array.' }],
        0,
      );
    }
    if (data.format !== undefined && data.format !== PROMPT_BACKUP_FORMAT) {
      throw validationError(
        'Unsupported JSON backup format.',
        [{ row: 1, message: `format must be ${PROMPT_BACKUP_FORMAT}.` }],
        0,
      );
    }
    if (
      typeof data.version !== 'number'
      || !Number.isInteger(data.version)
      || data.version !== PROMPT_BACKUP_VERSION
    ) {
      throw validationError(
        'Unsupported JSON backup version.',
        [{
          row: 1,
          message: `version must be ${PROMPT_BACKUP_VERSION}.`,
        }],
        0,
      );
    }
    records = data.prompts;
  } else if (isRecord(data)) {
    records = [data];
  } else {
    throw validationError(
      'Invalid JSON backup. Expected an object or array.',
      [{ row: 1, message: 'Expected a prompt object or an array of prompts.' }],
      0,
    );
  }

  const result: PromptImportResult = {
    records: [],
    errors: [],
    totalRows: records.length,
  };

  records.forEach((record, index) => {
    const row = index + 1;
    const normalized = normalizePrompt(record);
    if (normalized.prompt) {
      result.records.push({ row, prompt: normalized.prompt });
    } else {
      result.errors.push({
        row,
        message: normalized.errors.join(' '),
      });
    }
  });

  return result;
}

function parseCsvRows(csv: string): ParsedCsvRows {
  const source = csv.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  const rowNumbers: number[] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let closedQuote = false;
  let rowHasContent = false;
  let line = 1;
  let rowStartLine = 1;

  const finishRow = () => {
    row.push(field);
    if (rowHasContent || row.some((cell) => cell.length > 0)) {
      rows.push(row);
      rowNumbers.push(rowStartLine);
    }
    row = [];
    field = '';
    rowHasContent = false;
    closedQuote = false;
  };

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];

    if (inQuotes) {
      if (character === '"') {
        if (source[index + 1] === '"') {
          field += '"';
          index += 1;
        } else {
          inQuotes = false;
          closedQuote = true;
        }
      } else if (character === '\r') {
        if (source[index + 1] === '\n') {
          field += '\r\n';
          index += 1;
        } else {
          field += '\r';
        }
        line += 1;
      } else {
        field += character;
        if (character === '\n') line += 1;
      }
      rowHasContent = true;
      continue;
    }

    if (closedQuote && ![',', '\n', '\r'].includes(character)) {
      throw validationError(`Invalid CSV backup near line ${line}.`,
        [{ row: line, message: 'Expected a separator after the closing quote.' }], 0);
    }

    if (character === '"') {
      if (field.length !== 0) {
        throw validationError(
          `Invalid CSV backup near line ${line}.`,
          [{ row: line, message: 'A quote must begin a field.' }],
          0,
        );
      }
      inQuotes = true;
      rowHasContent = true;
    } else if (character === ',') {
      row.push(field);
      field = '';
      closedQuote = false;
      rowHasContent = true;
    } else if (character === '\n' || character === '\r') {
      if (character === '\r' && source[index + 1] === '\n') {
        index += 1;
      }
      finishRow();
      line += 1;
      rowStartLine = line;
    } else {
      field += character;
      if (character.trim().length > 0) rowHasContent = true;
    }
  }

  if (inQuotes) {
    throw validationError(
      `Invalid CSV backup near line ${line}.`,
      [{ row: rowStartLine, message: 'The quoted field is not closed.' }],
      0,
    );
  }

  if (field.length > 0 || row.length > 0 || rowHasContent) {
    finishRow();
  }

  return { rows, rowNumbers };
}

function normalizeHeader(header: string): string {
  return header
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function parseNumberCell(
  value: string,
  label: string,
  errors: string[],
): number | undefined {
  const number = Number(value.trim());
  if (!Number.isFinite(number)) {
    errors.push(`${label} must be a finite number.`);
    return undefined;
  }
  return number;
}

function parseTimestampCell(
  value: string,
  label: string,
  errors: string[],
): number | undefined {
  const trimmed = value.trim();
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return parseNumberCell(trimmed, label, errors);
  }
  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) {
    errors.push(`${label} must be a timestamp or date.`);
    return undefined;
  }
  return timestamp;
}

function parseBooleanCell(
  value: string,
  label: string,
  errors: string[],
): boolean | undefined {
  const normalized = value.trim().toLowerCase();
  if (normalized === 'true') return true;
  if (normalized === 'false') return false;
  errors.push(`${label} must be true or false.`);
  return undefined;
}

function parseListCell(
  value: string,
  label: string,
  errors: string[],
): string[] | undefined {
  const trimmed = value.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (Array.isArray(parsed) && parsed.every((item) => typeof item === 'string')) {
        return parsed;
      }
    } catch {
      // Report the value-free validation message below.
    }
    errors.push(`${label} must be a JSON array of strings or a semicolon-separated list.`);
    return undefined;
  }

  return trimmed
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean);
}

function csvRecordToUnknown(
  record: Record<string, string>,
  errors: string[],
): Record<string, unknown> {
  const result: Record<string, unknown> = {};

  Object.entries(record).forEach(([key, rawValue]) => {
    const field = key as keyof Prompt;
    if (rawValue.trim() === '') {
      if (STRING_FIELDS.has(field)) result[field] = rawValue;
      return;
    }

    if (STRING_FIELDS.has(field)) {
      result[field] = rawValue;
    } else if (field === 'createdAt' || field === 'updatedAt') {
      result[field] = parseTimestampCell(rawValue, String(field), errors);
    } else if (NUMBER_FIELDS.has(field)) {
      result[field] = parseNumberCell(rawValue, String(field), errors);
    } else if (field === 'favorite' || field === 'isDeleted') {
      result[field] = parseBooleanCell(rawValue, String(field), errors);
    } else if (ARRAY_FIELDS.has(field)) {
      result[field] = parseListCell(rawValue, String(field), errors);
    } else {
      result[field] = rawValue;
    }
  });

  return result;
}

/**
 * Parse historical Prompt Kit CSV files and current full-schema CSV exports.
 * Quoted commas, doubled quotes, and quoted line breaks are supported.
 */
export function parseCSVBackup(csv: string): PromptImportResult {
  const parsed = parseCsvRows(csv);
  if (parsed.rows.length === 0) {
    return { records: [], errors: [], totalRows: 0 };
  }

  const headers = parsed.rows[0];
  const mappedHeaders = headers.map(header => {
    const key = normalizeHeader(header);
    return Object.hasOwn(CSV_HEADER_ALIASES, key) ? CSV_HEADER_ALIASES[key] : null;
  });

  if (mappedHeaders.every((header) => header === null)) {
    throw validationError(
      'Invalid CSV backup. No recognized Prompt columns were found.',
      [{ row: parsed.rowNumbers[0], message: 'No recognized Prompt columns were found.' }],
      0,
    );
  }

  const result: PromptImportResult = {
    records: [],
    errors: [],
    totalRows: 0,
  };

  for (let index = 1; index < parsed.rows.length; index += 1) {
    const cells = parsed.rows[index];
    const rowNumber = parsed.rowNumbers[index];
    if (cells.every((cell) => cell.trim() === '')) continue;

    result.totalRows += 1;
    const errors: string[] = [];
    const record: Record<string, string> = {};

    mappedHeaders.forEach((field, cellIndex) => {
      if (field) record[field] = cells[cellIndex] ?? '';
    });

    if (cells.slice(headers.length).some((cell) => cell.trim() !== '')) {
      errors.push('Row contains more values than the header row.');
    }

    const normalized = normalizePrompt(csvRecordToUnknown(record, errors));
    if (normalized.prompt && errors.length === 0) {
      result.records.push({ row: rowNumber, prompt: normalized.prompt });
    } else {
      result.errors.push({
        row: rowNumber,
        message: [...errors, ...normalized.errors].join(' '),
      });
    }
  }

  return result;
}

/**
 * Backward-compatible JSON helper. Invalid rows throw instead of being dropped.
 */
export function importFromJSON(json: string): Prompt[] {
  return promptsOrThrow(parseJSONBackup(json), 'JSON');
}

/**
 * Backward-compatible CSV helper. Invalid rows throw instead of being dropped.
 */
export function importFromCSV(csv: string): Prompt[] {
  return promptsOrThrow(parseCSVBackup(csv), 'CSV');
}

/**
 * Read a selected backup file.
 */
export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => resolve(String(event.target?.result ?? ''));
    reader.onerror = () => reject(new Error('Unable to read the selected backup file.'));
    reader.readAsText(file);
  });
}
