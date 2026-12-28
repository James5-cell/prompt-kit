import { ICON_SIZE } from '../config/iconSizes';
import React from 'react';
import { Link } from 'react-router-dom';
import { Search, CornerDownLeft } from 'lucide-react';
import { Icon as RiIcon } from '@iconify/react';

export interface CategoryOption {
  id: string;
  label: string;
  icon: string;
  color?: string;
}

interface DashboardHeroProps {
  searchQuery: string;
  onSearchChange: (value: string) => void;
  onSearchKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  onSearchClear: () => void;
  selectedCategory: string;
  onSelectCategory: (id: string) => void;
  categories: CategoryOption[];
  isSearching: boolean;
  /** Library matches for the current query + category filter (honest total). */
  matchCount: number;
  /** How many matches the dashboard actually renders below the hero. */
  shownCount: number;
  /** Single destination that keeps q + category for the full result list. */
  resultsHref: string;
}

export const DashboardHero: React.FC<DashboardHeroProps> = ({
  searchQuery,
  onSearchChange,
  onSearchKeyDown,
  onSearchClear,
  selectedCategory,
  onSelectCategory,
  categories,
  isSearching,
  matchCount,
  shownCount,
  resultsHref,
}) => {
  return (
    <section className="relative mx-auto mb-10 flex max-w-narrow flex-col items-center text-center">
      {/* ── 2. 主标题：清晰有力，克制排版 ── */}
      <h1 className="dashboard-hero-title">
        找到实用指令，立即体验效果
      </h1>

      {/* ── 3. 价值主张说明语（收敛为单段高信噪比文案） ── */}
      <p className="mb-8 max-w-reading text-base leading-relaxed text-muted">
        收集翻译、写作、学习、思考与研发指令。支持轻量文本试用，
        每条指令都标明所需资料和使用环境。
      </p>

      {/* ── 4. Raycast 风格集成式命令搜索舱 ── */}
      <div className="w-full max-w-reading">
        <div className="relative flex items-center rounded-lg border border-line-control bg-surface/90 transition-colors focus-within:border-accent focus-within:ring-1 focus-within:ring-accent">
          <Search size={ICON_SIZE.md} className="ml-3 shrink-0 text-faint" />
          <input
            aria-label="搜索指令库"
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onKeyDown={onSearchKeyDown}
            placeholder="搜索翻译、词典、文章分析、代码审查…"
            className="min-h-11 w-full min-w-0 bg-transparent px-3 py-3 text-sm text-body placeholder-faint outline-none"
          />

          <div className="mr-3 flex shrink-0 items-center gap-2">
            {searchQuery && (
              <button
                type="button"
                onClick={onSearchClear}
                aria-label="清空搜索内容"
                className="inline-flex min-h-11 min-w-11 items-center justify-center rounded px-1.5 text-xs text-muted hover:text-body focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
              >
                清空
              </button>
            )}
            <kbd className="hidden s:inline-flex items-center gap-1 rounded border border-line-strong bg-line/80 px-2 py-0.5 font-mono text-2xs text-muted">
              <CornerDownLeft size={ICON_SIZE.xs} />
              <span>Enter 查看全部</span>
            </kbd>
          </div>
        </div>

        {/* 搜索结果提示条：显式标注展示的是前 N 条，并给出唯一的「查看全部」入口 */}
        {isSearching && matchCount > 0 && (
          <div className="mt-2 flex flex-col gap-1.5 rounded border border-line/60 bg-surface/40 px-3 py-2 text-left text-xs text-muted s:flex-row s:items-center s:justify-between">
            <span className="min-w-0 break-words">
              匹配 <strong className="font-mono text-body">{matchCount}</strong> 条
              {shownCount < matchCount ? `，首页预览前 ${shownCount} 条` : '，已全部显示'}
            </span>
            <Link
              to={resultsHref}
              className="inline-flex min-h-11 shrink-0 items-center font-medium text-accent hover:text-accent-hover hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent s:min-h-0"
            >
              查看全部匹配结果 →
            </Link>
          </div>
        )}
      </div>

      {/* ── 5. 分类 Segmented Control (横向分段切换，取代散乱堆叠) ── */}
      <div className="mt-5 grid w-full grid-cols-2 items-center justify-center gap-1 s:flex s:flex-wrap rounded-lg border border-line/80 bg-surface/50 p-1">
        <span className="col-span-2 px-2 text-left text-xs text-muted s:sr-only">
          按分类浏览指令
        </span>
        {categories.map((cat) => {
          const isActive = selectedCategory === cat.id;
          return (
            <button
              key={cat.id}
              aria-pressed={selectedCategory === cat.id}
              onClick={() => onSelectCategory(cat.id)}
              className={`inline-flex items-center gap-1.5 min-h-11 rounded-md px-3 py-2 text-sm font-medium transition-all ${
                isActive
                  ? 'border border-line-strong/60 bg-line text-body shadow-sm'
                  : 'text-muted hover:bg-line/40 hover:text-body'
              }`}
            >
              <RiIcon
                icon={cat.icon}
                className="h-3.5 w-3.5"
                style={{ color: isActive ? (cat.color || 'var(--text)') : undefined }}
              />
              <span>{cat.label}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};

export default DashboardHero;
