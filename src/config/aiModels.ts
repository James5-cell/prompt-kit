export interface AIModelConfig {
  id: string;        // 真实模型 id
  name: string;      // UI 展示名称
  provider: string;  // provider id
}

export const SUPPORTED_MODELS: AIModelConfig[] = [
  // Gemini Models
  { id: 'gemini-3-pro-preview', name: 'Gemini 3 Pro Preview', provider: 'gemini' },
  { id: 'gemini-3-flash-preview', name: 'Gemini 3 Flash Preview', provider: 'gemini' },
  { id: 'gemini-pro-latest', name: 'Gemini Pro Latest', provider: 'gemini' },
  { id: 'gemini-flash-latest', name: 'Gemini Flash Latest', provider: 'gemini' },
  { id: 'gemini-1.5-pro-latest', name: 'Gemini 1.5 Pro Latest', provider: 'gemini' },
  { id: 'gemini-1.5-flash-latest', name: 'Gemini 1.5 Flash Latest', provider: 'gemini' },
  { id: 'gemini-1.5-pro-002', name: 'Gemini 1.5 Pro 002', provider: 'gemini' },
  { id: 'gemini-1.5-flash-002', name: 'Gemini 1.5 Flash 002', provider: 'gemini' },
  { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', provider: 'gemini' },
  { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', provider: 'gemini' },
  { id: 'gemini-pro', name: 'Gemini Pro (Legacy)', provider: 'gemini' },
  
  // OpenAI Models
  { id: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', provider: 'openai' },
  { id: 'gpt-6.3-astra', name: 'GPT-6.3 Astra', provider: 'openai' },
  { id: 'gpt-6-luna', name: 'GPT-6 Luna', provider: 'openai' },
  { id: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', provider: 'openai' },
  
  // NVIDIA Models
  { id: 'minimaxai/minimax-m3.1-flash', name: 'MiniMax M3.1 Flash', provider: 'nvidia' },
  { id: 'nvidia/nemotron-3.5-lightning-30b-a3b', name: 'Nemotron 3.5 Lightning 30B', provider: 'nvidia' },
  { id: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', name: 'Nemotron 3 Nano Omni 30B', provider: 'nvidia' },
  { id: 'nvidia/nemotron-3-ultra-550b-a55b', name: 'Nemotron 3 Ultra 550B', provider: 'nvidia' },
  
  // Anthropic Models
  { id: 'claude-3-5-sonnet-latest', name: 'Claude 3.5 Sonnet', provider: 'anthropic' },
  { id: 'claude-3-5-haiku-latest', name: 'Claude 3.5 Haiku', provider: 'anthropic' },
  { id: 'claude-3-opus-latest', name: 'Claude 3 Opus', provider: 'anthropic' },
  
  // Groq Models
  { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', provider: 'groq' },
  { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', provider: 'groq' },
  { id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B', provider: 'groq' },
  
  // DeepSeek Models
  { id: 'deepseek-chat', name: 'DeepSeek V3', provider: 'deepseek' },
  { id: 'deepseek-reasoner', name: 'DeepSeek R1', provider: 'deepseek' },
];

export const FALLBACK_CONFIG = {
  defaultProvider: 'nvidia',
  defaultModel: 'minimaxai/minimax-m3.1-flash',
};
