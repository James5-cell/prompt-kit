import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const projectRoot = path.resolve(import.meta.dirname, '..');
const tempDirectory = await mkdtemp(path.join(tmpdir(), 'prompt-kit-backup-'));

async function transpile(sourcePath, outputName, replacements = []) {
  const source = await readFile(path.join(projectRoot, sourcePath), 'utf8');
  let output = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: sourcePath,
  }).outputText;

  replacements.forEach(([from, to]) => {
    output = output.replaceAll(from, to);
  });
  await writeFile(path.join(tempDirectory, outputName), output);
}

try {
  await transpile('src/utils/id.ts', 'id.mjs');
  await transpile('src/utils/import.ts', 'import.mjs', [
    ["from './id'", "from './id.mjs'"],
    ["from 'zod'", `from "${import.meta.resolve('zod')}"`],
  ]);
  await transpile('src/utils/export.ts', 'export.mjs', [
    ["from './import'", "from './import.mjs'"],
  ]);
  await transpile('src/utils/trialBudget.ts', 'trialBudget.mjs');
  await transpile('src/utils/promptValidation.ts', 'promptValidation.mjs', [
    ["from './trialBudget'", "from './trialBudget.mjs'"],
  ]);

  const importModule = await import(pathToFileURL(path.join(tempDirectory, 'import.mjs')));
  const exportModule = await import(pathToFileURL(path.join(tempDirectory, 'export.mjs')));
  const validationModule = await import(pathToFileURL(path.join(tempDirectory, 'promptValidation.mjs')));

  const {
    PROMPT_BACKUP_FORMAT,
    PROMPT_BACKUP_VERSION,
    PromptImportValidationError,
    importFromJSON,
    parseCSVBackup,
    parseJSONBackup,
  } = importModule;
  const { CSV_HEADERS, exportToCSV, exportToJSON } = exportModule;
  const { validatePromptForSave } = validationModule;

  const sourcePrompt = {
    id: 'source-id',
    title: 'Comma, "quoted"\nnext line',
    content: 'Line one, with comma\nLine two with "quotes"',
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
    favorite: true,
    usageCount: 9,
    lastUsedAt: 1700000002000,
    slug: 'source-slug',
    summary: 'Summary',
    category: 'Category',
    language: 'zh-TW',
    status: 'published',
    visibility: 'public',
    tagIds: ['tag-1', 'tag-2'],
    tagNames: ['Tag, one', 'Tag "two"', 'Tag\nthree'],
    searchTokens: ['comma', 'quoted'],
    runCount: 4,
    createdBy: 'user-1',
    updatedBy: 'user-2',
    isDeleted: false,
    sampleOutput: 'Sample output',
    sampleInput: 'Sample input',
    usageMode: 'text',
    inputHint: 'Input hint',
    outputHint: 'Output hint',
    usageNotes: 'Usage notes',
    trialInputMaxChars: 1200,
  };

  const exportedJSON = exportToJSON([sourcePrompt]);
  const envelope = JSON.parse(exportedJSON);
  assert.equal(envelope.format, PROMPT_BACKUP_FORMAT);
  assert.equal(envelope.version, PROMPT_BACKUP_VERSION);
  assert.equal(envelope.count, 1);
  assert.equal(envelope.prompts.length, 1);

  const parsedVersioned = parseJSONBackup(exportedJSON);
  assert.equal(parsedVersioned.totalRows, 1);
  assert.equal(parsedVersioned.errors.length, 0);
  assert.notEqual(parsedVersioned.records[0].prompt.id, sourcePrompt.id);
  assert.notEqual(parsedVersioned.records[0].prompt.createdAt, sourcePrompt.createdAt);
  for (const field of [
    'favorite',
    'usageCount',
    'lastUsedAt',
    'slug',
    'summary',
    'category',
    'language',
    'status',
    'visibility',
    'tagIds',
    'tagNames',
    'searchTokens',
    'runCount',
    'createdBy',
    'updatedBy',
    'isDeleted',
    'sampleOutput',
    'sampleInput',
    'usageMode',
    'inputHint',
    'outputHint',
    'usageNotes',
    'trialInputMaxChars',
  ]) {
    assert.deepEqual(parsedVersioned.records[0].prompt[field], sourcePrompt[field]);
  }

  const legacyArray = importFromJSON(JSON.stringify([{ title: 'Legacy array', content: 'Body' }]));
  assert.equal(legacyArray.length, 1);
  assert.equal(legacyArray[0].title, 'Legacy array');

  const legacySingle = importFromJSON(JSON.stringify({ title: 'Legacy single', content: 'Body' }));
  assert.equal(legacySingle.length, 1);
  assert.equal(legacySingle[0].title, 'Legacy single');

  const invalidJSON = parseJSONBackup(JSON.stringify([{
    title: 'Invalid row',
    content: 'Body',
    favorite: 'yes',
    status: 'bogus',
    usageMode: 'invalid',
  }]));
  assert.equal(invalidJSON.records.length, 0);
  assert.equal(invalidJSON.errors.length, 1);
  assert.equal(invalidJSON.errors[0].row, 1);
  assert.match(invalidJSON.errors[0].message, /favorite/);
  assert.match(invalidJSON.errors[0].message, /status/);
  assert.match(invalidJSON.errors[0].message, /usageMode/);
  assert.doesNotMatch(invalidJSON.errors[0].message, /Invalid row|Body/);

  const exportedCSV = exportToCSV([sourcePrompt]);
  assert.deepEqual(
    CSV_HEADERS.slice(0, 7),
    ['ID', '标题', '内容', 'Tags', 'Category', '创建时间', '更新时间'],
  );
  assert.match(exportedCSV, /""quoted""/);
  assert.match(exportedCSV, /\r\n/);

  const parsedCSV = parseCSVBackup(exportedCSV);
  assert.equal(parsedCSV.errors.length, 0);
  assert.equal(parsedCSV.records.length, 1);
  assert.equal(parsedCSV.records[0].prompt.title, sourcePrompt.title);
  assert.equal(parsedCSV.records[0].prompt.content, sourcePrompt.content);
  for (const field of [
    'favorite',
    'usageCount',
    'lastUsedAt',
    'slug',
    'summary',
    'category',
    'language',
    'status',
    'visibility',
    'tagIds',
    'tagNames',
    'searchTokens',
    'runCount',
    'createdBy',
    'updatedBy',
    'isDeleted',
    'sampleOutput',
    'sampleInput',
    'usageMode',
    'inputHint',
    'outputHint',
    'usageNotes',
    'trialInputMaxChars',
  ]) {
    assert.deepEqual(parsedCSV.records[0].prompt[field], sourcePrompt[field]);
  }

  const emptyOptionalCSV = exportToCSV([{
    id: 'empty-optional',
    title: 'Empty optional',
    content: 'Body',
    createdAt: 1700000000000,
    updatedAt: 1700000001000,
    summary: '',
    category: '',
    language: '',
  }]);
  const parsedEmptyOptional = parseCSVBackup(emptyOptionalCSV);
  assert.equal(parsedEmptyOptional.records[0].prompt.summary, '');
  assert.equal(parsedEmptyOptional.records[0].prompt.category, '');
  assert.equal(parsedEmptyOptional.records[0].prompt.language, '');

  const historicalCSV = [
    'ID,标题,内容,Tags,Category,创建时间,更新时间',
    'old-id,"Historical title","Historical body","one; two",Legacy,1700000000000,1700000001000',
  ].join('\n');
  const parsedHistorical = parseCSVBackup(historicalCSV);
  assert.equal(parsedHistorical.errors.length, 0);
  assert.equal(parsedHistorical.records[0].prompt.title, 'Historical title');
  assert.deepEqual(parsedHistorical.records[0].prompt.tagNames, ['one', 'two']);

  const bomCSV = parseCSVBackup(
    '\uFEFF"title","content"\r\n"BOM title","BOM body"',
  );
  assert.equal(bomCSV.errors.length, 0);
  assert.equal(bomCSV.records[0].prompt.title, 'BOM title');

  const partialCSV = [
    'title,content,status',
    'Valid,Body,draft',
    'Invalid,Body,unknown-status',
  ].join('\n');
  const partialResult = parseCSVBackup(partialCSV);
  assert.equal(partialResult.totalRows, 2);
  assert.equal(partialResult.records.length, 1);
  assert.equal(partialResult.errors.length, 1);
  assert.equal(partialResult.errors[0].row, 3);

  const publishedResult = parseCSVBackup(
    'title,content,status\nLegacy published,Body,published',
  );
  const legacyPublished = publishedResult.records[0].prompt;
  assert.match(validatePromptForSave(legacyPublished), /发布前请补齐/);
  assert.equal(legacyPublished.status, 'published');

  assert.throws(
    () => parseCSVBackup('title,content\n"unclosed,Body'),
    PromptImportValidationError,
  );

  console.log('Prompt backup regression checks passed.');
} finally {
  await rm(tempDirectory, { recursive: true, force: true });
}
