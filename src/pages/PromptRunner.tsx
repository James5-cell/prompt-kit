import { buildTrialSystem, fillTrialVariables, estimateContext, getTrialInputLimit, trialBudgetError, TRIAL_INPUT_TOKENS } from '../utils/trialBudget';
import { Link } from 'react-router-dom';
import { canTryPrompt, validateTrialInput } from '../utils/promptUsage';
import { getPromptUsagePlan } from '../utils/promptDisplay';
import PromptUsageNotice from '../components/PromptUsageNotice';
import { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { Icon as RiIcon } from '@iconify/react';
import { ICON_SIZE } from '../config/iconSizes';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { resolveReturnTo } from '../utils/returnTo';

import { type Prompt, type Run } from '../types';
import { promptService } from '../services/promptService';
import { aiModelRegistry } from '../services/aiModelRegistry';
import { SUPPORTED_MODELS, type AIModelConfig } from '../config/aiModels';
import { db } from '../storage/db';
import { aiConnectionService, type AIConnectionConfig } from '../services/aiConnectionService';
import { generateId } from '../utils/id';
import type { AIProvider } from '../services/aiProviders/types';
import { executeChatStream, type ChatMessageItem } from '../services/aiTestClient';
import { useNoIndex } from '../hooks/useNoIndex';
import { useAuth } from '../auth/AuthContext';
import SEOHead from '../components/SEOHead';
import './PromptRunner.css';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: number;
  latencyMs?: number;
  providerUsed?: string;
  modelUsed?: string;
  isStreaming?: boolean;
  finishReason?: string;
}

export const MAX_TURNS = 5;
const PROVIDER_LABELS: Record<AIProvider, string> = {
  gemini: 'Google Gemini',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
  nvidia: 'NVIDIA NIM',
  groq: 'Groq',
  deepseek: 'DeepSeek',
};
const PROVIDERS = Object.keys(PROVIDER_LABELS) as AIProvider[];
const scrollBehavior = (): ScrollBehavior => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
const DATE_FORMATTER = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric',
  month: 'short',
  day: 'numeric',
});

function formatModelName(model?: string): string {
  if (!model) return '';
  return SUPPORTED_MODELS.find(candidate => candidate.id === model)?.name
    ?? model.split('/').at(-1)
    ?? model;
}

function sanitizeAssistantText(text: string): string {
  return text.replace(/<\/?mm:think>/gi, '').trim();
}

function interruptReply(messages: ChatMessage[]): ChatMessage[] {
  const reply = messages.at(-1);
  if (!reply?.isStreaming) return messages;
  if (!reply.content.trim()) return messages.slice(0, -2);

  return messages.map((message, index) => index >= messages.length - 2
    ? { ...message, isStreaming: false, finishReason: 'interrupted' }
    : message);
}

export default function PromptRunner() {
  const { id } = useParams<{ id: string }>();
  const { isAuthReady, user, loginWithGoogle } = useAuth();
  const [loginError, setLoginError] = useState('');
  const [isSigningIn, setIsSigningIn] = useState(false);
  useNoIndex();

  async function signIn() {
    setIsSigningIn(true);
    setLoginError('');
    try {
      await loginWithGoogle();
    } catch {
      setLoginError('登入失敗，請重試。');
    } finally {
      setIsSigningIn(false);
    }
  }

  if (!isAuthReady) return <div className="p-8" role="status">正在確認登入狀態…</div>;
  if (!user) return <div className="p-8">
    <p>登入後即可使用線上試用。</p>
    {loginError && <p role="alert">{loginError}</p>}
    <button type="button" className="btn-primary" onClick={signIn} disabled={isSigningIn}>使用 Google 登入</button>
  </div>;

  return <Runner key={JSON.stringify([user.uid, id])} />;
}

function Runner() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo = resolveReturnTo(location.state);
  const { isAdmin, user } = useAuth();
  
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [loadError, setLoadError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [isFavorite, setIsFavorite] = useState<boolean>(false);
  const [copiedPrompt, setCopiedPrompt] = useState<boolean>(false);
  
  const [testInput, setTestInput] = useState<string>('');
  const [prefilledInput, setPrefilledInput] = useState('');
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [testError, setTestError] = useState<string>('');
  const [runStatus, setRunStatus] = useState('');
  
  // Multi-turn conversation state & turn counter
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [trialTurns, setTrialTurns] = useState(0);

  
  const [selectedProvider, setSelectedProvider] = useState<AIProvider>('gemini');
  const [modelChoice, setSelectedModelId] = useState('');
  const [allModels, setAllModels] = useState<AIModelConfig[]>([]);
  const [configuredProviders, setConfiguredProviders] = useState<AIProvider[]>([]);
  const [personalConnection, setPersonalConnection] = useState<AIConnectionConfig | null>(null);
  const [mode, setMode] = useState<'trial' | 'byok'>('trial');
  const [isInitializing, setIsInitializing] = useState(true);
  const availableModels = allModels.filter(model => model.provider === selectedProvider);
  const selectedModelId = personalConnection
    ? personalConnection.model
    : availableModels.some(model => model.id === modelChoice)
      ? modelChoice
      : availableModels[0]?.id ?? '';
  const personalConnectionLabel = personalConnection?.endpointLabel || PROVIDER_LABELS[selectedProvider];
  const hasPersonalConfig = Boolean(personalConnection) || configuredProviders.length > 0;
  const hasAnyApiKey = mode === 'byok';
  const turnCount = mode === 'trial' ? trialTurns : messages.filter(m => m.role === 'user').length;
  const isMaxTurnsReached = mode === 'trial' && trialTurns >= MAX_TURNS;
  const latestAssistantModel = [...messages]
    .reverse()
    .find(message => message.role === 'assistant' && message.modelUsed)
    ?.modelUsed;
  const activeModelId = latestAssistantModel || (hasAnyApiKey ? selectedModelId : '');
  const activeModelLabel = formatModelName(activeModelId);

  const [isFocusMode, setIsFocusMode] = useState<boolean>(false);
  const [showTemplateDuringChat, setShowTemplateDuringChat] = useState<boolean>(false);
  
  const chatFeedEndRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<AbortController | null>(null);
  const trialIdRef = useRef<string | undefined>(undefined);
  const failedInputRef = useRef('');
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const turnLimitRef = useRef<HTMLDivElement>(null);
  const focusComposer = useRef(false);
  const followReply = useRef(true);
  const routeState = location.state as { prefillText?: unknown; templateVariables?: unknown } | null;
  const templateVariables = routeState?.templateVariables;
  const filledTemplate = prompt ? fillTrialVariables(prompt.content, templateVariables) : null;
  const trialPrompt = prompt && filledTemplate !== null ? { ...prompt, content: filledTemplate } : prompt;

  useEffect(() => {
    setPrompt(null);
    setMessages([]);
    setTrialTurns(0);
    trialIdRef.current = undefined;
    setTestInput('');
    setTestError('');
    setRunStatus('');
    setLoadError('');
    if (!id) return;

    function clear(error: string) {
      requestRef.current?.abort();
      requestRef.current = null;
      setIsRunning(false);
      setPrompt(null);
      setLoadError(error);
    }

    const unsubscribe = promptService.subscribeToPublishedPrompt(id, loaded => {
      if (!loaded) { clear('這條指令目前未公開。'); return; }
      setPrompt(loaded);
      setIsFavorite(!!loaded.favorite);
      setLoadError('');
    }, () => clear('讀取失敗，請檢查網路後重試。'));

    return () => {
      unsubscribe?.();
      requestRef.current?.abort();
      requestRef.current = null;
    };
  }, [id, loadAttempt]);

  const loadedId = prompt?.id;
  useEffect(() => {
    if (!loadedId) return;
    const routePrefill = (location.state as { prefillText?: unknown } | null)?.prefillText;
    if (typeof routePrefill !== 'string' || !routePrefill) return;
    setTestInput(routePrefill);
    setPrefilledInput(routePrefill);
  }, [loadedId, location.state]);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        await db.init();
        const [connection, keys, preferred, model, models] = await Promise.all([
          aiConnectionService.load(),
          Promise.all(PROVIDERS.map(provider => db.getSetting(`${provider}ApiKey`))),
          db.getSetting('defaultAIProvider'),
          db.getSetting('defaultAIModel'),
          aiModelRegistry.getModels(),
        ]);
        if (!active) return;
        const configured = PROVIDERS.filter((_, index) => Boolean(keys[index]?.trim()));
        const chosen = configured.find(provider => provider === preferred) ?? configured[0];
        setConfiguredProviders(configured);
        setAllModels(models);
        setPersonalConnection(connection);
        if (connection) {
          setSelectedProvider(connection.provider);
          setSelectedModelId(connection.model);
          setMode('byok');
        } else if (chosen) {
          setSelectedProvider(chosen);
          setSelectedModelId(model ?? '');
        }
      } catch {
        if (active) setTestError('無法讀取本機模型設定，請重新整理後再試。');
      } finally {
        if (active) setIsInitializing(false);
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  useLayoutEffect(() => {
    if (!focusComposer.current) return;
    focusComposer.current = false;
    (composerRef.current ?? turnLimitRef.current)?.focus();
  }, [messages.length, isRunning, isMaxTurnsReached]);

  useEffect(() => {
    const onScroll = () => {
      followReply.current = document.documentElement.scrollHeight - scrollY - innerHeight < 160;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (messages.length > 0 && followReply.current) {
      chatFeedEndRef.current?.scrollIntoView({ behavior: isRunning ? 'auto' : scrollBehavior(), block: 'end' });
    }
  }, [messages, isRunning]);

  const handleToggleFavorite = async () => {
    if (!prompt) return;
    try {
      await promptService.toggleFavorite(prompt.id);
    } catch (err) {
      console.error('Failed to toggle favorite:', err);
      setTestError('更新推薦狀態失敗，請重試。');
    }
  };

  const handleCopyPrompt = async () => {
    if (!prompt) return;
    try {
      await navigator.clipboard.writeText(filledTemplate ?? prompt.content);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 2000);
    } catch { setTestError('複製失敗，請手動選取完整指令後再試。'); }
  };

  const handleSendMessage = async (textToSend?: string) => {
    if (!prompt || !user || isInitializing || !canTryPrompt(prompt) || isRunning || requestRef.current || isMaxTurnsReached) return;

    const rawInput = (textToSend !== undefined ? textToSend : testInput).trim();
    if (filledTemplate === null) { setTestError('指令變數無效，請返回詳情頁檢查。'); return; }
    const inputError = validateTrialInput(trialPrompt!, rawInput);
    if (inputError) {
      setTestError(inputError);
      requestAnimationFrame(() => {
        composerRef.current?.focus();
        composerRef.current?.scrollIntoView({ behavior: scrollBehavior(), block: 'center' });
      });
      return;
    }
    const userMsgContent = rawInput;

    const completedHistory = messages.filter(m => !m.isStreaming && m.finishReason !== 'interrupted' && m.content.trim());
    const firstInput = completedHistory.find(m => m.role === 'user')?.content ?? userMsgContent;
    const effectiveSystemPrompt = buildTrialSystem(filledTemplate, firstInput);
    const historyForApi: ChatMessageItem[] = [
      ...completedHistory.map(m => ({ role: m.role, content: m.content })),
      { role: 'user', content: userMsgContent },
    ];
    const budgetError = trialBudgetError(effectiveSystemPrompt, historyForApi, getTrialInputLimit(filledTemplate));
    if (budgetError) { setTestError(budgetError); return; }

    const controller = new AbortController();
    requestRef.current = controller;
    failedInputRef.current = userMsgContent;
    setIsRunning(true);
    setTestError('');
    setRunStatus('正在生成回覆。');
    focusComposer.current = true;
    followReply.current = true;

    const userMsgId = generateId();
    const userMessage: ChatMessage = {
      id: userMsgId,
      role: 'user',
      content: userMsgContent,
      createdAt: Date.now(),
    };

    const assistantMsgId = generateId();
    const assistantMessage: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      content: '',
      createdAt: Date.now(),
      isStreaming: true,
    };

    setMessages(prev => [...prev, userMessage, assistantMessage]);
    setTestInput('');
    const startTime = Date.now();
    let trialAdmitted = false;

    try {
      const activeConnection = mode === 'byok' ? await aiConnectionService.load() : null;
      const legacyApiKey = mode === 'byok' && !activeConnection
        ? (await db.getSetting(`${selectedProvider}ApiKey`))?.trim()
        : undefined;
      const apiKey = activeConnection?.apiKey || legacyApiKey;
      const requestProvider = activeConnection?.provider || selectedProvider;
      const requestModel = activeConnection?.model || selectedModelId;
      if (mode === 'byok' && (!apiKey || !requestModel)) {
        throw new Error('請為所選服務商設定金鑰和模型，或切換到平台試用。');
      }

      const idToken = await user.getIdToken();
      if (controller.signal.aborted) return;
      const common = {
        signal: controller.signal,
        idToken,
        promptId: prompt.id,
        templateVariables: templateVariables as Record<string, string> | undefined,
        messages: historyForApi,
        onModel: (providerUsed: string, modelUsed: string) => {
          if (controller.signal.aborted) return;
          setMessages(prev =>
            prev.map(message =>
              message.id === assistantMsgId
                ? { ...message, providerUsed, modelUsed }
                : message
            )
          );
        },
      };
      const result = await executeChatStream(
        mode === 'byok'
          ? {
              ...common,
              mode,
              provider: requestProvider,
              apiUrl: activeConnection?.apiUrl,
              model: requestModel,
              apiKey: apiKey!,
            }
          : {
              ...common,
              mode,
              requestId: crypto.randomUUID(),
              trialId: trialIdRef.current,
              onTrialId: trialId => {
                if (controller.signal.aborted) return;
                trialIdRef.current = trialId;
                trialAdmitted = true;
                setTrialTurns(turns => turns + 1);
              },
            },
        (chunkText) => {
          // Real-time incremental streaming update to the specific assistant message
          setMessages(prev =>
            prev.map(msg =>
              msg.id === assistantMsgId
                ? { ...msg, content: chunkText, isStreaming: true }
                : msg
            )
          );
        }
      );

      if (controller.signal.aborted) return;
      setTestInput('');
      setRunStatus('回覆已完成。');
      // Finalize assistant message with performance and model details
      setMessages(prev =>
        prev.map(msg =>
          msg.id === assistantMsgId
            ? {
                ...msg,
                content: result.text,
                isStreaming: false,
                latencyMs: result.latencyMs || (Date.now() - startTime),
                providerUsed: result.providerUsed,
                modelUsed: result.modelUsed,
                finishReason: result.finishReason,
              }
            : msg
        )
      );

      // Archive run to IndexedDB
      const run: Run = {
        id: generateId(),
        promptId: prompt.id,
        input: {
          turn: historyForApi.filter(m => m.role === 'user').length,
          message: userMsgContent,
        },
        output: result.text,
        model: result.modelUsed || selectedModelId || 'default',
        parameters: {},
        latency: result.latencyMs ?? (Date.now() - startTime),
        createdAt: Date.now(),
      };

      void db.saveRun(run).catch(archiveError => {
        console.warn('試用已完成，紀錄暫時無法儲存：', archiveError);
      });
    } catch (error: any) {
      if (controller.signal.aborted) return;
      setTestError(error.message || '試用失敗，請重試。');
      setRunStatus('');
      focusComposer.current = document.activeElement === composerRef.current || document.activeElement === document.body;
      setTestInput(userMsgContent);
      setMessages(interruptReply);
    } finally {
      if (requestRef.current === controller) {
        if (trialAdmitted && trialTurns + 1 >= MAX_TURNS && document.activeElement === composerRef.current) {
          focusComposer.current = true;
        }
        requestRef.current = null;
        setIsRunning(false);
      }
    }
  };

  const handleStop = () => {
    requestRef.current?.abort();
    requestRef.current = null;
    setMessages(interruptReply);
    focusComposer.current = true;
    setRunStatus('已停止生成，部分回覆可能不完整。');
    setIsRunning(false);
  };

  const handleResetChat = (keepInput = false) => {
    const question = keepInput ? '要結束目前對話並保留輸入，開啟新試用嗎？' : '重新開始會清空輸入和對話。要繼續嗎？';
    if ((messages.length > 0 || testInput.trim()) && !window.confirm(question)) return;
    requestRef.current?.abort();
    requestRef.current = null;
    setIsRunning(false);
    setMessages([]);
    setTrialTurns(0);
    if (!keepInput) setTestInput('');
    setTestError('');
    setRunStatus('已重新開始試用。');
    focusComposer.current = true;
    setIsFocusMode(false);
    setShowTemplateDuringChat(false);
    trialIdRef.current = undefined;
  };

  if (loadError) return <div className="p-8" role="alert"><p>{loadError}</p><div className="flex flex-wrap gap-3 mt-4"><button className="btn-primary" onClick={() => setLoadAttempt(n => n + 1)}>重試</button><Link className="btn-secondary" to={returnTo}>返回指令庫</Link></div></div>;
  if (!prompt) {
    return (
        <div className="flex justify-center items-center h-[calc(100vh-80px)] text-[var(--text-faint)] font-mono" role="status" aria-busy="true">
        正在準備試用…
      </div>
    );
  }

  if (!canTryPrompt(prompt)) {
    return <div className="mx-auto flex max-w-3xl flex-col gap-5 p-6">
      <h1 className="text-2xl font-semibold text-zinc-100">{prompt.title}</h1>
      <PromptUsageNotice prompt={prompt} />
      <div className="flex gap-3"><button className="btn-primary" onClick={handleCopyPrompt}>{copiedPrompt ? '已複製' : '複製完整指令'}</button><Link className="btn-secondary" to={`/p/${prompt.id}`} state={{ returnTo }}>查看詳情</Link></div>
    </div>;
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    "name": prompt.title,
    "description": `AI Prompt Template: ${prompt.title}. Interactive test and evaluation environment.`,
    "text": prompt.content,
    "interactionStatistic": {
      "@type": "InteractionCounter",
      "interactionType": "https://schema.org/UseAction",
      "userInteractionCount": prompt.usageCount || 0
    }
  };

  return (
    <>
      <SEOHead
        title={`${prompt.title} — Prompt Runner`}
        description={`Evaluate and run the AI prompt: ${prompt.title}. Preview: ${prompt.content.substring(0, 100)}...`}
        canonical={`https://www.205011.xyz/prompts/${id}/run`}
        jsonLd={jsonLd}
      />

      <div className={`prompt-runner runner-shell ${messages.length > 0 || isMaxTurnsReached ? 'runner-shell-active' : 'runner-shell-setup'} p-4 pb-20 md:p-8 flex flex-col gap-6 text-[var(--text-muted)] relative z-10 ${isFocusMode ? 'focus-mode-active' : ''}`}>
        {!isFocusMode && (
          <RunnerHeader 
            title={prompt.title}
            usageCount={prompt.usageCount}
            lastUsedAt={prompt.lastUsedAt}
            isFavorite={isFavorite}
            onToggleFavorite={handleToggleFavorite}
            onBack={() => navigate(returnTo)}
            onEditPrompt={() => navigate(`/prompts/${prompt.id}`)}
            isAdmin={isAdmin}
          />
        )}

        <p className={runStatus && !messages.length ? 'runner-mode-note' : 'sr-only'} role="status" aria-atomic="true">{runStatus}</p>
        <div className="flex flex-col gap-6">
          {/* Initial State / Config View (when no messages yet) */}
          {messages.length === 0 && !isMaxTurnsReached && (
            <div className="flex flex-col gap-6 w-full animate-in fade-in duration-200">
              {testError && <p role="alert" className="rounded-lg border border-red-800 bg-red-950/40 p-3 text-sm text-red-200">{testError}</p>}
              <RunnerSetupPanel 
                promptContent={filledTemplate ?? prompt.content}
                prompt={trialPrompt ?? prompt}
                hasAnyApiKey={hasAnyApiKey}
                configuredProviders={configuredProviders}
                personalConnection={personalConnection}
                setMode={setMode}
                selectedProvider={selectedProvider}
                setSelectedProvider={setSelectedProvider}
                selectedModelId={selectedModelId}
                setSelectedModelId={setSelectedModelId}
                availableModels={availableModels}
                testInput={testInput}
                trialTurns={trialTurns}
                setTestInput={setTestInput}
                isRunning={isInitializing || isRunning}
                onRun={() => handleSendMessage(testInput)}
                onInputChange={() => setTestError('')}
                prefilledInput={prefilledInput}
                inputRef={composerRef}
              />
            </div>
          )}

          {/* Active Multi-Turn Sandbox View (when messages exist) */}
          {(messages.length > 0 || isMaxTurnsReached) && (
            <div className="flex flex-col gap-5 w-full animate-in fade-in duration-200">
              {/* Sticky / Top HUD Progress & Status Bar */}
              <PlaygroundStatusBar 
                turnCount={turnCount}
                maxTurns={hasAnyApiKey ? 0 : MAX_TURNS}
                provider={personalConnectionLabel}
                activeModelLabel={activeModelLabel}
                hasAnyApiKey={hasAnyApiKey}
                canUseByok={hasPersonalConfig && Boolean(selectedModelId)}
                isRunning={isRunning}
                isFocusMode={isFocusMode}
                setIsFocusMode={setIsFocusMode}
                showTemplate={showTemplateDuringChat}
                setShowTemplate={setShowTemplateDuringChat}
                onReset={() => handleResetChat()}
                onUseByok={() => {
                  setMode('byok');
                  setRunStatus('已切換為個人 API Key。');
                }}
                onGoSettings={() => navigate('/settings')}
              />

              <div className={`runner-workspace ${showTemplateDuringChat ? 'has-reference' : ''}`}>
                {showTemplateDuringChat && (
                  <aside className="runner-reference-panel animate-in fade-in slide-in-from-right-1 duration-150" aria-label="指令模板">
                    <div className="runner-reference-header">
                      <span className="runner-reference-title">
                        <RiIcon icon="ri:file-code-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                        指令模板
                      </span>
                      <button
                        onClick={handleCopyPrompt}
                        className="btn-ghost runner-reference-copy"
                      >
                        {copiedPrompt ? (
                          <><RiIcon icon="ri:checkbox-circle-fill" width={ICON_SIZE.xs} height={ICON_SIZE.xs} className="text-emerald-400" /> 已複製</>
                        ) : (
                          <><RiIcon icon="ri:clipboard-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} /> 複製</>
                        )}
                      </button>
                    </div>
                    <pre className="mono-code runner-reference-code">
                      <code>{filledTemplate ?? prompt.content}</code>
                    </pre>
                  </aside>
                )}

                <div className="runner-workspace-main">
                  {/* Multi-turn Interactive Chat Feed */}
                  <InteractiveChatFeed
                    messages={messages}
                    isRunning={isRunning}
                    testError={testError}
                    onRetryLast={isMaxTurnsReached ? undefined : () => {
                      setTestInput(failedInputRef.current);
                      setTestError('');
                      setRunStatus('已還原輸入，可檢查後重新送出。');
                      composerRef.current?.focus();
                    }}
                  />

                  {/* Conversion Card when reaching 5-turn demo limit */}
                  {isMaxTurnsReached && !isRunning && (
                    <ConversionCard
                      promptContent={prompt.content}
                      isAdmin={isAdmin}
                      isFavorite={isFavorite}
                      copiedPrompt={copiedPrompt}
                      onToggleFavorite={handleToggleFavorite}
                      onCopyPrompt={handleCopyPrompt}
                      onRestart={() => handleResetChat(Boolean(testInput.trim()))}
                      onGoSettings={() => navigate('/settings')}
                    />
                  )}

                  {/* Bottom Continuous Floating Input Deck */}
                  <ContinuousChatInput
                    testInput={testInput}
                    setTestInput={setTestInput}
                    isRunning={isRunning}
                    isMaxTurnsReached={isMaxTurnsReached}
                    maxTurns={hasAnyApiKey ? 0 : MAX_TURNS}
                    runStatus={runStatus}
                    onSend={() => handleSendMessage(testInput)}
                    onStop={handleStop}
                    onInputChange={() => setTestError('')}
                    onRestart={() => handleResetChat(Boolean(testInput.trim()))}
                    inputRef={composerRef}
                    turnLimitRef={turnLimitRef}
                  />

                  <div ref={chatFeedEndRef} />
                </div>
              </div>
            </div>
          )}
        </div>

        {!messages.length && !isMaxTurnsReached && (
          <details className="rounded-lg border border-zinc-700 px-3 py-2 text-sm leading-relaxed text-zinc-300">
            <summary className="cursor-pointer runner-disclosure">試用範圍與輸入預算</summary>
            <PromptUsageNotice prompt={trialPrompt ?? prompt} />
            <p className="mt-1 text-xs text-zinc-400">目前估算輸入為 {estimateContext(buildTrialSystem(filledTemplate ?? prompt.content, testInput), testInput.trim() ? [{ role: 'user', content: testInput }] : [])} / {TRIAL_INPUT_TOKENS} tokens，另保留回覆空間。</p>
          </details>
        )}
      </div>
    </>
  );
}

// ==========================================
// Sub-components
// ==========================================

function RunnerHeader({ 
  title, 
  usageCount, 
  lastUsedAt, 
  isFavorite,
  onToggleFavorite,
  onBack, 
  onEditPrompt,
  isAdmin
}: { 
  title: string; 
  usageCount?: number; 
  lastUsedAt?: number; 
  isFavorite: boolean;
  onToggleFavorite: () => void;
  onBack: () => void; 
  onEditPrompt: () => void; 
  isAdmin: boolean;
}) {
  return (
    <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-5 border-b border-white/[0.08]">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-[11px] uppercase font-bold tracking-wider text-zinc-400 mb-1.5">
          <button onClick={onBack} className="runner-back hover:text-cyan-400 transition-colors flex items-center gap-1">
            <RiIcon icon="ri:arrow-left-s-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} /> 返回
          </button>
          <span>/</span>
          <span className="text-cyan-400">指令試用</span>
        </div>
        <h1 className="runner-title text-2xl font-extrabold text-white tracking-tight">
          {title}
        </h1>
        {usageCount !== undefined && (
          <p className="text-xs text-zinc-400 mt-1.5 flex items-center gap-2 font-normal">
            <span>累計使用 <strong className="text-zinc-200">{usageCount}</strong> 次</span>
            {lastUsedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  上次使用{' '}
                  <time dateTime={new Date(lastUsedAt).toISOString()} className="text-zinc-300">
                    {DATE_FORMATTER.format(lastUsedAt)}
                  </time>
                </span>
              </>
            )}
          </p>
        )}
      </div>
      
      <nav className="flex items-center gap-2.5">
        {isAdmin && (
        <button
          onClick={onToggleFavorite}
          className={`btn-secondary py-1.5 px-3.5 text-xs flex items-center gap-1.5 transition-all ${
            isFavorite 
              ? 'text-amber-400 border-amber-400/40 bg-amber-400/10 shadow-[0_0_12px_rgba(251,191,36,0.2)]' 
              : 'text-zinc-300 hover:text-white'
          }`}
          title={isFavorite ? '取消首頁推薦' : '加星並加入首頁推薦'}
        >
          <RiIcon 
            icon={isFavorite ? 'ri:star-fill' : 'ri:star-line'} 
            width={ICON_SIZE.sm} 
            height={ICON_SIZE.sm} 
          />
          <span>{isFavorite ? '已推薦' : '加星推薦'}</span>
        </button>
        )}

        {isAdmin && (
          <button
            className="btn-secondary py-1.5 px-3.5 text-xs text-zinc-300 hover:text-white"
            onClick={onEditPrompt}
          >
            編輯指令
          </button>
        )}
      </nav>
    </header>
  );
}

function PlaygroundStatusBar({
  turnCount,
  maxTurns,
  provider,
  activeModelLabel,
  hasAnyApiKey,
  canUseByok,
  isRunning,
  isFocusMode,
  setIsFocusMode,
  showTemplate,
  setShowTemplate,
  onReset,
  onUseByok,
  onGoSettings
}: {
  turnCount: number;
  maxTurns: number;
  provider: string;
  activeModelLabel: string;
  hasAnyApiKey: boolean;
  canUseByok: boolean;
  isRunning: boolean;
  isFocusMode: boolean;
  setIsFocusMode: (f: boolean) => void;
  showTemplate: boolean;
  setShowTemplate: (s: boolean | ((prev: boolean) => boolean)) => void;
  onReset: () => void;
  onUseByok: () => void;
  onGoSettings: () => void;
}) {
  const engineLabel = activeModelLabel
    || (hasAnyApiKey ? provider : isRunning ? '正在辨識平台模型…' : '平台模型');

  return (
    <div className="playground-status-bar">
      <div className="playground-progress-wrap">
        {/* Progress Pill */}
        <div className="hud-progress-pill" aria-label={maxTurns ? `本次對話已進行 ${turnCount} 輪，共 ${maxTurns} 輪` : `本次對話已進行 ${turnCount} 輪`}>
          <RiIcon icon="ri:gamepad-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
          <span>{maxTurns ? `本次對話 ${turnCount}/${maxTurns} 輪` : `本次對話 ${turnCount} 輪`}</span>
          
          {/* 5-Segment Visual Glowing Dots */}
          {maxTurns > 0 && (
            <div className="turn-dots ml-1" aria-hidden="true">
              {Array.from({ length: maxTurns }).map((_, idx) => {
                const isCompleted = idx < turnCount;
                const isActive = idx === turnCount && turnCount < maxTurns;
                return (
                  <div
                    key={idx}
                    className={`turn-dot ${isCompleted ? 'completed' : ''} ${isActive ? 'active' : ''}`}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Engine Capsule */}
        <div className="hud-engine-capsule" title={hasAnyApiKey ? `${provider} · 我的 API Key` : 'Prompt Kit 平台免費額度'}>
          <span className={`hud-engine-status ${isRunning ? 'is-running' : ''}`} aria-hidden="true" />
          <span className="hud-engine-name">{engineLabel}</span>
          <span className="hud-engine-source">{hasAnyApiKey ? '我的 API' : '平台免費'}</span>
        </div>
      </div>

      {/* Unified Glassmorphic Action Tools */}
      <div className="hud-actions-group">
        {!hasAnyApiKey && (
          <button
            type="button"
            onClick={canUseByok ? onUseByok : onGoSettings}
            className="hud-glass-btn"
            title={canUseByok ? '改用我的 API Key' : '設定 API Key'}
          >
            <RiIcon icon="ri:key-2-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} />
            <span>{canUseByok ? '改用我的 API' : '設定 API Key'}</span>
          </button>
        )}

        <button
          onClick={() => setShowTemplate(prev => !prev)}
          className={`hud-glass-btn ${showTemplate ? 'active' : ''}`}
          title="查看指令模板"
          aria-expanded={showTemplate}
        >
          <RiIcon icon="ri:file-text-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} />
          <span>{showTemplate ? '隱藏模板' : '查看模板'}</span>
        </button>

        <div className="hud-utility-actions">
          <button
            onClick={onReset}
            className="hud-glass-btn hud-icon-btn"
            title="重新開始本次對話"
            aria-label="重新開始本次對話"
          >
            <RiIcon icon="ri:refresh-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
          </button>

          <button
            onClick={() => setIsFocusMode(!isFocusMode)}
            className={`hud-glass-btn hud-icon-btn ${isFocusMode ? 'active' : ''}`}
            aria-label={isFocusMode ? '退出專注模式' : '進入專注模式'}
            title={isFocusMode ? '退出專注模式' : '進入專注模式'}
          >
            <RiIcon icon={isFocusMode ? 'ri:fullscreen-exit-line' : 'ri:fullscreen-line'} width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
          </button>
        </div>
      </div>
    </div>
  );
}

function RunnerSetupPanel({
  promptContent,
  prompt,
  hasAnyApiKey,
  configuredProviders,
  personalConnection,
  setMode,
  selectedProvider,
  setSelectedProvider,
  selectedModelId,
  setSelectedModelId,
  availableModels,
  testInput,
  trialTurns,
  setTestInput,
  isRunning,
  onRun,
  onInputChange,
  prefilledInput,
  inputRef
}: {
  promptContent: string;
  prompt: Prompt;
  hasAnyApiKey: boolean;
  configuredProviders: AIProvider[];
  personalConnection: AIConnectionConfig | null;
  setMode: (mode: 'trial' | 'byok') => void;
  selectedProvider: AIProvider;
  setSelectedProvider: (p: AIProvider) => void;
  selectedModelId: string;
  setSelectedModelId: (m: string) => void;
  availableModels: AIModelConfig[];
  testInput: string;
  trialTurns: number;
  setTestInput: (input: string) => void;
  isRunning: boolean;
  onRun: () => void;
  onInputChange: () => void;
  prefilledInput: string;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}) {
  const [isInputFocused, setIsInputFocused] = useState(false);
  const usagePlan = getPromptUsagePlan(prompt);

  return (
    <div className="flex flex-col gap-4 w-full">
      <section className="test-sandbox-card" aria-labelledby="trial-input-heading">
        <h2 id="trial-input-heading" className="sandbox-card-title">輸入試用內容</h2>
        <p id="trial-input-hint" className="sandbox-input-guidance">
          {prompt.inputHint || (usagePlan.needsText ? '貼上要處理的文字。' : '輸入文字或使用示例開始。')}
        </p>

        <div className={`console-input-wrapper ${isInputFocused ? 'focused' : ''}`}>
          <textarea
            id="test-input"
            ref={inputRef}
            className="console-textarea"
            aria-labelledby="trial-input-heading"
            aria-describedby="trial-input-hint"
            placeholder="輸入文字…"
            value={testInput}
            onChange={event => { setTestInput(event.target.value); onInputChange(); }}
            onKeyDown={event => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !window.matchMedia('(pointer: coarse)').matches) {
                event.preventDefault();
                if (!isRunning) onRun();
              }
            }}
            onFocus={() => setIsInputFocused(true)}
            onBlur={() => setIsInputFocused(false)}
          />
          {prefilledInput && testInput === prefilledInput && (
            <p className="sandbox-prefill-notice" role="status">已帶入詳情頁的輸入，請確認後執行。</p>
          )}
          <div className="console-action-bar">
            {prompt.sampleInput && <button type="button" className="btn-secondary runner-sample-button" onClick={() => {
              setTestInput(prompt.sampleInput || '');
              onInputChange();
              inputRef.current?.focus({ preventScroll: true });
            }}>使用示例</button>}
            <button type="button" className="btn-primary console-execute-btn" onClick={onRun} disabled={isRunning}>開始試用</button>
          </div>
        </div>
        <p className="runner-mode-note">
          {hasAnyApiKey
            ? personalConnection
              ? `這次由 ${personalConnection.endpointLabel} (${personalConnection.model}) 處理，使用你的 API Key。`
              : `這次由 ${PROVIDER_LABELS[selectedProvider]} 處理，使用你的 API Key。`
            : `使用平台免費模型，每次最多 ${MAX_TURNS} 輪。${trialTurns ? `已使用 ${trialTurns} 輪。` : ''}輸入會交由模型服務商處理。`}
        </p>
      </section>

      {personalConnection || configuredProviders.length > 0 ? (
        <details className="rounded-lg border border-zinc-700 px-3 py-2 text-sm">
          <summary className="cursor-pointer runner-disclosure">試用模型設定</summary>
          <div className="engine-select-group">
            <label htmlFor="runner-mode">試用方式</label>
            <select id="runner-mode" className="input-base" value={hasAnyApiKey ? 'byok' : 'trial'}
              onChange={event => setMode(event.target.value === 'byok' ? 'byok' : 'trial')} disabled={isRunning}>
              <option value="trial">平台免費試用</option>
              <option value="byok">使用我的 API Key</option>
            </select>
          </div>
          {hasAnyApiKey && (
            personalConnection ? (
              <div className="mt-2 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
                <p className="text-xs font-semibold text-zinc-200">{personalConnection.endpointLabel}</p>
                <p className="mt-1 break-all font-mono text-[11px] text-zinc-400">{personalConnection.model}</p>
                <Link className="mt-2 inline-flex min-h-11 items-center text-xs font-semibold text-cyan-400" to="/settings">
                  管理 API 連接
                </Link>
              </div>
            ) : (
              <div className="sandbox-engine-row">
                <div className="engine-select-group">
                  <label htmlFor="provider-select">服務商</label>
                  <select id="provider-select" className="input-base" value={selectedProvider}
                    onChange={event => setSelectedProvider(event.target.value as AIProvider)}>
                    {configuredProviders.map(provider => <option value={provider} key={provider}>{PROVIDER_LABELS[provider]}</option>)}
                  </select>
                </div>
                <div className="engine-select-group">
                  <label htmlFor="model-select">模型</label>
                  <select id="model-select" className="input-base" value={selectedModelId}
                    onChange={event => setSelectedModelId(event.target.value)} disabled={!availableModels.length}>
                    {availableModels.length === 0 && <option value="">暫無可用模型</option>}
                    {availableModels.map(model => <option key={model.id} value={model.id}>{model.name}</option>)}
                  </select>
                </div>
              </div>
            )
          )}
        </details>
      ) : <Link className="runner-settings-link" to="/settings">設定個人 API Key</Link>}

      <details className="sandbox-preview-section">
        <summary className="cursor-pointer runner-disclosure">查看指令模板</summary>
        <div className="sandbox-preview-box">
          <pre className="mono-code"><code>{promptContent}</code></pre>
        </div>
      </details>
    </div>
  );
}

function InteractiveChatFeed({
  messages,
  isRunning,
  testError,
  onRetryLast
}: {
  messages: ChatMessage[];
  isRunning: boolean;
  testError: string;
  onRetryLast?: () => void;
}) {
  const [copiedMsgId, setCopiedMsgId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState('');

  const handleCopyMessage = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyError(''); setCopiedMsgId(id);
      setTimeout(() => setCopiedMsgId(null), 2000);
    } catch { setCopyError('複製失敗，請手動選取內容後再試一次。'); }
  };

  return (
    <div className="playground-feed">
      {copyError && <p role="alert" className="text-red-300 text-sm">{copyError}</p>}
      {messages.map((msg, index) => {
        if (msg.role === 'user') {
          return (
            <div key={msg.id || index} className="chat-row-user animate-in fade-in duration-150">
              <div className="chat-bubble-user">
                <div className="chat-user-header">
                  <RiIcon icon="ri:user-3-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} />
                  <span>你</span>
                </div>
                <div className="whitespace-pre-wrap">{msg.content}</div>
              </div>
            </div>
          );
        }

        const cleanContent = sanitizeAssistantText(msg.content);
        const providerLabel = msg.providerUsed
          ? PROVIDER_LABELS[msg.providerUsed as AIProvider] ?? msg.providerUsed
          : '';
        const modelLabel = msg.modelUsed
          ? formatModelName(msg.modelUsed)
          : providerLabel || '平台模型';

        return (
          <div key={msg.id || index} className="chat-row-assistant animate-in fade-in duration-200">
            <article className="chat-bubble-assistant" aria-busy={msg.isStreaming || undefined}>
              {/* Modular Meta Header */}
              <header className="assistant-meta-header">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <div className="model-chip">
                    <RiIcon icon="ri:cpu-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} className="text-cyan-400" />
                    <span className="model-chip-title">{modelLabel}</span>
                  </div>

                  {msg.latencyMs !== undefined && msg.latencyMs > 0 && (
                    <span className="latency-micro-tag">
                      <RiIcon icon="ri:flashlight-fill" width={10} height={10} />
                      {(msg.latencyMs / 1000).toFixed(2)}s
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  {msg.content && !msg.isStreaming && (
                    <button
                      onClick={() => handleCopyMessage(cleanContent, msg.id)}
                      className="btn-ghost py-1 px-2.5 text-[11px] gap-1 flex items-center text-zinc-400 hover:text-white transition-colors"
                      title="複製完整回覆"
                    >
                      {copiedMsgId === msg.id ? (
                        <><RiIcon icon="ri:checkbox-circle-fill" width={ICON_SIZE.xs} height={ICON_SIZE.xs} className="text-emerald-400" /> 已複製</>
                      ) : (
                        <><RiIcon icon="ri:clipboard-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} /> 複製</>
                      )}
                    </button>
                  )}
                </div>
              </header>

              {/* Markdown Body Content with Enhanced Typography */}
              <div className="assistant-body-content">
                {msg.isStreaming && !msg.content ? (
                  <div className="model-loading-state animate-pulse" role="status">
                    <div className="h-3.5 bg-white/10 rounded w-1/3"></div>
                    <div className="h-3 bg-white/5 rounded w-full"></div>
                    <div className="h-3 bg-white/5 rounded w-4/5"></div>
                    <span className="streaming-status">模型正在準備回覆…</span>
                  </div>
                ) : (
                  <div className="prose prose-sm prose-invert max-w-none text-zinc-200">
                    <div className="assistant-copy">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          h1: ({node: _, ...props}) => (
                            <h1 className="text-base font-bold text-white mt-5 mb-2.5 pb-1.5 border-b border-white/10 flex items-center gap-2 before:content-[''] before:w-1 before:h-4 before:bg-cyan-400 before:rounded-full" {...props} />
                          ),
                          h2: ({node: _, ...props}) => (
                            <h2 className="text-sm font-semibold text-cyan-200 mt-4 mb-2" {...props} />
                          ),
                          h3: ({node: _, ...props}) => (
                            <h3 className="text-xs font-semibold text-zinc-300 mt-3 mb-1.5 uppercase tracking-wider" {...props} />
                          ),
                          p: ({node: _, ...props}) => (
                            <p className="leading-7 mb-4 text-zinc-300" {...props} />
                          ),
                          strong: ({node: _, ...props}) => (
                            <strong className="font-semibold text-white" {...props} />
                          ),
                          ul: ({node: _, ...props}) => (
                            <ul className="list-disc pl-5 mb-3.5 space-y-1.5 text-zinc-300" {...props} />
                          ),
                          ol: ({node: _, ...props}) => (
                            <ol className="list-decimal pl-5 mb-3.5 space-y-1.5 text-zinc-300" {...props} />
                          ),
                          li: ({node: _, ...props}) => (
                            <li className="text-zinc-300 leading-6" {...props} />
                          ),
                          table: ({node: _, ...props}) => (
                            <div className="markdown-table-wrap">
                              <table {...props} />
                            </div>
                          ),
                          code: ({node: _, className, children, ...props}: any) => {
                            const match = /language-(\w+)/.exec(className || '');
                            const content = String(children).replace(/\n$/, '');
                            const isInline = !match && !content.includes('\n');
                            
                            if (isInline) {
                              return (
                                <code className="bg-cyan-950/40 text-cyan-300 border border-cyan-500/25 px-1.5 py-0.5 rounded text-xs font-mono" {...props}>
                                  {children}
                                </code>
                              );
                            }

                            return (
                              <div className="codeblock-container">
                                <div className="codeblock-header">
                                  <div className="macos-dots">
                                    <div className="macos-dot dot-red"></div>
                                    <div className="macos-dot dot-yellow"></div>
                                    <div className="macos-dot dot-green"></div>
                                  </div>
                                  <span className="codeblock-language">
                                    {match ? match[1] : 'code'}
                                  </span>
                                  <button
                                    onClick={() => handleCopyMessage(content, `${msg.id}-code`)}
                                    className="code-copy-button hover:text-white transition-colors"
                                    aria-label={copiedMsgId === `${msg.id}-code` ? '程式碼已複製' : '複製程式碼'}
                                    title={copiedMsgId === `${msg.id}-code` ? '程式碼已複製' : '複製程式碼'}
                                  >
                                    <RiIcon icon="ri:clipboard-line" width={12} height={12} />
                                  </button>
                                </div>
                                <pre className="p-4 font-mono text-xs text-zinc-200 overflow-x-auto m-0 leading-relaxed">
                                  <code className={className} {...props}>{children}</code>
                                </pre>
                              </div>
                            );
                          },
                          blockquote: ({node: _, ...props}) => (
                            <blockquote className="border-l border-cyan-400/70 bg-cyan-950/20 pl-4 py-2 my-3.5 rounded-r-lg text-zinc-300 italic text-sm" {...props} />
                          ),
                        }}
                      >
                        {cleanContent}
                      </ReactMarkdown>

                      {msg.isStreaming && (
                        <span className="streaming-status" role="status">
                          <span className="streaming-caret" aria-hidden="true" />
                          正在生成回覆…
                        </span>
                      )}

                      {!msg.isStreaming && msg.finishReason === 'length' && (
                        <div className="response-note response-note-warning" role="status">
                          <RiIcon icon="ri:error-warning-line" width={ICON_SIZE.md} height={ICON_SIZE.md} className="shrink-0 text-amber-400" />
                          <span>回覆已達模型長度上限，內容可能不完整。</span>
                        </div>
                      )}

                      {!msg.isStreaming && msg.finishReason === 'interrupted' && (
                        <div className="response-note response-note-interrupted" role="status">
                          <RiIcon icon="ri:stop-circle-line" width={ICON_SIZE.md} height={ICON_SIZE.md} className="shrink-0" />
                          <span>回覆未完成。你可以繼續追問，或按「重設」重新開始。</span>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </article>
          </div>
        );
      })}

      {/* Error Output Banner */}
      {testError && !isRunning && (
        <div className="bg-red-950/30 border border-red-500/30 p-4 rounded-xl text-red-300 flex flex-col gap-3 animate-in fade-in">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-xs text-red-400">
              <RiIcon icon="ri:error-warning-line" width={ICON_SIZE.md} height={ICON_SIZE.md} />
              試用失敗
            </div>
            {onRetryLast && <button
              onClick={onRetryLast}
              className="btn-secondary py-1 px-3 text-xs gap-1 flex items-center border-red-500/30 hover:border-red-400 text-red-300"
            >
              <RiIcon icon="ri:refresh-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} /> 還原輸入
            </button>}
          </div>
          <pre role="alert" className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed m-0 bg-black/40 p-3 rounded-lg border border-red-500/20 text-red-200">
            {testError}
          </pre>
        </div>
      )}
    </div>
  );
}

function ContinuousChatInput({
  testInput,
  setTestInput,
  isRunning,
  isMaxTurnsReached,
  maxTurns,
  runStatus,
  onSend,
  onStop,
  onInputChange,
  onRestart,
  inputRef,
  turnLimitRef
}: {
  testInput: string;
  setTestInput: (s: string) => void;
  isRunning: boolean;
  isMaxTurnsReached: boolean;
  maxTurns: number;
  runStatus: string;
  onSend: () => void;
  onStop: () => void;
  onInputChange: () => void;
  onRestart: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  turnLimitRef: React.RefObject<HTMLDivElement | null>;
}) {
  const [isFocused, setIsFocused] = useState(false);
  const helperText = isRunning
    ? '可用「停止生成」中止'
    : runStatus || 'Enter 送出 · Shift + Enter 換行';

  if (isMaxTurnsReached && !isRunning) {
    return (
      <div ref={turnLimitRef} tabIndex={-1} className="w-full bg-[#0d121d] border border-white/10 p-3.5 rounded-xl flex items-center justify-between gap-3 text-xs text-zinc-300 shadow-lg">
        <div className="flex items-center gap-2">
          <RiIcon icon="ri:lock-2-line" width={ICON_SIZE.md} height={ICON_SIZE.md} className="text-amber-400" />
          <span>{runStatus && <span aria-hidden="true">{runStatus} </span>}本次試用已用完 {maxTurns} 輪。</span>
        </div>
        <button
          onClick={onRestart}
          className="btn-secondary min-h-11 py-1.5 px-3 text-xs flex items-center gap-1 shrink-0 text-zinc-200 hover:text-white"
        >
          <RiIcon icon="ri:refresh-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} /> {testInput.trim() ? '保留輸入並重開' : '重新開始'}
        </button>
      </div>
    );
  }

  return (
    <div className={`floating-input-deck ${isFocused ? 'focused' : ''} ${isRunning ? 'is-busy' : ''}`}>
      <textarea
        className="deck-textarea"
        ref={inputRef}
        aria-label="輸入追問或新的文字片段"
        aria-describedby="runner-composer-help"
        aria-busy={isRunning || undefined}
        placeholder={isRunning ? '模型正在回覆，完成後可繼續追問。' : '輸入追問或新的文字片段…'}
        value={testInput}
        onChange={(e) => { setTestInput(e.target.value); onInputChange(); }}
        onKeyDown={(e) => {
          if (!isRunning && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && !window.matchMedia('(pointer: coarse)').matches) {
            e.preventDefault();
            onSend();
          }
        }}
        onFocus={() => setIsFocused(true)}
        onBlur={() => setIsFocused(false)}
        readOnly={isRunning}
        rows={2}
      />

      <div className="deck-footer">
        <p id="runner-composer-help" className="deck-helper-text" aria-live="polite">
          {helperText}
        </p>

        <button
          type="button"
          className={isRunning ? 'runner-stop' : 'deck-send-btn'}
          onClick={isRunning ? onStop : onSend}
        >
          <RiIcon icon={isRunning ? 'ri:stop-fill' : 'ri:send-plane-fill'} width={ICON_SIZE.xs} height={ICON_SIZE.xs} />
          <span>{isRunning ? '停止生成' : '送出追問'}</span>
        </button>
      </div>
    </div>
  );
}

function ConversionCard({
  isAdmin,
  promptContent: _promptContent,
  isFavorite,
  copiedPrompt,
  onToggleFavorite,
  onCopyPrompt,
  onRestart,
  onGoSettings
}: {
  isAdmin: boolean;
  promptContent: string;
  isFavorite: boolean;
  copiedPrompt: boolean;
  onToggleFavorite: () => void;
  onCopyPrompt: () => void;
  onRestart: () => void;
  onGoSettings: () => void;
}) {
  return (
    <section className="conversion-card animate-in fade-in slide-in-from-bottom-2 duration-300">
      {/* Header */}
      <div className="conversion-header">
        <div className="conversion-title-row">
          <div className="conversion-icon-badge">
            <RiIcon icon="ri:sparkling-2-fill" width={ICON_SIZE.lg} height={ICON_SIZE.lg} />
          </div>
          <div>
            <h3 className="text-base font-bold text-white tracking-tight m-0">
              5 輪互動試用已完成
            </h3>
            <p className="text-xs text-zinc-300 mt-1 m-0">
              你已體驗這條指令的多輪效果。可複製指令、設定模型或重新開始：
            </p>
          </div>
        </div>
      </div>

      {/* 4-Card Action Grid */}
      <div className="conversion-grid">
        {/* 管理員推薦 */}
        {isAdmin && (
        <button type="button"
          onClick={onToggleFavorite}
          aria-pressed={isFavorite}
          className="conversion-action-item group"
        >
          <div className={`conversion-action-icon ${isFavorite ? 'text-amber-400 border-amber-400/40 bg-amber-400/10' : ''}`}>
            <RiIcon 
              icon={isFavorite ? 'ri:star-fill' : 'ri:star-line'} 
              width={ICON_SIZE.lg} 
              height={ICON_SIZE.lg} 
            />
          </div>
          <div className="conversion-action-content">
            <span className="conversion-action-title flex items-center gap-1.5">
              {isFavorite ? '已加入首頁推薦' : '加星並加入首頁推薦'}
              {isFavorite && <span className="text-[10px] text-amber-400 font-normal">（已儲存）</span>}
            </span>
            <span className="conversion-action-desc">
              管理員加星的指令會進入首頁精選。
            </span>
          </div>
        </button>

        )}

        {/* 2. 複製完整 Prompt */}
        <button type="button"
          onClick={onCopyPrompt}
          className="conversion-action-item group"
        >
          <div className={`conversion-action-icon ${copiedPrompt ? 'text-emerald-400 border-emerald-400/40 bg-emerald-400/10' : ''}`}>
            <RiIcon 
              icon={copiedPrompt ? 'ri:checkbox-circle-fill' : 'ri:clipboard-line'} 
              width={ICON_SIZE.lg} 
              height={ICON_SIZE.lg} 
            />
          </div>
          <div className="conversion-action-content">
            <span className="conversion-action-title">
              {copiedPrompt ? '已複製到剪貼簿' : '複製完整 Prompt 模板'}
            </span>
            <span className="conversion-action-desc">
              一鍵帶走完整設定，直接貼到 ChatGPT 或 Claude 使用。
            </span>
          </div>
        </button>

        {/* 3. 設定個人 API Key */}
        <button type="button"
          onClick={onGoSettings}
          className="conversion-action-item group border-cyan-500/30 hover:border-cyan-400/60"
        >
          <div className="conversion-action-icon text-cyan-400 border-cyan-500/30 bg-cyan-500/10">
            <RiIcon icon="ri:key-2-line" width={ICON_SIZE.lg} height={ICON_SIZE.lg} />
          </div>
          <div className="conversion-action-content">
            <span className="conversion-action-title text-cyan-400 flex items-center gap-1">
              設定個人 API Key
              <RiIcon icon="ri:arrow-right-line" width={ICON_SIZE.xs} height={ICON_SIZE.xs} />
            </span>
            <span className="conversion-action-desc">
              前往模型設定連接個人 Key，解除輪次限制並可自由切換模型。
            </span>
          </div>
        </button>

        {/* 4. 清空重玩 */}
        <button type="button"
          onClick={onRestart}
          className="conversion-action-item group"
        >
          <div className="conversion-action-icon">
            <RiIcon icon="ri:refresh-line" width={ICON_SIZE.lg} height={ICON_SIZE.lg} />
          </div>
          <div className="conversion-action-content">
            <span className="conversion-action-title">
              清空並重新試玩
            </span>
            <span className="conversion-action-desc">
              重設對話紀錄，以新的輸入變數開啟下一輪沙盒體驗。
            </span>
          </div>
        </button>
      </div>
    </section>
  );
}
