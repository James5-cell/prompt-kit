import { canTryPrompt } from '../utils/promptUsage';
import {
  extractPromptVariableTokens,
  fillPromptVariables,
  getPromptUsagePlan,
} from '../utils/promptDisplay';
import { getPromptCategoryMeta } from '../config/categoryMeta';
import { resolveReturnTo } from '../utils/returnTo';
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from 'react';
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
  const trialActionRef = useRef<HTMLAnchorElement | HTMLButtonElement>(null);
  const variableFillerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLPreElement>(null);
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

  function focusPromptContent() {
    const node = contentRef.current;
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.focus({ preventScroll: true });
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(node);
    selection?.removeAllRanges();
    selection?.addRange(range);
  }

  const content = prompt?.content ?? '';
  const promptVariables = useMemo(() => extractPromptVariableTokens(content), [content]);
  const filledContent = useMemo(() => fillPromptVariables(content, variableValues), [content, variableValues]);
  const summary = prompt?.summary ?? '';
  const summaryParts = useMemo(
    () => splitPromptSummary(summary, prompt?.title ?? ''),
    [prompt?.title, summary],
  );

  // ── Loading state ──────────────────────────────────────────
  if (isLoading || (prompt !== null && prompt.id !== id)) {
    return <div className="detail-loading" role="status">正在讀取指令…</div>;
  }

  if (loadError) {
    return <div className="detail-not-found" role="alert"><h2>讀取失敗</h2><p>請檢查網路連線，然後重試。</p><button className="detail-not-found-link" onClick={() => setSubscriptionKey(key => key + 1)}>重新讀取</button><Link to={returnTo} className="detail-not-found-link">返回指令庫</Link></div>;
  }

  // ── Not found or not published ─────────────────────────────
  if (notFound || !prompt) {
    return (
      <div className="detail-not-found">
        <div className="detail-not-found-icon">
          <RiIcon icon="ri:search-eye-line" width={ICON_SIZE.xxl} height={ICON_SIZE.xxl} style={{ opacity: 0.5 }} />
        </div>
        <h2>指令暫不可用</h2>
        <p>這條指令不存在，或尚未公開發布。</p>
        <Link to={returnTo} className="detail-not-found-link">
          ← 返回指令庫
        </Link>
      </div>
    );
  }

  const usagePlan = getPromptUsagePlan(prompt);
  const categoryMeta = getPromptCategoryMeta(prompt.category);
  const filledVariableCount = promptVariables.filter(variable => variableValues[variable.token]?.trim()).length;
  const hasAnyVariableValue = filledVariableCount > 0;
  const remainingVariableCount = promptVariables.length - filledVariableCount;
  const variablesReady = promptVariables.length === 0 || remainingVariableCount === 0;
  const trialState = { returnTo, prefillText: variableValues['{{input}}'] || '', templateVariables: Object.fromEntries(Object.entries(variableValues).filter(([key, value]) => key !== '{{input}}' && value.trim())) };
  const isLongPrompt = prompt.content.length > 1800 || prompt.content.split('\n').length > 32;
  const copyActionLabel = promptVariables.length === 0
    ? '複製指令'
    : variablesReady
      ? '複製成品指令'
      : hasAnyVariableValue
        ? '複製目前內容'
        : '複製模板';
  const copyActionLabelMobile = promptVariables.length === 0
    ? '複製指令'
    : variablesReady
      ? '複製成品'
      : hasAnyVariableValue
        ? '複製目前'
        : '複製模板';
  const trialCtaLabel = promptVariables.length === 0
    ? usagePlan.needsText ? '填寫文字並試用' : '開始線上試用'
    : variablesReady
      ? '用已填內容試用'
      : hasAnyVariableValue
        ? `繼續填寫 ${filledVariableCount}/${promptVariables.length}`
        : `填寫 ${remainingVariableCount} 個變數`;

  function focusVariableFields() {
    const section = variableFillerRef.current;
    if (!section) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    section.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'center',
    });
    const inputs = Array.from(section.querySelectorAll<HTMLInputElement>('input'));
    const firstEmptyInput = inputs.find(input => !input.value.trim()) ?? inputs[0];
    firstEmptyInput?.focus({ preventScroll: true });
  }

  function handleTrialEntry(event: ReactMouseEvent<HTMLAnchorElement>) {
    if (!variablesReady) {
      event.preventDefault();
      focusVariableFields();
      return;
    }
    if (!userEmail) {
      event.preventDefault();
      setIsLoginModalOpen(true);
    }
  }

  // ── Render published prompt ────────────────────────────────
  return (
    <div className="prompt-detail">
      <p className="sr-only" role="status" aria-atomic="true">{copied ? '已複製指令。' : ''}</p>
      {copyError && (
        <div role="alert" className="detail-copy-error">
          <span>複製失敗，請手動選取指令正文。</span>
          <button type="button" onClick={focusPromptContent}>選取正文</button>
        </div>
      )}
      <SEOHead
        title={prompt.title}
        description={prompt.summary || '查看這條公開指令的使用方式、輸入要求和示例。'}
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
              'description': prompt.summary || '查看這條公開指令的使用方式、輸入要求和示例。',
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
        <Link to={returnTo} className="detail-back-btn" aria-label="返回指令庫">
          <span className="back-icon">
            <RiIcon icon="ri:arrow-left-s-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
          </span>
          <span className="back-btn-desktop">返回指令庫</span>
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
              </span> 編輯
            </Link>
          )}
          {trialAvailable && (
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
              </span> 線上試用
            </Link>
          )}
          <button
            className={`detail-copy-btn ${copied ? 'copied' : ''} ${trialAvailable ? 'detail-copy-btn-secondary' : ''}`}
            onClick={handleCopy}
            aria-label={copied ? '已複製指令' : copyActionLabel}
          >
            {copied
              ? <><RiIcon icon="ri:checkbox-circle-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /> 已複製</>
              : <><span className="btn-dual-icon">
                  <RiIcon icon="ri:clipboard-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                  <RiIcon icon="ri:clipboard-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                </span> {copyActionLabel}</>}
          </button>
        </div>

        {/* Mobile Topbar Actions */}
        <div className="detail-topbar-actions mobile-only">
          <button
            className={`detail-copy-btn ${copied ? 'copied' : ''} ${trialAvailable ? 'detail-copy-btn-secondary' : ''}`}
            onClick={handleCopy}
            aria-label={copied ? '已複製指令' : copyActionLabel}
          >
            {copied
              ? <RiIcon icon="ri:checkbox-circle-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
              : <span className="btn-dual-icon">
                  <RiIcon icon="ri:clipboard-line" className="icon-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                  <RiIcon icon="ri:clipboard-fill" className="icon-fill" width={ICON_SIZE.sm} height={ICON_SIZE.sm} />
                </span>}
            <span className="mobile-btn-label">
              {copied ? '已複製' : copyActionLabelMobile}
            </span>
          </button>
          
          {(isAdmin || trialAvailable) && <div className="mobile-dropdown-wrapper" onBlur={event => {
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
                      </span> 編輯指令
                    </Link>
                  )}
                  {trialAvailable && (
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
                      </span> 線上試用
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

          {summaryParts.benefits.length > 0 && (
            <div className="detail-summary-benefits">
              <h2>{summaryParts.benefitsTitle}</h2>
              <ul>
                {summaryParts.benefits.map(benefit => (
                  <li key={benefit}>
                    <PromptMarkdown>{benefit}</PromptMarkdown>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* ── Tags ───────────────────────────────────────── */}
          {prompt.tagNames && prompt.tagNames.length > 0 && (
            <div className="detail-tags" aria-label="指令標籤">
              {prompt.tagNames.map(tag => (
                <Link
                  key={tag}
                  to={`/prompts?tags=${encodeURIComponent(tag)}`}
                  className="detail-tag"
                  aria-label={`查看「${tag}」標籤的指令`}
                >
                  {tag}
                </Link>
              ))}
            </div>
          )}

          {/* ── Meta row ───────────────────────────────────── */}
          <div className="detail-meta">
            {prompt.category && (
              <Link
                to={`/prompts?category=${encodeURIComponent(prompt.category)}`}
                className="detail-meta-item detail-meta-link"
              >
                <span className="meta-icon"><RiIcon icon="ri:folder-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /></span>
                {categoryMeta.label}
              </Link>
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
                更新於 {new Date(prompt.updatedAt).toLocaleDateString()}
              </span>
            )}
            {prompt.usageCount !== undefined && prompt.usageCount > 0 && (
              <span className="detail-meta-item">
                <span className="meta-icon"><RiIcon icon="ri:bar-chart-box-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} /></span>
                使用 {prompt.usageCount} 次
              </span>
            )}
          </div>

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
                  <strong>變數替換與填寫示例</strong>
                  <small>查看原文中的占位符用法</small>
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
          {trialAvailable && (
            <div className="detail-use-guide">
              <div className="detail-use-copy">
                <h2>{usagePlan.title}</h2>
                <p>{usagePlan.summary}</p>
              </div>
              <div className="detail-primary-cta">
                {variablesReady ? (
                  <Link
                    ref={node => { trialActionRef.current = node; }}
                    to={`/prompts/${prompt.id}/run`}
                    state={trialState}
                    className="detail-primary-action"
                    onClick={handleTrialEntry}
                  >
                    {trialCtaLabel}
                  </Link>
                ) : (
                  <button
                    ref={node => { trialActionRef.current = node; }}
                    type="button"
                    className="detail-primary-action"
                    onClick={focusVariableFields}
                  >
                    {trialCtaLabel}
                  </button>
                )}
              </div>
              {usagePlan.needsPreparation && (
                <div className="detail-use-requirements">
                  {usagePlan.hasVariables && (
                    <p>
                      <strong>{variablesReady ? '已填變數：' : '待填變數：'}</strong>
                      {usagePlan.variables.slice(0, 6).map(variable => <code key={variable}>{variable}</code>)}
                      {usagePlan.variables.length > 6 && <span>等 {usagePlan.variables.length} 項</span>}
                    </p>
                  )}
                  {(usagePlan.needsText || prompt.inputHint) && (
                    <p><strong>{usagePlan.needsText ? '需要文字：' : '輸入要求：'}</strong>{prompt.inputHint || '補充要處理的正文。'}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {promptVariables.length > 0 && (
            <section
              ref={variableFillerRef}
              className="detail-variable-filler"
              aria-labelledby="variable-filler-title"
            >
              <div className="detail-variable-filler-head">
                <div>
                  <h2 id="variable-filler-title">填寫變數</h2>
                </div>
                <span
                  className={`detail-variable-progress ${variablesReady ? 'is-ready' : ''}`}
                  aria-live="polite"
                >
                  {variablesReady
                    ? '已準備完成'
                    : `已填寫 ${filledVariableCount}/${promptVariables.length}`}
                </span>
              </div>
              <p className="detail-variable-filler-desc">
                填寫後會即時替換下方預覽與複製內容。變數填完後，操作會切換為「複製成品指令」。
              </p>
              <div className="detail-variable-fields">
                {promptVariables.map(variable => (
                  <label key={variable.token} className="detail-variable-field">
                    <span>
                      <strong>{variable.name}</strong>
                    </span>
                    <input
                      type="text"
                      value={variableValues[variable.token] ?? ''}
                      placeholder="輸入替換內容"
                      aria-label={`填寫變數 ${variable.name}`}
                      aria-required="true"
                      autoComplete="off"
                      onChange={(event) => {
                        const value = event.target.value;
                        setVariableValues(current => ({ ...current, [variable.token]: value }));
                      }}
                    />
                  </label>
                ))}
              </div>
              <div className="detail-variable-preview">
                <div className="detail-variable-preview-head">
                  <span>即時預覽</span>
                  <div className="detail-variable-preview-actions">
                    <button type="button" aria-expanded={isPreviewExpanded} onClick={() => setIsPreviewExpanded(value => !value)}>
                      {isPreviewExpanded ? '收起預覽' : '展開預覽'}
                    </button>
                    {hasAnyVariableValue && (
                      <button
                        type="button"
                        onClick={() => setVariableValues({})}
                      >
                        清空填寫
                      </button>
                    )}
                  </div>
                </div>
                <pre className={isPreviewExpanded ? 'is-expanded' : ''}>{filledContent}</pre>
              </div>
            </section>
          )}
        </div>

        {/* ── Prompt Content ───────────────────────────────── */}
        <div className="detail-section">
          <div className="detail-section-header">
            <h2 className="detail-section-title">指令正文</h2>
          </div>
          <div className={`detail-content-block ${isLongPrompt && !isLongPromptExpanded ? 'is-collapsed' : ''}`}>
            <pre ref={contentRef} tabIndex={-1} className="detail-content-text">{filledContent}</pre>
          </div>
          {isLongPrompt && (
            <button
              type="button"
              className="detail-expand-btn"
              aria-expanded={isLongPromptExpanded}
              onClick={() => setIsLongPromptExpanded(open => !open)}
            >
              {isLongPromptExpanded ? '收起指令正文' : '展開完整指令正文'}
            </button>
          )}

        </div>

        {/* ── Sample Output ────────────────────────────────── */}
        <div className="detail-section">
          <div className="detail-section-header">
            <h2 className="detail-section-title">示例輸出</h2>
          </div>
          {prompt.sampleOutput ? (
            <div className="detail-sample-output">
              <div className="detail-sample-label">
                以下是一次示例回覆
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
                暫無示例輸出。可以複製上方指令，到你常用的 AI 助手中試用。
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
        title="登入後開始試用"
        description="登入後即可試用這條指令。"
      />
      {trialAvailable && (
        <div className="detail-sticky-actions" hidden={!showStickyTrial || isMenuOpen}>
          {variablesReady ? (
            <Link
              to={`/prompts/${prompt.id}/run`}
              state={trialState}
              className="detail-sticky-trial"
              onClick={handleTrialEntry}
            >
              {trialCtaLabel}
            </Link>
          ) : (
            <button
              type="button"
              className="detail-sticky-trial"
              onClick={focusVariableFields}
            >
              {trialCtaLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface PromptSummaryParts {
  core: string;
  benefitsTitle: string;
  benefits: string[];
  variableGuide: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function stripRepeatedTitle(value: string, title: string): string {
  const cleanTitle = title.trim();
  if (!cleanTitle) return value.trim();
  const repeatedTitle = new RegExp(
    `^\\s*(?:#{1,6}\\s*)?(?:\\*\\*)?${escapeRegExp(cleanTitle)}(?:\\*\\*)?\\s*(?:[:：—–-]\\s*)?`,
    'i',
  );
  return value.replace(repeatedTitle, '').trim();
}

function splitPromptSummary(summary: string, title: string): PromptSummaryParts {
  const boundary = summary.search(/(?:^|\n)\s*(?:#{1,6}\s*)?(?:\*\*)?Before you start\b/i);
  const coreSource = boundary < 0 ? summary : summary.slice(0, boundary);
  const variableGuide = boundary < 0
    ? ''
    : summary.slice(boundary).replace(/^\s*\n/, '').trim();
  const benefitsMatch = coreSource.match(
    /(?:^|\n+)\s*(?:\*\*)?((?:這個|这个)\s*Prompt\s*(?:會|会)|What this prompt does)(?:\*\*)?\s*[:：]\s*/i,
  );

  if (!benefitsMatch || benefitsMatch.index === undefined) {
    return {
      core: stripRepeatedTitle(coreSource, title),
      benefitsTitle: '',
      benefits: [],
      variableGuide,
    };
  }

  const benefitsSource = coreSource.slice(benefitsMatch.index + benefitsMatch[0].length);
  const benefits = benefitsSource
    .split(/\n+/)
    .map(item => item.replace(/^\s*(?:[-*+]|\d+\.)\s+/, '').trim())
    .filter(Boolean);

  if (benefits.length < 2) {
    return {
      core: stripRepeatedTitle(coreSource, title),
      benefitsTitle: '',
      benefits: [],
      variableGuide,
    };
  }

  return {
    core: stripRepeatedTitle(coreSource.slice(0, benefitsMatch.index), title),
    benefitsTitle: benefitsMatch[1],
    benefits,
    variableGuide,
  };
}
