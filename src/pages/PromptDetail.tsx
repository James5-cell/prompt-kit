import { canTryPrompt } from '../utils/promptUsage';
import {
  extractPromptVariableTokens,
  fillPromptVariables,
  getPromptUsagePlan,
} from '../utils/promptDisplay';
import { getPromptCategoryMeta } from '../config/categoryMeta';
import { resolveReturnTo } from '../utils/returnTo';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams, Link } from 'react-router-dom';
import { Icon as RiIcon } from '@iconify/react';
import { ICON_SIZE } from '../config/iconSizes';
// All icons now use @iconify/react (RiIcon) — no Lucide imports needed
import { type Prompt } from '../types';
import { promptService } from '../services/promptService';
import { useAuth } from '../auth/AuthContext';
import LoginModal from '../components/LoginModal';
import ReactMarkdown from 'react-markdown';
import SEOHead from '../components/SEOHead';
import './PromptDetail.css';

const PromptMarkdown = memo(ReactMarkdown);

/**
 * Public-facing prompt detail page.
 * Renders at /p/:id — no sidebar, no author controls.
 * Only shows published (or legacy 'active') prompts.
 */
export default function PromptDetail() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const { userEmail, isAdmin } = useAuth();
  const [prompt, setPrompt] = useState<Prompt | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [showStickyTrial, setShowStickyTrial] = useState(false);
  const [isLongPromptExpanded, setIsLongPromptExpanded] = useState(false);
  const [isVariableGuideExpanded, setIsVariableGuideExpanded] = useState(false);
  const [isPreviewExpanded, setIsPreviewExpanded] = useState(false);
  const [variableValues, setVariableValues] = useState<Record<string, string>>({});
  const [subscriptionKey, setSubscriptionKey] = useState(0);
  const moreButtonRef = useRef<HTMLButtonElement>(null);
  const topbarRef = useRef<HTMLDivElement>(null);
  const trialActionRef = useRef<HTMLAnchorElement>(null);
  const mainContentRef = useRef<HTMLElement>(null);

  // Back destination: validated local list path from the navigating link,
  // falling back to the public catalog for direct loads.
  const returnTo = resolveReturnTo(location.state);

  useEffect(() => {
    let isActive = true;
    setVariableValues({});
    setIsLongPromptExpanded(false);
    setIsVariableGuideExpanded(false);
    setIsPreviewExpanded(false);
    setIsMenuOpen(false);
    setShowStickyTrial(false);
    setPrompt(null);
    setNotFound(false);
    setLoadError(false);
    setIsLoading(true);

    if (!id) {
      setNotFound(true);
      setIsLoading(false);
      return;
    }

    const unsubscribe = promptService.subscribeToPublishedPrompt(
      id,
      (nextPrompt: Prompt | null) => {
        if (!isActive) return;
        setPrompt(nextPrompt);
        setNotFound(nextPrompt === null);
        setLoadError(false);
        setIsLoading(false);
      },
      (error: unknown) => {
        if (!isActive) return;
        console.error('Failed to subscribe to prompt:', error);
        setPrompt(null);
        setLoadError(true);
        setIsLoading(false);
      },
    );

    return () => {
      isActive = false;
      if (unsubscribe) unsubscribe();
    };
  }, [id, subscriptionKey]);

  const loadedPromptId = prompt?.id;
  useEffect(() => {
    if (!loadedPromptId) return;
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
    mainContentRef.current?.focus({ preventScroll: true });
  }, [loadedPromptId]);

  const trialAvailable = prompt !== null && canTryPrompt(prompt);
  useEffect(() => {
    const action = trialActionRef.current;
    const topbar = topbarRef.current;
    if (!action || !topbar || !trialAvailable || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(([entry]) => {
      setShowStickyTrial(entry.boundingClientRect.bottom <= (entry.rootBounds?.top ?? topbar.offsetHeight));
    }, { rootMargin: `-${topbar.offsetHeight}px 0px 0px` });
    observer.observe(action);
    return () => observer.disconnect();
  }, [loadedPromptId, trialAvailable]);

  // Mobile "More" menu closes on Escape and hands focus back to its trigger.
  useEffect(() => {
    if (!isMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMenuOpen(false);
        moreButtonRef.current?.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [isMenuOpen]);

  async function handleCopy() {
    if (!prompt) return;
    setCopyError(false);
    const copyText = fillPromptVariables(prompt.content, variableValues);
    try {
      await navigator.clipboard.writeText(copyText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback for older browsers
      const textarea = document.createElement('textarea');
      textarea.value = copyText;
      document.body.appendChild(textarea);
      textarea.select();
      let success = false;
      try { success = document.execCommand('copy'); }
      catch { success = false; }
      finally { document.body.removeChild(textarea); }
      if (success) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      } else setCopyError(true);
    }
  }

  const content = prompt?.content ?? '';
  const promptVariables = useMemo(() => extractPromptVariableTokens(content), [content]);
  const filledContent = useMemo(() => fillPromptVariables(content, variableValues), [content, variableValues]);
  const summary = prompt?.summary ?? '';
  const summaryParts = useMemo(() => splitPromptSummary(summary), [summary]);

  // ── Loading state ──────────────────────────────────────────
  if (isLoading || (prompt !== null && prompt.id !== id)) {
    return <div className="detail-loading" role="status">正在读取指令…</div>;
  }

  if (loadError) {
    return <div className="detail-not-found" role="alert"><h2>读取失败</h2><p>请检查网络连接，然后重试。</p><button className="detail-not-found-link" onClick={() => setSubscriptionKey(key => key + 1)}>重新读取</button><Link to={returnTo} className="detail-not-found-link">返回指令库</Link></div>;
  }

  // ── Not found or not published ─────────────────────────────
  if (notFound || !prompt) {
    return (
      <div className="detail-not-found">
        <div className="detail-not-found-icon">
          <RiIcon icon="ri:search-eye-line" width={ICON_SIZE.xxl} height={ICON_SIZE.xxl} style={{ opacity: 0.5 }} />
        </div>
        <h2>指令暂不可用</h2>
        <p>这条指令不存在，或尚未公开发布。</p>
        <Link to={returnTo} className="detail-not-found-link">
          ← 返回指令库
        </Link>
      </div>
    );
  }

  const usagePlan = getPromptUsagePlan(prompt);
  const categoryMeta = getPromptCategoryMeta(prompt.category);
  const filledVariableCount = promptVariables.filter(variable => variableValues[variable.token]?.trim()).length;
  const hasAnyVariableValue = filledVariableCount > 0;
  const trialState = { returnTo, prefillText: variableValues['{{input}}'] || '', templateVariables: Object.fromEntries(Object.entries(variableValues).filter(([key, value]) => key !== '{{input}}' && value.trim())) };
  const isLongPrompt = prompt.content.length > 1800 || prompt.content.split('\n').length > 32;

  // ── Render published prompt ────────────────────────────────
  return (
    <div className="prompt-detail">
      <p className="sr-only" role="status" aria-atomic="true">{copied ? '已複製指令。' : ''}</p>
      {copyError && <p role="alert" className="detail-copy-error">复制失败，请手动选择并复制指令内容。</p>}
      <SEOHead
        title={prompt.title}
        description={prompt.summary || '查看这条公开指令的使用方式、输入要求和示例。'}
        keywords={[prompt.title, categoryMeta.label, ...(prompt.tagNames ?? []), 'Prompt Kit', 'AI Prompt'].join(', ')}
        canonical={`https://www.205011.xyz/p/${prompt.id}`}
        ogType="article"
        ogImage="https://www.205011.xyz/og-image.png"
        jsonLd={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Article',
              '@id': `https://www.205011.xyz/p/${prompt.id}#article`,
              'url': `https://www.205011.xyz/p/${prompt.id}`,
              'headline': prompt.title,
              'description': prompt.summary || '查看这条公开指令的使用方式、输入要求和示例。',
              'inLanguage': prompt.language === 'english' ? 'en' : 'zh-Hant',
              'author': {
                '@type': 'Person',
                'name': 'James5-cell'
              },
              'publisher': {
                '@id': 'https://www.205011.xyz/#organization'
              },
              'datePublished': prompt.createdAt ? new Date(prompt.createdAt).toISOString() : new Date().toISOString(),
              'dateModified': prompt.updatedAt ? new Date(prompt.updatedAt).toISOString() : new Date().toISOString(),
              'articleSection': categoryMeta.label
            },
            {
              '@type': 'HowTo',
              '@id': `https://www.205011.xyz/p/${prompt.id}#howto`,
              'name': `How to use ${prompt.title}`,
              'description': prompt.summary || 'Execute this prompt in ChatGPT, Claude, Gemini or Prompt Kit workbench.',
              'step': [
                {
                  '@type': 'HowToStep',
                  'name': 'Copy Prompt',
                  'text': 'Copy the structured prompt text from Prompt Kit.'
                },
                {
                  '@type': 'HowToStep',
                  'name': 'Execute in LLM Engine',
                  'text': 'Paste into target AI model or run directly using Prompt Kit multi-model executor.'
                }
              ]
            },
            {
              '@type': 'BreadcrumbList',
              '@id': `https://www.205011.xyz/p/${prompt.id}#breadcrumb`,
              'itemListElement': [
                {
                  '@type': 'ListItem',
                  'position': 1,
                  'name': 'Home',
                  'item': 'https://www.205011.xyz/'
                },
                {
                  '@type': 'ListItem',
                  'position': 2,
                  'name': 'Prompts Catalog',
                  'item': 'https://www.205011.xyz/prompts'
                },
                {
                  '@type': 'ListItem',
                  'position': 3,
                  'name': prompt.title,
                  'item': `https://www.205011.xyz/p/${prompt.id}`
                }
              ]
            }
          ]
        }}
      />
      {/* ── Topbar ─────────────────────────────────────────── */}
      <div className="detail-topbar" ref={topbarRef}>
        <Link to={returnTo} className="detail-back-btn" aria-label="返回指令库">
          <span className="back-icon">
            <RiIcon icon="ri:arrow-left-s-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
          </span>
          <span className="back-btn-desktop">返回指令库</span>
          <span className="back-btn-mobile">返回</span>
        </Link>
        <Link to="/prompts" className="detail-topbar-brand">
          Prompt Kit
        </Link>
        
        {/* Desktop Topbar Actions */}
        <div className="detail-topbar-actions desktop-only">
          {isAdmin && (
            <Link
              to={`/prompts/${prompt.id}`}
              className="detail-action-btn detail-action-edit"
            >
              <span className="btn-dual-icon">
                <RiIcon icon="ri:edit-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                <RiIcon icon="ri:edit-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
              </span> 编辑
            </Link>
          )}
          {canTryPrompt(prompt) && (
            <Link
              to={`/prompts/${prompt.id}/run`}
              className="detail-action-btn detail-action-test"
              state={trialState}
              onClick={(e) => {
                if (!userEmail) {
                  e.preventDefault();
                  setIsLoginModalOpen(true);
                }
              }}
            >
              <span className="btn-dual-icon">
                <RiIcon icon="ri:play-circle-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                <RiIcon icon="ri:play-circle-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
              </span> 在线试用
            </Link>
          )}
          <button
            className={`detail-copy-btn ${copied ? 'copied' : ''}`}
            onClick={handleCopy}
            aria-label={copied ? '已复制成品指令' : hasAnyVariableValue ? '复制成品指令' : '复制指令'}
          >
            {copied
              ? <><RiIcon icon="ri:checkbox-circle-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /> 已复制</>
              : <><span className="btn-dual-icon">
                  <RiIcon icon="ri:clipboard-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                  <RiIcon icon="ri:clipboard-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                </span> {hasAnyVariableValue ? '复制成品指令' : '复制指令'}</>}
          </button>
        </div>

        {/* Mobile Topbar Actions */}
        <div className="detail-topbar-actions mobile-only">
          <button
            className={`detail-copy-btn ${copied ? 'copied' : ''}`}
            onClick={handleCopy}
            aria-label={copied ? '已复制成品指令' : hasAnyVariableValue ? '复制成品指令' : '复制指令'}
          >
            {copied
              ? <RiIcon icon="ri:checkbox-circle-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
              : <span className="btn-dual-icon">
                  <RiIcon icon="ri:clipboard-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                  <RiIcon icon="ri:clipboard-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                </span>}
            <span className="mobile-btn-label">
              {copied ? '已复制' : hasAnyVariableValue ? '复制成品' : '复制指令'}
            </span>
          </button>
          
          {(isAdmin || canTryPrompt(prompt)) && <div className="mobile-dropdown-wrapper" onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setIsMenuOpen(false);
          }}>
            <button
              ref={moreButtonRef}
              className={`detail-action-btn detail-action-more ${isMenuOpen ? 'is-open' : ''}`}
              onClick={() => setIsMenuOpen(!isMenuOpen)}
              aria-expanded={isMenuOpen}
              aria-controls="detail-mobile-actions-menu"
              aria-label={isMenuOpen ? '收起更多操作' : '更多操作'}
            >
              <RiIcon
                icon={isMenuOpen ? 'ri:close-circle-line' : 'ri:more-2-line'}
                width={ICON_SIZE.sm}
                height={ICON_SIZE.sm}
              />
            </button>
            {isMenuOpen && <div className="mobile-dropdown-backdrop" aria-hidden="true" onClick={() => setIsMenuOpen(false)} />}
            <div id="detail-mobile-actions-menu" className="mobile-dropdown-menu" hidden={!isMenuOpen}>
                  {isAdmin && (
                    <Link
                      to={`/prompts/${prompt.id}`}
                      className="mobile-dropdown-item"
                      onClick={() => setIsMenuOpen(false)}
                    >
                      <span className="btn-dual-icon">
                        <RiIcon icon="ri:edit-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                        <RiIcon icon="ri:edit-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                      </span> 编辑指令
                    </Link>
                  )}
                  {canTryPrompt(prompt) && (
                    <Link
                      to={`/prompts/${prompt.id}/run`}
                      className="mobile-dropdown-item"
                      state={trialState}
                      onClick={(e) => {
                        setIsMenuOpen(false);
                        if (!userEmail) {
                          e.preventDefault();
                          moreButtonRef.current?.focus();
                          setIsLoginModalOpen(true);
                        }
                      }}
                    >
                      <span className="btn-dual-icon">
                        <RiIcon icon="ri:play-circle-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                        <RiIcon icon="ri:play-circle-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                      </span> 在线试用
                    </Link>
                  )}
            </div>
          </div>}
        </div>
      </div>

      {/* ── Main content ───────────────────────────────────── */}
      <main
        id="main-content"
        ref={mainContentRef}
        tabIndex={-1}
        className="detail-container"
      >
        <article>
        {/* ── Header ─────────────────────────────────────── */}
        <div className="detail-header">
          <h1 className="detail-title">{prompt.title}</h1>

          {summaryParts.core && (
            <div className="detail-summary detail-summary-core">
              <PromptMarkdown>{summaryParts.core}</PromptMarkdown>
            </div>
          )}
          {summaryParts.variableGuide && (
            <div className="detail-variable-guide">
              <button
                type="button"
                className="detail-variable-toggle"
                aria-expanded={isVariableGuideExpanded}
                aria-controls="detail-variable-guide-content"
                onClick={() => setIsVariableGuideExpanded(expanded => !expanded)}
              >
                <span>
                  <strong>变量替换与填写示例</strong>
                  <small>英文原文与占位符示例</small>
                </span>
                <RiIcon
                  icon={isVariableGuideExpanded ? 'ri:arrow-up-s-line' : 'ri:arrow-down-s-line'}
                  width={ICON_SIZE.md}
                  height={ICON_SIZE.md}
                />
              </button>
              {isVariableGuideExpanded && (
                <div id="detail-variable-guide-content" className="detail-variable-content">
                  <PromptMarkdown>{summaryParts.variableGuide}</PromptMarkdown>
                </div>
              )}
            </div>
          )}

          {/* Trial-aware usage panel. External-only prompts keep the page focused on copy + details. */}
          {canTryPrompt(prompt) && (
            <div className="detail-use-guide">
              <div className="detail-use-copy">
                <span className="detail-use-kicker">使用方式</span>
                <h2>{usagePlan.title}</h2>
                <p>{usagePlan.summary}</p>
              </div>
              <div className="detail-primary-cta">
                <Link
                  ref={trialActionRef}
                  to={`/prompts/${prompt.id}/run`}
                  state={trialState}
                  className="detail-secondary-cta"
                  onClick={(e) => {
                    if (!userEmail) {
                      e.preventDefault();
                      setIsLoginModalOpen(true);
                    }
                  }}
                >
                  {hasAnyVariableValue ? '用已填內容試用' : '填寫文字並試用'}
                </Link>
              </div>
              {usagePlan.needsPreparation && (
                <div className="detail-use-requirements">
                  {usagePlan.hasVariables && (
                    <p>
                      <strong>先替换变量：</strong>
                      {usagePlan.variables.slice(0, 6).map(variable => <code key={variable}>{variable}</code>)}
                      {usagePlan.variables.length > 6 && <span>等 {usagePlan.variables.length} 项</span>}
                    </p>
                  )}
                  {(usagePlan.needsText || prompt.inputHint) && (
                    <p><strong>{usagePlan.needsText ? '需要文本：' : '输入要求：'}</strong>{prompt.inputHint || '补充要处理的正文。'}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {promptVariables.length > 0 && (
            <section className="detail-variable-filler" aria-labelledby="variable-filler-title">
              <div className="detail-variable-filler-head">
                <div>
                  <span className="detail-use-kicker">快速填写变量</span>
                  <h2 id="variable-filler-title">填完即可复制成品</h2>
                </div>
                <span className="detail-variable-progress">
                  已填写 {filledVariableCount}/{promptVariables.length}
                </span>
              </div>
              <p className="detail-variable-filler-desc">
                填写后会实时替换下方预览和复制内容；留空时仍复制原模板。
              </p>
              <div className="detail-variable-fields">
                {promptVariables.map((variable, index) => (
                  <label key={variable.token} className="detail-variable-field">
                    <span>
                      <strong>{variable.name}</strong>
                      <code>{variable.token}</code>
                    </span>
                    <input
                      type="text"
                      value={variableValues[variable.token] ?? ''}
                      placeholder={`填写${variable.name}`}
                      aria-label={`填写变量 ${variable.name}`}
                      autoComplete="off"
                      onChange={(event) => {
                        const value = event.target.value;
                        setVariableValues(current => ({ ...current, [variable.token]: value }));
                      }}
                    />
                    <span className="detail-variable-index" aria-hidden="true">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                  </label>
                ))}
              </div>
              <div className="detail-variable-preview">
                <div className="detail-variable-preview-head">
                  <span>实时预览</span>
                  <button type="button" aria-expanded={isPreviewExpanded} onClick={() => setIsPreviewExpanded(value => !value)}>{isPreviewExpanded ? '收起预览' : '查看完整预览'}</button>
                  {hasAnyVariableValue && (
                    <button
                      type="button"
                      onClick={() => setVariableValues({})}
                    >
                      清空填写
                    </button>
                  )}
                </div>
                <pre className={isPreviewExpanded ? 'is-expanded' : ''}>{filledContent}</pre>
              </div>
              <div className="detail-variable-actions">
                {canTryPrompt(prompt) && (
                  <Link
                    to={`/prompts/${prompt.id}/run`}
                    state={trialState}
                    className="detail-secondary-cta"
                    onClick={(event) => {
                      if (!userEmail) {
                        event.preventDefault();
                        setIsLoginModalOpen(true);
                      }
                    }}
                  >
                    将填写内容带入试用
                  </Link>
                )}
              </div>
            </section>
          )}

          {/* ── Tags ───────────────────────────────────────── */}
          {prompt.tagNames && prompt.tagNames.length > 0 && (
            <div className="detail-tags">
              {prompt.tagNames.map((tag, idx) => (
                <span key={`tag-${idx}`} className="detail-tag">
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* ── Meta row ───────────────────────────────────── */}
          <div className="detail-meta">
            {prompt.category && (
              <span className="detail-meta-item">
                <span className="meta-icon"><RiIcon icon="ri:folder-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /></span>
                {categoryMeta.label}
              </span>
            )}
            {prompt.language && (
              <span className="detail-meta-item">
                <span className="meta-icon"><RiIcon icon="ri:earth-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /></span>
                {prompt.language}
              </span>
            )}
            {prompt.updatedAt && (
              <span className="detail-meta-item">
                <span className="meta-icon"><RiIcon icon="ri:calendar-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /></span>
                更新于 {new Date(prompt.updatedAt).toLocaleDateString()}
              </span>
            )}
            {prompt.usageCount !== undefined && prompt.usageCount > 0 && (
              <span className="detail-meta-item">
                <span className="meta-icon"><RiIcon icon="ri:bar-chart-box-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /></span>
                使用 {prompt.usageCount} 次
              </span>
            )}
          </div>
        </div>

        {/* ── Prompt Content ───────────────────────────────── */}
        <div className="detail-section">
          <div className="detail-section-header">
            <h2 className="detail-section-title">指令正文</h2>
          </div>
          <div className={`detail-content-block ${isLongPrompt && !isLongPromptExpanded ? 'is-collapsed' : ''}`}>
            <pre className="detail-content-text">{filledContent}</pre>
          </div>
          {isLongPrompt && (
            <button
              type="button"
              className="detail-expand-btn"
              aria-expanded={isLongPromptExpanded}
              onClick={() => setIsLongPromptExpanded(open => !open)}
            >
              {isLongPromptExpanded ? '收起指令正文' : '展开完整指令正文'}
            </button>
          )}

        </div>

        {/* ── Sample Output ────────────────────────────────── */}
        <div className="detail-section">
          <div className="detail-section-header">
            <h2 className="detail-section-title">示例输出</h2>
          </div>
          {prompt.sampleOutput ? (
            <div className="detail-sample-output">
              <div className="detail-sample-label">
                以下是一次示例回复
              </div>
              <div className="detail-sample-text">
                <PromptMarkdown>{prompt.sampleOutput}</PromptMarkdown>
              </div>
            </div>
          ) : (
            <div className="detail-sample-placeholder">
              <div className="detail-sample-placeholder-icon">
                <RiIcon icon="ri:lightbulb-line" width={ICON_SIZE.xxl} height={ICON_SIZE.xxl} />
              </div>
              <p className="detail-sample-placeholder-text">
                暂无示例输出。可以复制上方指令，到你常用的 AI 助手中试用。
              </p>
            </div>
          )}
        </div>
        </article>
      </main>
      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onSuccess={() => navigate(`/prompts/${prompt.id}/run`, { state: trialState })}
        title="登录后开始试用"
        description="登录后即可试用这条指令。"
      />
      {canTryPrompt(prompt) && (
        <div className="detail-sticky-actions" hidden={!showStickyTrial || isMenuOpen}>
          <Link
            to={`/prompts/${prompt.id}/run`}
            state={trialState}
            className="detail-sticky-trial"
            onClick={(e) => {
              if (!userEmail) {
                e.preventDefault();
                setIsLoginModalOpen(true);
              }
            }}
          >
            {hasAnyVariableValue ? '用已填內容試用' : '填寫文字並試用'}
          </Link>
        </div>
      )}
    </div>
  );
}

function splitPromptSummary(summary: string): { core: string; variableGuide: string } {
  const boundary = summary.search(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?Before you start\b/i);
  if (boundary < 0) return { core: summary.trim(), variableGuide: '' };

  const before = summary.slice(0, boundary).trim();
  const guide = summary.slice(boundary).replace(/^\s*\n/, '').trim();
  return { core: before, variableGuide: guide };
}
