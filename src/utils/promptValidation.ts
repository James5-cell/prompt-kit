import type { Prompt } from '../types';
import { buildTrialSystem, getTrialInputLimit, trialBudgetError } from './trialBudget';

export function validatePromptForSave(prompt: Partial<Prompt>, { requirePublicationDetails = true } = {}): string | null {
  if (!prompt.title?.trim()) return '请输入指令名称。';
  if (!prompt.content?.trim()) return '请输入完整指令内容。';

  const published = prompt.status === 'published' || prompt.status === 'active';
  if (published && requirePublicationDetails && (!prompt.inputHint?.trim() || !prompt.outputHint?.trim() || !prompt.usageNotes?.trim())) {
    return '发布前请补齐输入要求、输出说明和使用条件。';
  }

  if (prompt.usageMode !== 'text' && prompt.usageMode !== 'direct') return null;
  const limit = getTrialInputLimit(prompt.content);
  if (limit === 0) return '指令本身超出轻量试用预算，请精简指令或改为需要外部环境。';

  const sample = prompt.sampleInput?.trim();
  if (!sample) return published && requirePublicationDetails ? '可试用指令发布前需要一个示例输入。' : null;

  const error = trialBudgetError(buildTrialSystem(prompt.content, sample), [{ role: 'user', content: sample }], limit);
  return error ? `示例输入无法试用：${error}` : null;
}
