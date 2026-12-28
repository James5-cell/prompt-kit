import breakpoints from '../design/breakpoints.json';
import { ICON_SIZE } from '../config/iconSizes';
import { promptSearchScore } from '../utils/promptSearch';
import { canTryPrompt, getUsageMode, USAGE_LABELS } from '../utils/promptUsage';
import { getPromptSummary } from '../utils/promptDisplay';
import { buildReturnTo } from '../utils/returnTo';
import { isPublicPrompt } from '../utils/promptVisibility';
import {
  getPromptCategoryMeta,
  isSamePromptCategory,
} from '../config/categoryMeta';
import { useEffect, useState, useMemo } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon as RiIcon } from '@iconify/react';
import { 
  Eye, 
  Copy as CopyIcon, 
  Plus, 
  Zap, 
  Check, 
  Star, 
  Trash2, 
  Search, 
  ChevronDown, 
  X,
  BookOpen,
  SlidersHorizontal,
  CheckCircle2,
  FilePenLine,
  LockKeyhole,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react';
import { type Prompt, type Tag } from '../types';
import { promptService } from '../services/promptService';
import { tagService } from '../services/tagService';
import { useAuth } from '../auth/AuthContext';
import LoginModal from '../components/LoginModal';
import { motion } from 'framer-motion';
import SEOHead from '../components/SEOHead';
import './PromptList.css';

const TAG_SHOW_LIMIT = 7;

type AdminPromptState = 'published' | 'draft' | 'private';

const ADMIN_STATUS_ORDER: AdminPromptState[] = ['published', 'draft', 'private'];

const ADMIN_STATUS_VALUES: Record<
  AdminPromptState,
  Pick<Prompt, 'status' | 'visibility' | 'isDeleted'>
> = {
  published: {
    status: 'published',
    visibility: 'public',
    isDeleted: false,
  },
  draft: {
    status: 'draft',
    visibility: 'public',
    isDeleted: false,
  },
  private: {
    status: 'private',
    visibility: 'private',
    isDeleted: false,
  },
};

const ADMIN_STATUS_META: Record<
  AdminPromptState,
  { label: string; description: string; icon: LucideIcon }
> = {
  published: {
    label: '已發佈',
    description: '目前會出現在公開指令庫',
    icon: CheckCircle2,
  },
  draft: {
    label: '草稿',
    description: '尚未發佈，目前不會出現在公開指令庫',
    icon: FilePenLine,
  },
  private: {
    label: '私有',
    description: '僅管理員可見',
    icon: LockKeyhole,
  },
};

function getAdminPromptState(prompt: Prompt): AdminPromptState {
  if (prompt.status === 'private' || prompt.visibility === 'private' || prompt.visibility === 'team') return 'private';
  if (isPublicPrompt(prompt)) return 'published';
  return 'draft';
}

function getAdminPromptStatusMeta(prompt: Prompt) {
  const state = getAdminPromptState(prompt);
  return {
    state,
    ...ADMIN_STATUS_META[state],
  };
}

function isAdminLibraryPrompt(prompt: Prompt): boolean {
  return prompt.isDeleted !== true && prompt.status !== 'archived';
}

function isAdminPromptState(value: string | null): value is AdminPromptState {
  return value !== null && ADMIN_STATUS_ORDER.includes(value as AdminPromptState);
}

export default function PromptList() {
  const navigate = useNavigate();
  const location = useLocation();
  // Preserve q / category / tags / usage so detail-page "back" restores filters.
  const returnTo = useMemo(
    () => buildReturnTo(location.pathname, location.search),
    [location.pathname, location.search],
  );
  const [pendingTrialId, setPendingTrialId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [subscriptionAttempt, setSubscriptionAttempt] = useState(0);
  const { isAdmin, user, userEmail } = useAuth();
  const currentUserUid = user?.uid ?? null;
  const adminSubscriptionUid = isAdmin ? currentUserUid : null;

  const [prompts, setPrompts]               = useState<Prompt[]>([]);
  const [adminDataUid, setAdminDataUid]     = useState<string | null>(null);
  const [allTags, setAllTags]               = useState<Tag[]>([]);       // for color metadata only
  const [searchParams, setSearchParams]     = useSearchParams();
  const searchQuery = searchParams.get('q') || '';
  const selectedUsage = searchParams.get('usage') || 'all';
  const updateSearchParams = (mutate: (next: URLSearchParams) => void) => {
    setSearchParams(current => {
      const next = new URLSearchParams(current);
      mutate(next);
      return next;
    }, { replace: true, preventScrollReset: true });
  };
  const adminStatusParam = searchParams.get('status');
  const selectedAdminStatus: AdminPromptState | 'all' = isAdminPromptState(adminStatusParam)
    ? adminStatusParam
    : 'all';
  const setSearchQuery = (query: string) => {
    updateSearchParams(next => {
      if (query) next.set('q', query); else next.delete('q');
    });
  };
  const setSelectedUsage = (mode: string) => {
    updateSearchParams(next => {
      if (mode === 'all') next.delete('usage'); else next.set('usage', mode);
    });
  };
  const setSelectedAdminStatus = (status: AdminPromptState | 'all') => {
    updateSearchParams(next => {
      if (status === 'all') next.delete('status'); else next.set('status', status);
    });
  };

  const selectedCategory = searchParams.get('category');
  const activeTagNames = useMemo(() => {
    const param = searchParams.get('tags');
    return param ? param.split(',').map(t => t.trim()).filter(Boolean) : [];
  }, [searchParams]);

  const updateFilters = (newCat: string | null, newTags: string[]) => {
    updateSearchParams(next => {
      if (newCat) {
        next.set('category', newCat);
      } else {
        next.delete('category');
      }
      if (newTags.length > 0) {
        next.set('tags', newTags.join(','));
      } else {
        next.delete('tags');
      }
    });
  };

  const toggleTagName = (tagName: string) => {
    const nextTags = activeTagNames.includes(tagName)
      ? activeTagNames.filter(n => n !== tagName)
      : [...activeTagNames, tagName];
    updateFilters(selectedCategory, nextTags);
  };

  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [showAllTags, setShowAllTags]       = useState(false);

  // Filter panel is collapsible on mobile (collapsed by default) and always
  // expanded on desktop. Track the breakpoint so ARIA state stays accurate.
  const [filtersOpen, setFiltersOpen]         = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(
    () => typeof window !== 'undefined' && window.matchMedia(`(width < ${breakpoints.s}px)`).matches
  );

  useEffect(() => {
    const mq = window.matchMedia(`(width < ${breakpoints.s}px)`);
    const applyViewport = () => setIsMobileViewport(mq.matches);
    applyViewport();
    mq.addEventListener('change', applyViewport);
    return () => mq.removeEventListener('change', applyViewport);
  }, []);

  // UI micro-state
  const [copiedId, setCopiedId]     = useState<string | null>(null);
  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [statusFeedback, setStatusFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [openStatusMenuId, setOpenStatusMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (statusFeedback?.kind !== 'success') return;
    const timeoutId = window.setTimeout(() => setStatusFeedback(null), 4000);
    return () => window.clearTimeout(timeoutId);
  }, [statusFeedback]);

  useEffect(() => {
    if (!openStatusMenuId) return;

    const closeOnOutsideClick = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest('.admin-status-control-shell')) return;
      setOpenStatusMenuId(null);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpenStatusMenuId(null);
      document.getElementById(`status-trigger-${openStatusMenuId}`)?.focus();
    };

    document.addEventListener('pointerdown', closeOnOutsideClick);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('pointerdown', closeOnOutsideClick);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [openStatusMenuId]);

  // ── Real-time subscriptions ───────────────────────────────
  useEffect(() => {
    let isActive = true;
    const subscriptionUid = adminSubscriptionUid;
    setPrompts([]);
    setAdminDataUid(null);
    setIsLoading(true);
    setLoadError('');

    const unsubscribe = promptService.subscribeToPrompts((updated) => {
      if (!isActive) return;
      setPrompts(updated);
      setAdminDataUid(isAdmin ? subscriptionUid : null);
      setIsLoading(false);
      setLoadError('');
    }, () => {
      if (!isActive) return;
      setAdminDataUid(isAdmin ? subscriptionUid : null);
      setIsLoading(false);
      setLoadError('無法連線到指令庫，請檢查網路後重新載入。');
    }, isAdmin ? 'admin' : 'public');

    return () => {
      isActive = false;
      if (unsubscribe) unsubscribe();
    };
  }, [isAdmin, adminSubscriptionUid, subscriptionAttempt]);

  useEffect(() => {
    const unsubscribeTags = tagService.subscribeToTags((tags) => {
      setAllTags(tags.filter(t => t.isActive));
    });
    return () => {
      if (unsubscribeTags) unsubscribeTags();
    };
  }, []);

  const isAdminScopePending = isAdmin && (
    !currentUserUid || adminDataUid !== currentUserUid
  );
  const availablePrompts = useMemo(
    () => (isAdminScopePending ? [] : prompts.filter(isAdminLibraryPrompt)),
    [isAdminScopePending, prompts],
  );

  const adminStatusCounts = useMemo(() => {
    const counts: Record<AdminPromptState | 'all', number> = {
      all: availablePrompts.length,
      published: 0,
      draft: 0,
      private: 0,
    };

    if (isAdmin) {
      availablePrompts.forEach(prompt => {
        counts[getAdminPromptState(prompt)] += 1;
      });
    }

    return counts;
  }, [availablePrompts, isAdmin]);

  // ── Filtered prompts (derived via useMemo — always up-to-date) ─
  const filteredPrompts = useMemo(() => {
    let result = [...availablePrompts];

    // Visibility: non-admins only see published prompts
    if (!isAdmin) {
      result = result.filter(isPublicPrompt);
    } else if (selectedAdminStatus !== 'all') {
      result = result.filter(p => getAdminPromptState(p) === selectedAdminStatus);
    }

    if (selectedUsage !== 'all') result = result.filter(p => getUsageMode(p) === selectedUsage);

    // URL values stay unchanged; shared metadata handles case and aliases.
    if (selectedCategory) {
      result = result.filter(p => isSamePromptCategory(p.category, selectedCategory));
    }

    // Tag filter — OR logic, case-insensitive
    if (activeTagNames.length > 0) {
      result = result.filter(p => {
        const promptTagNorm = (p.tagNames || []).map(t => t.trim().toLowerCase());
        const nameMatch = activeTagNames.some(tn => promptTagNorm.includes(tn.toLowerCase()));
        if (nameMatch) return true;
        const idMatch = activeTagNames.some(tn => {
          const tagObj = allTags.find(t => t.name.trim().toLowerCase() === tn.toLowerCase());
          return tagObj && (p.tagIds || []).includes(tagObj.id);
        });
        return idMatch;
      });
    }

    // Score each remaining record once, then reuse it for filtering and sorting.
    const scoredResults = result
      .map(prompt => ({ prompt, score: promptSearchScore(prompt, searchQuery) }))
      .filter(({ score }) => score > 0);

    scoredResults.sort((a, b) => {
      if (searchQuery.trim() && a.score !== b.score) return b.score - a.score;
      if (a.prompt.favorite && !b.prompt.favorite) return -1;
      if (!a.prompt.favorite && b.prompt.favorite) return 1;
      return b.prompt.createdAt - a.prompt.createdAt;
    });

    return scoredResults.map(({ prompt }) => prompt);
  }, [availablePrompts, searchQuery, activeTagNames, selectedCategory, selectedAdminStatus, selectedUsage, isAdmin, allTags]);

  // ── Actions ────────────────────────────────────────────────
  async function deletePrompt(id: string) {
    if (!isAdmin) { alert('需要管理員權限才能刪除指令。'); return; }
    if (confirm('確定要刪除這條指令嗎？')) {
      try { await promptService.deletePrompt(id); }
      catch { alert('刪除失敗，請檢查網路後重試。'); }
    }
  }

  async function copyPrompt(prompt: Prompt) {
    try {
      await navigator.clipboard.writeText(prompt.content);
      setCopiedId(prompt.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch { alert('複製失敗，請開啟詳情後手動複製。'); }
  }

  async function toggleFavorite(prompt: Prompt) {
    try {
      await promptService.toggleFavorite(prompt.id);
    } catch (error) {
      console.error('[Favorite] Operation failed:', error);
      alert('操作失敗，請檢查網路後重試。');
    }
  }

  async function updatePromptState(prompt: Prompt, nextState: AdminPromptState) {
    const currentState = getAdminPromptState(prompt);
    if (!isAdmin || updatingStatusId || currentState === nextState) return;

    const nextMeta = ADMIN_STATUS_META[nextState];
    setOpenStatusMenuId(null);
    setUpdatingStatusId(prompt.id);
    setStatusFeedback(null);

    try {
      const updated = await promptService.updatePrompt(
        prompt.id,
        ADMIN_STATUS_VALUES[nextState],
        prompt.updatedAt,
      );
      if (getAdminPromptState(updated) !== nextState) {
        throw new Error('狀態沒有真正更新，請重新載入後再試。');
      }
      setPrompts(current => current.map(item => item.id === prompt.id ? updated : item));
      setStatusFeedback({
        kind: 'success',
        message: `「${prompt.title}」已切換為${nextMeta.label}。`,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatusFeedback({
        kind: 'error',
        message: `「${prompt.title}」切換失敗：${message}`,
      });
    } finally {
      setUpdatingStatusId(null);
    }
  }

  // ── Derived / computed values ──────────────────────────────
  const uniqueCategories = Array.from(
    new Set(availablePrompts.filter(p => isAdmin || isPublicPrompt(p)).map(p => p.category).filter(Boolean))
  ) as string[];

  // Prompts eligible for tag aggregation (respects category + status filter)
  const promptsForTags = availablePrompts.filter(p => {
    if (!isAdmin && !isPublicPrompt(p)) return false;
    if (isAdmin && selectedAdminStatus !== 'all') {
      if (getAdminPromptState(p) !== selectedAdminStatus) return false;
    }
    if (selectedCategory) {
      if (!isSamePromptCategory(p.category, selectedCategory)) return false;
    }
    return true;
  });

  // ── Dual-source tag aggregation ────────────────────────────
  // Primary: tagService objects cross-referenced with prompt tagIds
  const availableTagIdSet = new Set(promptsForTags.flatMap(p => p.tagIds || []));
  const tagServiceOptions = allTags
    .filter(tag => availableTagIdSet.has(tag.id))
    .map(tag => ({
      name:  tag.name,
      count: promptsForTags.filter(p => (p.tagIds || []).includes(tag.id)).length,
      color: tag.color,
    }))
    .sort((a, b) => b.count - a.count);

  // Fallback: aggregate directly from tagNames strings on prompts
  const tagNameFreqMap: Record<string, number> = {};
  promptsForTags.forEach(p => {
    (p.tagNames || []).forEach(name => {
      const key = name.trim();
      if (key) tagNameFreqMap[key] = (tagNameFreqMap[key] || 0) + 1;
    });
  });
  const tagNameOptions = Object.entries(tagNameFreqMap)
    .map(([name, count]) => ({ name, count, color: undefined as string | undefined }))
    .sort((a, b) => b.count - a.count);

  // Use tagService data when available; else fall back to tagName aggregation
  const allAggregatedTags = tagServiceOptions.length > 0 ? tagServiceOptions : tagNameOptions;

  const visibleTagOptions = showAllTags
    ? allAggregatedTags
    : allAggregatedTags.slice(0, TAG_SHOW_LIMIT);
  const hiddenTagCount = allAggregatedTags.length - TAG_SHOW_LIMIT;

  const isFilterActive = !!(
    searchQuery
    || activeTagNames.length > 0
    || selectedCategory
    || selectedUsage !== 'all'
    || selectedAdminStatus !== 'all'
  );

  // Number of active filter conditions (search / category / each tag / usage).
  const activeFilterCount =
    (searchQuery ? 1 : 0) +
    (selectedCategory ? 1 : 0) +
    activeTagNames.length +
    (selectedUsage !== 'all' ? 1 : 0) +
    (selectedAdminStatus !== 'all' ? 1 : 0);

  // Compact human-readable summary of the selected conditions.
  const filtersExpanded = !isMobileViewport || filtersOpen;

  // Clears every URL-backed condition (q / category / tags / usage).
  const clearFilters = () => setSearchParams(new URLSearchParams(), { replace: true, preventScrollReset: true });

  const removeSearch = () => setSearchQuery('');
  const removeCategory = () => {
    updateSearchParams(next => next.delete('category'));
  };
  const removeUsage = () => {
    updateSearchParams(next => next.delete('usage'));
  };
  const removeAdminStatus = () => {
    updateSearchParams(next => next.delete('status'));
  };
  const removeTag = (tagName: string) => {
    updateFilters(selectedCategory, activeTagNames.filter(name => name !== tagName));
  };

  // ── Render ─────────────────────────────────────────────────
  return (
    <div className="prompt-list-page animate-fade-in">
      <SEOHead
        title="Public Prompt Library — Prompt Kit"
        description="Explore, search, filter, and execute high-quality, production-tested AI prompt templates for ChatGPT, Claude, Gemini, and LLM workflows."
        keywords="Prompt Library, AI Prompts, 提示詞庫, ChatGPT Prompts, Claude Prompts, Gemini Prompts, Prompt Engineering"
        canonical="https://www.205011.xyz/prompts"
        ogImage="https://www.205011.xyz/og-image.png"
        jsonLd={{
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'CollectionPage',
              '@id': 'https://www.205011.xyz/prompts#collectionpage',
              'url': 'https://www.205011.xyz/prompts',
              'name': 'Public Prompt Library — Prompt Kit',
              'description': 'Browsable catalog of production-tested AI prompts for ChatGPT, Claude, Gemini, and LLM workflows.',
              'isPartOf': { '@id': 'https://www.205011.xyz/#website' }
            },
            {
              '@type': 'BreadcrumbList',
              '@id': 'https://www.205011.xyz/prompts#breadcrumb',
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
                }
              ]
            }
          ]
        }}
      />

      {/* ── Row 1: Title + admin-only Action Buttons ───────────── */}
      <div className="page-header">
        <div>
          <h1>{isAdmin ? '指令管理' : '全部指令'}</h1>
          <p className="page-subheader">
            {isAdmin
              ? '查看發佈狀態，管理已發佈、草稿與私有指令。'
              : '找到適合的指令，直接試用或複製使用。'}
          </p>
        </div>
        {isAdmin ? (
          <div className="header-actions">
            <Link to="/prompts/new" className="btn-primary">
              <Plus size={ICON_SIZE.sm} style={{ marginRight: "var(--space-050)" }} /> 新增指令
            </Link>
          </div>
        ) : null}
      </div>

      {/* ── Row 2: Compact search + result count ───────────────── */}
      <div className="library-toolbar">
        <div className="search-bar-container">
          <div className="search-input-wrapper">
            <Search size={ICON_SIZE.md} className="search-icon" />
            <input
              id="library-search"
              type="text"
              aria-label="搜尋指令"
              placeholder="搜尋名稱、標籤或用途…"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="search-input"
            />
          </div>
        </div>
        <span className="library-result-count" role="status" aria-atomic="true">
          {isLoading || isAdminScopePending ? '正在載入…' : loadError ? '' : `${filteredPrompts.length} 條指令`}
        </span>
      </div>

      {isAdmin ? (
        <div className="admin-status-filter" role="group" aria-label="依發佈狀態篩選">
          <button
            type="button"
            className="admin-status-option"
            data-status="all"
            aria-pressed={selectedAdminStatus === 'all'}
            aria-label={`顯示全部指令，共 ${adminStatusCounts.all} 條`}
            onClick={() => setSelectedAdminStatus('all')}
          >
            <span>全部</span>
            <span className="admin-status-option-count">{adminStatusCounts.all}</span>
          </button>
          {ADMIN_STATUS_ORDER.map(status => {
            const meta = ADMIN_STATUS_META[status];
            return (
              <button
                key={status}
                type="button"
                className="admin-status-option"
                data-status={status}
                aria-pressed={selectedAdminStatus === status}
                aria-label={`顯示${meta.label}指令，共 ${adminStatusCounts[status]} 條`}
                onClick={() => setSelectedAdminStatus(status)}
              >
                <span>{meta.label}</span>
                <span className="admin-status-option-count">{adminStatusCounts[status]}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* ── Row 3: Filter Panel ────────────────────────────────── */}
      {(uniqueCategories.length > 0 || allAggregatedTags.length > 0) && (
        <div className="filter-panel card-base">

          {/* Mobile-only collapse toggle (always-expanded header on desktop) */}
          <div className="filter-panel-header">
            <button
              type="button"
              className="filter-toggle"
              aria-expanded={filtersExpanded}
              aria-controls="prompt-filter-panel"
              aria-label={
                isFilterActive
                  ? `篩選條件，已選 ${activeFilterCount} 項，${filtersExpanded ? '點擊收合' : '點擊展開'}`
                  : `篩選條件，${filtersExpanded ? '點擊收合' : '點擊展開'}`
              }
              onClick={() => setFiltersOpen(open => !open)}
            >
              <SlidersHorizontal size={ICON_SIZE.md} className="filter-toggle-icon" aria-hidden="true" />
              <span className="filter-toggle-label">篩選條件</span>
              <span className={`filter-toggle-summary ${isFilterActive ? 'is-active' : ''}`}>
                {isFilterActive ? `已選 ${activeFilterCount} 項` : '分類、使用條件與標籤'}
              </span>
              <ChevronDown
                size={ICON_SIZE.md}
                className={`filter-toggle-chevron ${filtersExpanded ? 'is-open' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <div id="prompt-filter-panel" className="filter-panel-body" hidden={!filtersExpanded}>

          <div className="filter-toolbar-row">
            <span className="filter-toolbar-label">使用條件</span>
            <div className="filter-choice-row">
              {[['all', '全部'], ...Object.entries(USAGE_LABELS)].map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  className={`filter-choice ${selectedUsage === mode ? 'active' : ''}`}
                  aria-pressed={selectedUsage === mode}
                  onClick={() => setSelectedUsage(mode)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          {/* Category Filter */}
          {uniqueCategories.length > 0 && (
            <div className="filter-toolbar-row">
              <span className="filter-toolbar-label">分類</span>
              <div className="filter-choice-row">
                <button
                  type="button"
                  className={`filter-choice ${!selectedCategory ? 'active' : ''}`}
                  aria-pressed={!selectedCategory}
                  onClick={() => updateFilters(null, activeTagNames)}
                >
                  <BookOpen size={ICON_SIZE.sm} /> 全部
                </button>
                {uniqueCategories.sort().map(cat => {
                  const meta = getPromptCategoryMeta(cat);
                  const isActive = !!selectedCategory && isSamePromptCategory(cat, selectedCategory);
                  return (
                    <button
                      key={cat}
                      type="button"
                      className={`filter-choice ${isActive ? 'active' : ''}`}
                      aria-pressed={isActive}
                      onClick={() => updateFilters(cat, activeTagNames)}
                    >
                      <RiIcon icon={meta.icon} width={ICON_SIZE.sm} height={ICON_SIZE.sm} style={{ color: meta.color }} />
                      {meta.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Tags: one compact row, highest-frequency seven by default. */}
          {allAggregatedTags.length > 0 && (
            <div className="filter-tag-row">
              <div className="filter-title-row">
                <span className="filter-toolbar-label">標籤</span>
                {hiddenTagCount > 0 || showAllTags ? <button
                  type="button"
                  className="tag-show-more"
                  aria-expanded={showAllTags}
                  onClick={() => setShowAllTags(open => !open)}
                >
                  {showAllTags ? '收合標籤' : `更多標籤 (${Math.max(0, hiddenTagCount)})`}
                  <ChevronDown className={showAllTags ? 'is-open' : ''} size={ICON_SIZE.sm} />
                </button> : null}
              </div>
              <div className={`tag-chips-inline ${showAllTags ? 'is-expanded' : ''}`}>
                {visibleTagOptions.map(tag => {
                  const isSelected = activeTagNames.includes(tag.name);
                  return (
                    <button
                      key={tag.name}
                      type="button"
                      className={`tag-chip-option ${isSelected ? 'selected' : ''}`}
                      aria-pressed={isSelected}
                      style={isSelected && tag.color
                        ? { borderColor: tag.color, color: tag.color, backgroundColor: `${tag.color}15` }
                        : undefined
                      }
                      onClick={() => toggleTagName(tag.name)}
                    >
                      {isSelected && <Check size={ICON_SIZE.xs} aria-hidden="true" />}
                      {tag.name}
                      <span className="tag-chip-count">{tag.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          </div>
        </div>
      )}

      {/* ── Active-filter summary: each condition is individually removable ── */}
      {isFilterActive && (
        <div className="active-filter-bar" aria-label="目前篩選摘要">
          <div className="active-filter-items">
            <span className="active-filter-label">目前篩選</span>
            {searchQuery && (
              <button type="button" className="active-filter-chip" onClick={removeSearch}>
                搜尋：{searchQuery}
                <X size={ICON_SIZE.xs} aria-hidden="true" />
                <span className="sr-only">移除搜尋條件</span>
              </button>
            )}
            {selectedAdminStatus !== 'all' && (
              <button type="button" className="active-filter-chip" onClick={removeAdminStatus}>
                狀態：{ADMIN_STATUS_META[selectedAdminStatus].label}
                <X size={ICON_SIZE.xs} aria-hidden="true" />
                <span className="sr-only">移除發佈狀態條件</span>
              </button>
            )}
            {selectedCategory && (
              <button type="button" className="active-filter-chip" onClick={removeCategory}>
                {getPromptCategoryMeta(selectedCategory).label}
                <X size={ICON_SIZE.xs} aria-hidden="true" />
                <span className="sr-only">移除分類條件</span>
              </button>
            )}
            {selectedUsage !== 'all' && (
              <button type="button" className="active-filter-chip" onClick={removeUsage}>
                {USAGE_LABELS[selectedUsage as keyof typeof USAGE_LABELS] ?? selectedUsage}
                <X size={ICON_SIZE.xs} aria-hidden="true" />
                <span className="sr-only">移除使用條件</span>
              </button>
            )}
            {activeTagNames.map(tagName => (
              <button key={tagName} type="button" className="active-filter-chip" onClick={() => removeTag(tagName)}>
                #{tagName}
                <X size={ICON_SIZE.xs} aria-hidden="true" />
                <span className="sr-only">移除標籤 {tagName}</span>
              </button>
            ))}
          </div>
          <button type="button" className="active-filter-clear" onClick={clearFilters}>
            清除全部
          </button>
        </div>
      )}

      {statusFeedback && (
        <div
          className={`status-feedback status-feedback-${statusFeedback.kind}`}
          role={statusFeedback.kind === 'error' ? 'alert' : 'status'}
        >
          <span>{statusFeedback.message}</span>
          <button
            type="button"
            className="status-feedback-close"
            onClick={() => setStatusFeedback(null)}
            aria-label="關閉狀態提示"
          >
            <X size={ICON_SIZE.sm} aria-hidden="true" />
          </button>
        </div>
      )}

      {loadError && (
        <div className="library-load-error mb-4 rounded-lg border border-warning/35 p-3 text-warning">
          <p role="alert">{loadError}</p>
          <button type="button" className="btn-secondary library-retry" onClick={() => {
            document.getElementById('library-search')?.focus({ preventScroll: true });
            setSubscriptionAttempt(attempt => attempt + 1);
          }}>重新載入</button>
        </div>
      )}
      {/* ── Row 4: Grid of Collapsible Cards ───────────────────── */}
      <div className="design-card-grid" key={selectedCategory ?? 'all'}>
        {loadError || isLoading || isAdminScopePending ? null : filteredPrompts.length > 0 ? (
          filteredPrompts.map(prompt => {
            const categoryMeta = getPromptCategoryMeta(prompt.category);
            const showEditor = isAdmin && !isPublicPrompt(prompt);
            const detailsPath = showEditor ? `/prompts/${prompt.id}` : `/p/${prompt.id}`;
            const adminStatus = isAdmin ? getAdminPromptStatusMeta(prompt) : null;
            const usageMode = getUsageMode(prompt);
            const isTrialable = canTryPrompt(prompt);
            const AdminStatusIcon = adminStatus?.icon;

            return (
              <motion.div
                key={prompt.id}
                className="prompt-card-v2"
              >
                {/* Header */}
                <div className="prompt-card-header">
                  <div className="prompt-card-label-row">
                    <span
                      className={`card-cat-badge ${categoryMeta.themeClass}`}
                      style={{ color: categoryMeta.color, borderColor: categoryMeta.color }}
                    >
                      <RiIcon
                        icon={categoryMeta.icon}
                        width={ICON_SIZE.xs}
                        height={ICON_SIZE.xs}
                        style={{ marginRight: "var(--space-050)", verticalAlign: 'middle' }}
                      />
                      {categoryMeta.label}
                    </span>
                    <span className={`prompt-usage-pill usage-${usageMode}`}>
                      {USAGE_LABELS[usageMode]}
                    </span>
                  </div>
                  {adminStatus && AdminStatusIcon && (
                    <div
                      className={`admin-status-control-shell ${updatingStatusId === prompt.id ? 'is-updating' : ''}`}
                    >
                      <button
                        id={`status-trigger-${prompt.id}`}
                        type="button"
                        className={`admin-status-control admin-status-control-${adminStatus.state}`}
                        title={`${adminStatus.description}。點擊更改狀態。`}
                        aria-label={`快速切換「${prompt.title}」的狀態，目前為${adminStatus.label}`}
                        aria-haspopup="menu"
                        aria-expanded={openStatusMenuId === prompt.id}
                        aria-controls={`status-menu-${prompt.id}`}
                        aria-busy={updatingStatusId === prompt.id}
                        disabled={updatingStatusId === prompt.id}
                        onClick={() => {
                          setOpenStatusMenuId(current => current === prompt.id ? null : prompt.id);
                        }}
                      >
                        <AdminStatusIcon size={ICON_SIZE.xs} strokeWidth={2.2} aria-hidden="true" />
                        <span>{adminStatus.label}</span>
                        {updatingStatusId === prompt.id ? (
                          <LoaderCircle
                            size={ICON_SIZE.xs}
                            strokeWidth={2.2}
                            className="admin-status-control-spinner"
                            aria-hidden="true"
                          />
                        ) : (
                          <ChevronDown
                            size={ICON_SIZE.xs}
                            strokeWidth={2.4}
                            className={`admin-status-control-chevron ${openStatusMenuId === prompt.id ? 'is-open' : ''}`}
                            aria-hidden="true"
                          />
                        )}
                      </button>

                      {openStatusMenuId === prompt.id && (
                        <div
                          id={`status-menu-${prompt.id}`}
                          className="admin-status-menu"
                          role="menu"
                          aria-label={`更改「${prompt.title}」的狀態`}
                        >
                          {ADMIN_STATUS_ORDER.map(state => {
                            const meta = ADMIN_STATUS_META[state];
                            const OptionIcon = meta.icon;
                            const isSelected = state === adminStatus.state;
                            return (
                              <button
                                key={state}
                                type="button"
                                className={`admin-status-menu-option admin-status-menu-option-${state} ${isSelected ? 'is-selected' : ''}`}
                                role="menuitemradio"
                                aria-checked={isSelected}
                                disabled={isSelected}
                                onClick={() => {
                                  document.getElementById(`status-trigger-${prompt.id}`)?.focus();
                                  void updatePromptState(prompt, state);
                                }}
                              >
                                <span className="admin-status-menu-option-icon">
                                  <OptionIcon size={ICON_SIZE.sm} strokeWidth={2.2} aria-hidden="true" />
                                </span>
                                <span className="admin-status-menu-option-copy">
                                  <strong>{meta.label}</strong>
                                  <small>{meta.description}</small>
                                </span>
                                {isSelected && (
                                  <Check
                                    size={ICON_SIZE.sm}
                                    strokeWidth={2.4}
                                    className="admin-status-menu-check"
                                    aria-hidden="true"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <Link
                  to={detailsPath}
                  state={returnTo ? { returnTo } : undefined}
                  className="prompt-title"
                >
                  {prompt.title}
                </Link>

                {/* Summary */}
                <div className="prompt-card-summary">
                  {getPromptSummary(prompt)}
                </div>

                {/* Tags */}
                {prompt.tagNames && prompt.tagNames.length > 0 && (
                  <div className="prompt-tag-list">
                    {prompt.tagNames.slice(0, 3).map((tagName, idx) => {
                      const tagObj = allTags.find(t => t.id === prompt.tagIds?.[idx]);
                      return (
                        <span
                          key={`${prompt.id}-tag-${idx}`}
                          className="prompt-tag-pill"
                          style={tagObj?.color ? { borderColor: tagObj.color, color: tagObj.color, backgroundColor: `${tagObj.color}08` } : undefined}
                        >
                          {tagName}
                        </span>
                      );
                    })}
                    {prompt.tagNames.length > 3 && (
                      <span className="prompt-tag-pill">+{prompt.tagNames.length - 3}</span>
                    )}
                  </div>
                )}

                {/* Footer metadata */}
                <div className="prompt-meta">
                  <span>收錄於 {new Date(prompt.createdAt).toLocaleDateString()}</span>
                  {prompt.usageCount !== undefined && prompt.usageCount > 0 && (
                    <span className="usage-count">使用 {prompt.usageCount} 次</span>
                  )}
                </div>

                {/* Action row */}
                <div className="prompt-card-actions">
                  <button
                    className="btn-secondary action-btn-glow toggle-expand-btn"
                    onClick={() => navigate(
                      detailsPath,
                      { state: returnTo ? { returnTo } : undefined },
                    )}
                    aria-label={showEditor ? '編輯指令' : '查看指令詳情'}
                    title={showEditor ? '編輯指令' : '查看指令詳情'}
                  >
                    <Eye size={ICON_SIZE.md} aria-hidden="true" />
                    <span style={{ marginLeft: "var(--space-050)" }}>{showEditor ? '編輯指令' : '查看詳情'}</span>
                  </button>

                  <div className="prompt-actions-group">
                    {isTrialable && <Link
                      to={`/prompts/${prompt.id}/run`}
                      state={returnTo ? { returnTo } : undefined}
                      className="btn-primary btn-glow icon-action-btn"
                      onClick={e => {
                        if (!userEmail) { e.preventDefault(); setPendingTrialId(prompt.id); setIsLoginModalOpen(true); }
                      }}
                      title="線上試用"
                      aria-label="線上試用此指令"
                    >
                      <Zap size={ICON_SIZE.md} aria-hidden="true" />
                      <span>試用</span>
                    </Link>}
                    <button
                      className={`btn-secondary icon-action-btn copy-action-btn ${copiedId === prompt.id ? 'copied' : ''}`}
                      onClick={() => copyPrompt(prompt)}
                      title={copiedId === prompt.id ? '已複製指令內容' : '複製指令內容'}
                      aria-label={copiedId === prompt.id ? '已複製指令內容' : '複製指令內容'}
                    >
                      {copiedId === prompt.id
                        ? <Check size={ICON_SIZE.md} className="text-success" aria-hidden="true" />
                        : <CopyIcon size={ICON_SIZE.md} aria-hidden="true" />}
                      <span>{copiedId === prompt.id ? '已複製' : '複製'}</span>
                    </button>
                    {isAdmin && (
                    <button
                      className={`btn-secondary icon-action-btn fav-action-btn ${prompt.favorite ? 'favorited' : ''}`}
                      onClick={() => {
                        toggleFavorite(prompt);
                      }}
                      title={prompt.favorite ? '取消首頁推薦' : '加入首頁推薦'}
                      aria-label={prompt.favorite ? '取消首頁推薦' : '加入首頁推薦'}
                      aria-pressed={!!prompt.favorite}
                    >
                      <Star
                        size={ICON_SIZE.md}
                        fill={prompt.favorite ? 'var(--warning)' : 'none'}
                        style={prompt.favorite ? { color: 'var(--warning)' } : undefined}
                        aria-hidden="true"
                      />
                    </button>
                    )}
                    {isAdmin && (
                      <button
                        className="btn-secondary icon-action-btn delete-action-btn"
                        onClick={() => deletePrompt(prompt.id)}
                        title="刪除指令"
                        aria-label="刪除指令"
                      >
                        <Trash2 size={ICON_SIZE.md} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })
        ) : (
          <div className="empty-state catalog-empty-state card-base">
            {isFilterActive ? (
              <div>
                <p>目前篩選條件下沒有符合的指令</p>
                <button
                  className="btn-secondary"
                  onClick={clearFilters}
                >
                  清除全部篩選
                </button>
              </div>
            ) : !isAdmin && availablePrompts.length > 0 ? (
              <div><p>目前還沒有公開可用的指令。</p></div>
            ) : (
              <div>
                <p>指令庫目前是空的。</p>
                {isAdmin && (
                  <Link to="/prompts/new" className="btn-primary">新增指令</Link>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <LoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setIsLoginModalOpen(false)}
        onSuccess={() => { if (pendingTrialId) navigate(`/prompts/${pendingTrialId}/run`, { state: { returnTo } }); }}
        title="登入後開始試用"
        description="使用免費模型測試短文本，登入後將繼續開啟目前指令。"
      />
    </div>
  );
}
