import type { Prompt } from '../types';
import { getUsageMode } from './promptUsage';

export interface PromptUsagePlan {
  mode: NonNullable<Prompt['usageMode']>;
  hasVariables: boolean;
  variables: string[];
  needsText: boolean;
  needsExternalSetup: boolean;
  needsPreparation: boolean;
  title: string;
  summary: string;
}

export interface PromptVariable {
  token: string;
  name: string;
}

const EXPLICIT_PLACEHOLDER_PATTERN = /\{\{([^{}\n]+)\}\}/g;
const FALLBACK_PLACEHOLDER_PATTERN =
  /\{([^{}\n]+)\}|\[([^[\]\n]{2,80})\]|<([A-Za-z][\w -]{1,40})>/g;

const MARKDOWN_HEADING_PARTS_PATTERN = /^\s{0,3}(#{1,6})\s+(.+)$/;
const OUTPUT_SECTION_HEADING_PATTERN =
  /(?:output|response format|example output|expected response|輸出|输出|回應格式|回应格式|輸出範例|输出范例|默認輸出|默认输出|範本|模板)/i;
const OUTPUT_TEMPLATE_PATTERN =
  /(?:^|[\s*])(?:format|output format|response format|expected output|格式|輸出格式|输出格式|輸出模板|输出模板)\s*[:：]/i;
const EXAMPLE_LINE_PATTERN =
  /^\s*(?:[-*+]\s*)?(?:\*\*)?(?:example|sample|example output|sample output|範例|示例|輸出範例|输出范例)(?:\*\*)?\s*[:：]/i;
const TEMPLATE_REFERENCE_NAME_PATTERN =
  /(?:協議|协议|輸出格式|输出格式|輸出模板|输出模板|模板|範本|protocol|output format|response format|template|schema)/i;
const HTML_TAG_NAMES = new Set([
  'a', 'article', 'aside', 'b', 'blockquote', 'br', 'button', 'code', 'div', 'em',
  'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i',
  'img', 'input', 'label', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section',
  'small', 'span', 'strong', 'table', 'tbody', 'td', 'textarea', 'th', 'thead',
  'tr', 'ul',
]);

const NOISE_LINE_PATTERN =
  /^(?:before you start|before starting|instructions?|how to use|usage|使用前|开始前|使用说明|准备|角色|role|objective|task|context)\b.*$/i;

function addMatch(
  variables: Map<string, PromptVariable>,
  token: string,
  rawName: string,
): void {
  const name = rawName.trim();
  if (
    !name
    || variables.has(token)
    || name.includes('平台轻量试用边界')
    || !/^[\p{L}\p{N}_ .'-]+$/u.test(name)
    || TEMPLATE_REFERENCE_NAME_PATTERN.test(name)
  ) {
    return;
  }
  variables.set(token, { token, name });
}

function collectExplicitTokens(content: string): PromptVariable[] {
  const variables = new Map<string, PromptVariable>();
  EXPLICIT_PLACEHOLDER_PATTERN.lastIndex = 0;
  for (const match of content.matchAll(EXPLICIT_PLACEHOLDER_PATTERN)) {
    addMatch(variables, match[0], match[1] ?? '');
  }
  return Array.from(variables.values());
}

function collectFallbackTokens(content: string): PromptVariable[] {
  const variables = new Map<string, PromptVariable>();
  let inFence = false;
  let outputSectionLevel = 0;

  for (const line of content.split('\n')) {
    if (/^\s*(?:```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    const heading = line.match(MARKDOWN_HEADING_PARTS_PATTERN);
    if (heading) {
      const level = heading[1].length;
      if (outputSectionLevel > 0 && level <= outputSectionLevel) {
        outputSectionLevel = 0;
      }
      if (OUTPUT_SECTION_HEADING_PATTERN.test(heading[2])) {
        outputSectionLevel = level;
      }
      continue;
    }
    if (
      inFence
      || outputSectionLevel > 0
      || OUTPUT_TEMPLATE_PATTERN.test(line)
      || EXAMPLE_LINE_PATTERN.test(line)
    ) {
      continue;
    }

    const matchableLine = line.replace(/`[^`\n]*`/g, value => ' '.repeat(value.length));
    FALLBACK_PLACEHOLDER_PATTERN.lastIndex = 0;
    for (const match of matchableLine.matchAll(FALLBACK_PLACEHOLDER_PATTERN)) {
      const rawName = match[1] || match[2] || match[3] || '';
      if (match[3] && HTML_TAG_NAMES.has(rawName.trim().toLowerCase())) continue;

      // Markdown links and images are prose references, not fillable inputs.
      if (match[2]) {
        const matchStart = match.index ?? 0;
        const previousCharacter = matchableLine[matchStart - 1];
        const nextCharacter = matchableLine[matchStart + match[0].length];
        if (previousCharacter === '!' || nextCharacter === '(') continue;
      }

      addMatch(variables, match[0], rawName);
    }
  }

  // More than a dozen fallback tokens usually means the prompt is describing
  // an output schema. Keep the form empty instead of presenting a wall of
  // false-positive inputs.
  return variables.size > 12 ? [] : Array.from(variables.values());
}

/** Extract visible template variables without treating ordinary bracketed prose as a placeholder. */
export function extractPromptVariables(content: string): string[] {
  return extractPromptVariableTokens(content).map(variable => variable.name);
}

/** Preserve the exact token so filled values can replace the original template safely. */
export function extractPromptVariableTokens(content: string): PromptVariable[] {
  const explicitTokens = collectExplicitTokens(content);
  return explicitTokens.length > 0 ? explicitTokens : collectFallbackTokens(content);
}

export function fillPromptVariables(content: string, values: Record<string, string>): string {
  return extractPromptVariableTokens(content).reduce((filled, variable) => {
    const value = values[variable.token]?.trim();
    return value ? filled.split(variable.token).join(value) : filled;
  }, content);
}

export function getPromptUsagePlan(prompt: Prompt): PromptUsagePlan {
  const mode = getUsageMode(prompt);
  const variables = extractPromptVariables(prompt.content);
  const needsText = mode === 'text';
  const needsExternalSetup = mode === 'external';
  const hasVariables = variables.length > 0;
  const needsPreparation = needsText || hasVariables || needsExternalSetup;

  let title = '複製即可使用';
  let summary = '複製完整指令，貼到常用 AI 工具即可。';
  if (needsExternalSetup) {
    title = '複製後接入外部環境';
    summary = '複製完整指令，在支援所需資料或工具的 Agent 中貼上使用。';
  } else if (hasVariables && needsText) {
    title = '填寫變數並補充文字';
    summary = '填入占位內容，再補充要處理的文字。';
  } else if (hasVariables) {
    title = '填寫變數後使用';
    summary = '先填寫方括號或花括號中的占位內容，再複製或開啟試用。';
  } else if (needsText) {
    title = '補充文字後使用';
    summary = '複製完整指令後，補充需要處理的正文。';
  }

  return {
    mode,
    hasVariables,
    variables,
    needsText,
    needsExternalSetup,
    needsPreparation,
    title,
    summary,
  };
}

/** Clean and bound fallback summaries so raw template text never expands a card. */
export function getPromptSummary(prompt: Prompt, fallback = '開啟詳情查看這條指令的用途。'): string {
  const clean = (value: string) =>
    value
      .replace(/```[\s\S]*?```/g, ' ')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\{\{[^{}]*\}\}|\{[^{}\n]*\}|\[[^[\]\n]{2,80}\]/g, ' ')
      .replace(/^[\s#>*•-]+/gm, '')
      .replace(/\s+/g, ' ')
      .trim();

  const rawCandidates = [prompt.summary, prompt.outputHint]
    .filter((value): value is string => Boolean(value?.trim()))
    .flatMap(value => value.split(/\n+/));
  const sourceCandidates = rawCandidates.filter(value => !NOISE_LINE_PATTERN.test(value.trim()));
  const candidates = (sourceCandidates.length > 0 ? sourceCandidates : rawCandidates)
    .map(clean)
    .filter(value => value.length > 0 && !NOISE_LINE_PATTERN.test(value));

  const source = candidates[0] || clean(
    prompt.content
      .split('\n')
      .find(line => clean(line).length > 0 && !NOISE_LINE_PATTERN.test(clean(line))) || ''
  );
  if (!source) return fallback;
  return source.length > 180 ? `${source.slice(0, 177).trimEnd()}...` : source;
}
