import { getTrialInputLimit } from '../utils/trialBudget';
import { validatePromptForSave } from '../utils/promptValidation';
import { useEffect, useRef, useState } from 'react';
import { useBlocker, useParams, useNavigate } from 'react-router-dom';
import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { type Prompt, type PromptStatus, type PromptVisibility, type Tag } from '../types';
import { promptService } from '../services/promptService';
import { tagService } from '../services/tagService';
import { useAuth } from '../auth/AuthContext';
import { useNoIndex } from '../hooks/useNoIndex';
import { ICON_SIZE } from '../config/iconSizes';
import SEOHead from '../components/SEOHead';
import './PromptEditor.css';

const EDITOR_USAGE_LABELS: Record<NonNullable<Prompt['usageMode']>, string> = {
  direct: '直接在线试用',
  text: '补充文本后试用',
  external: '复制到其他 AI 工具使用',
};

export default function PromptEditor() {
  useNoIndex();
  const { id } = useParams<{ id: string }>();
  const isNew = !id || id === 'new';
  const navigate = useNavigate();
  const { isAdmin, isAuthReady, user } = useAuth();
  const adminUid = isAdmin ? user?.uid : undefined;
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saveError, setSaveError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [favorite, setFavorite] = useState(false);
  const [category, setCategory] = useState('');
  const [language, setLanguage] = useState('');
  const [summary, setSummary] = useState('');
  const [status, setStatus] = useState<PromptStatus>('draft');
  const [visibility, setVisibility] = useState<PromptVisibility>('public');
  const [loadedFor, setLoadedFor] = useState('');
  const editorKey = JSON.stringify([adminUid, id]);
  const sourceRevision = useRef<number | undefined>(undefined);
  const [usageMode, setUsageMode] = useState<NonNullable<Prompt['usageMode']>>('external');
  const [inputHint, setInputHint] = useState('');
  const [outputHint, setOutputHint] = useState('');
  const [usageNotes, setUsageNotes] = useState('');
  const [sampleInput, setSampleInput] = useState('');
  const [sampleOutput, setSampleOutput] = useState('');
  const [optionalExpanded, setOptionalExpanded] = useState(false);

  // Tag state
  const [allTags, setAllTags] = useState<Tag[]>([]);
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const initialValues = useRef<string | null>(null);
  const allowNavigation = useRef(false);
  const currentValues = JSON.stringify({ title, content, favorite, category, language, summary, status, visibility, usageMode, inputHint, outputHint, usageNotes, sampleInput, sampleOutput, selectedTagIds, newTagName });
  const isDirty = isAdmin && loadedFor === editorKey && initialValues.current !== null && initialValues.current !== currentValues;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => isDirty && !allowNavigation.current && (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search));

  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm('还有未保存的修改，确定离开吗？')) blocker.proceed();
    else blocker.reset();
  }, [blocker]);

  useEffect(() => {
    if (!isLoading && !loadError && initialValues.current === null) initialValues.current = currentValues;
  }, [isLoading, loadError, currentValues]);

  useEffect(() => {
    if (!isDirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warnBeforeUnload);
    return () => window.removeEventListener('beforeunload', warnBeforeUnload);
  }, [isDirty]);

  useEffect(() => {
    if (!isAuthReady || !adminUid) return;
    setLoadError('');
    setIsLoading(true);
    initialValues.current = null;
    allowNavigation.current = false;
    sourceRevision.current = undefined;
    let active = true;
    const unsubscribeTags = tagService.subscribeToTags(tags => {
      if (active) setAllTags(tags.filter(tag => tag.isActive));
    });

    const read = !isNew && id ? promptService.getPrompt(id, 'admin') : Promise.resolve(null);
    read.then(loaded => {
      if (!active) return;
      if (loaded) {
        applyLoadedPrompt(loaded);
        sourceRevision.current = loaded.updatedAt;
      } else if (isNew) {
        applyLoadedPrompt({ id: '', title: '', content: '', createdAt: 0, updatedAt: 0, status: 'draft', visibility: 'public' });
      } else {
        setLoadError('找不到这条指令，可能已被删除。');
      }
    }).catch(() => {
      if (active) setLoadError('无法读取这条指令，请返回指令库后重试。');
    }).finally(() => {
      if (active) {
        setLoadedFor(editorKey);
        setIsLoading(false);
      }
    });

    return () => { active = false; unsubscribeTags?.(); };
  }, [adminUid, editorKey, id, isAuthReady, isNew]);

  function applyLoadedPrompt(loaded: Prompt) {
    setTitle(loaded.title);
    setContent(loaded.content);
    setFavorite(loaded.favorite || false);
    setCategory(loaded.category || '');
    setLanguage(loaded.language || '');
    setSummary(loaded.summary || '');
    setSelectedTagIds(loaded.tagIds || []);
    const loadedStatus = loaded.status || 'draft';
    setStatus(loadedStatus === 'active' ? 'published' : loadedStatus);
    setVisibility(loaded.visibility ?? 'private');
    setNewTagName('');
    setSampleOutput(loaded.sampleOutput || '');
    setUsageMode(loaded.usageMode ?? 'external');
    setInputHint(loaded.inputHint || '');
    setOutputHint(loaded.outputHint || '');
    setUsageNotes(loaded.usageNotes || '');
    setSampleInput(loaded.sampleInput || '');
    setOptionalExpanded(Boolean(loaded.id));
  }



  function toggleTag(tagId: string) {
    setSelectedTagIds((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  }

  async function handleCreateTag() {
    if (!newTagName.trim() || !isAdmin) return;
    try {
      const tag = await tagService.createTag({ name: newTagName.trim() });
      setSelectedTagIds((prev) => [...prev, tag.id]);
      setNewTagName('');
    } catch (error: any) {
      setSaveError(`创建标签失败：${error.message}`);
    }
  }

  function buildPromptData(): Partial<Prompt> {
    const tagNames = selectedTagIds
      .map((tid) => allTags.find((t) => t.id === tid)?.name)
      .filter((name): name is string => !!name);

    return {
      title: title.trim(),
      content: content,
      favorite: favorite,
      category: category.trim() || '',
      language: language.trim() || '',
      summary: summary.trim() || '',
      tagIds: selectedTagIds,
      tagNames: tagNames,
      status,
      visibility,
      sampleOutput: sampleOutput.trim() || '',
      trialInputMaxChars: usageMode === 'external' ? 0 : getTrialInputLimit(content),
      usageMode, inputHint: inputHint.trim(), outputHint: outputHint.trim(),
      usageNotes: usageNotes.trim(), sampleInput: sampleInput.trim(),
    };
  }

  async function handleSave() {
    if (!isAdmin) {
      setSaveError('需要管理员权限才能保存指令。');
      return;
    }
    const promptData = buildPromptData();
    const error = validatePromptForSave(promptData);
    if (error) {
      setSaveError(error);
      const coreFieldMissing = !title.trim() || !content.trim();
      const missingField = !title.trim() ? 'prompt-title' : !content.trim() ? 'prompt-content'
        : !inputHint.trim() ? 'input-hint' : !outputHint.trim() ? 'output-hint'
          : !usageNotes.trim() ? 'usage-notes' : 'sample-input';
      if (coreFieldMissing) {
        document.getElementById(missingField)?.focus();
      } else {
        setOptionalExpanded(true);
        requestAnimationFrame(() => document.getElementById(missingField)?.focus());
      }
      return;
    }
    setSaveError('');
    setIsSaving(true);
    try {
      if (id === 'new' || !id) {
        await promptService.createPrompt(promptData);
      } else {
        await promptService.updatePrompt(id, promptData, sourceRevision.current);
      }
      allowNavigation.current = true;
      navigate('/prompts');
    } catch (error: any) {
      const errorMessage = error?.message || String(error);
      console.error('Save failed:', error);
      setSaveError(`保存失败：${errorMessage}。请重试。`);
    } finally {
      setIsSaving(false);
    }
  }

  function selectStatus(nextStatus: PromptStatus, nextVisibility: PromptVisibility) {
    setStatus(nextStatus);
    setVisibility(nextVisibility);
    if (nextStatus === 'published') setOptionalExpanded(true);
  }

  if (!isAuthReady || (isAdmin && (isLoading || loadedFor !== editorKey))) {
    return <div className="loading" role="status">正在读取指令…</div>;
  }

  if (!isAdmin) {
    return <div className="prompt-editor"><p role="alert">请使用管理员账号编辑指令。</p><button className="btn-secondary" onClick={() => navigate('/prompts')}>返回指令库</button></div>;
  }

  if (loadError) {
    return <div className="prompt-editor"><p role="alert">{loadError}</p><button className="btn-secondary" onClick={() => navigate('/prompts')}>返回指令库</button></div>;
  }

  return (
    <div className="prompt-editor">
      <SEOHead
        noindex
        title={isNew ? '新建指令 — Prompt Kit' : '编辑指令 — Prompt Kit'}
        description="记录指令内容，并按需补充展示与试用信息。"
        canonical={isNew ? 'https://www.205011.xyz/prompts/new' : `https://www.205011.xyz/prompts/${id}`}
      />
      {saveError && <p role="alert" className="rounded-lg border border-danger/35 p-3 text-danger">{saveError}</p>}
      <div className="editor-header">
        <div className="editor-heading">
          <h1>{isNew ? '新建指令' : '编辑指令'}</h1>
          <p>{isNew ? '先记录名称和指令正文，其他信息按需补充。' : '修改指令正文，或调整展示与试用信息。'}</p>
        </div>
        <div className="header-actions">
          {isAdmin && (
            <div className="editor-status-toggle" role="group" aria-label="保存状态">
              <button 
                className={`status-toggle-btn ${status === 'draft' ? 'active' : ''}`}
                aria-pressed={status === 'draft'}
                onClick={() => selectStatus('draft', 'public')}
              >
                草稿
              </button>
              <button 
                className={`status-toggle-btn ${status === 'published' && visibility === 'public' ? 'active' : ''}`}
                aria-pressed={status === 'published' && visibility === 'public'}
                onClick={() => selectStatus('published', 'public')}
              >
                已发布
              </button>
              <button 
                className={`status-toggle-btn ${status === 'private' ? 'active' : ''}`}
                aria-pressed={status === 'private'}
                onClick={() => selectStatus('private', 'private')}
              >
                私有
              </button>
            </div>
          )}
          <div className="actions-divider"></div>
          <button
            className="btn-secondary"
            onClick={() => navigate('/prompts')}
          >
            取消
          </button>
          <button
            className="btn-primary editor-save-btn"
            onClick={handleSave}
            disabled={isSaving || !isAdmin}
          >
            {isSaving ? '保存中…' : '保存'}
          </button>
        </div>
      </div>

      {!isAdmin && (
        <div style={{
          marginBottom: "var(--space-250)",
          padding: "var(--space-150) var(--space-200)",
          backgroundColor: "color-mix(in srgb, var(--danger) 3%, transparent)",
          border: "1px solid color-mix(in srgb, var(--danger) 15%, transparent)",
          borderRadius: 'var(--radius-sm)',
          color: 'var(--danger)',
          fontSize: "var(--type-label)"
        }}>
          当前为只读模式，登录管理员账号后可创建或修改指令。
        </div>
      )}

      <div className="editor-content">
        <section className="editor-section editor-section-core" aria-labelledby="editor-core-heading">
          <div className="editor-section-heading">
            <div>
              <h2 id="editor-core-heading">指令内容</h2>
              <p>保存草稿只需要名称和完整指令。</p>
            </div>
            <span className="editor-required-count">2 项必填</span>
          </div>

          <div className="form-group">
            <label htmlFor="prompt-title">指令名称</label>
            <input
              id="prompt-title"
              name="title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="输入指令名称"
              className="title-input input-base"
              required
              disabled={!isAdmin}
            />
            <p className="field-hint">用一句话说明这条指令能帮你完成什么。</p>
          </div>
          
          <div className="form-group">
            <label htmlFor="prompt-content">完整指令</label>
            <textarea
              id="prompt-content"
              name="content"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                e.target.style.height = 'auto';
                e.target.style.height = `${e.target.scrollHeight}px`;
              }}
              placeholder="输入完整的指令内容"
              className="content-textarea auto-grow input-base"
              rows={10}
              required
              disabled={!isAdmin}
            />
            <p className="field-hint">需要用户填写的内容可以用 <code>{"{{input}}"}</code> 作为占位符。</p>
          </div>
        </section>

        <div className={`editor-optional-panel ${optionalExpanded ? 'is-open' : ''}`}>
          <button
            type="button"
            className="editor-optional-toggle"
            aria-expanded={optionalExpanded}
            aria-controls={optionalExpanded ? 'editor-optional-settings' : undefined}
            onClick={() => setOptionalExpanded((expanded) => !expanded)}
          >
            <span className="editor-optional-heading">
              <span className="editor-optional-icon" aria-hidden="true">
                <SlidersHorizontal size={ICON_SIZE.md} />
              </span>
              <span className="editor-optional-copy">
                <strong>补充展示与试用信息</strong>
                <small>标签、分类、示例和在线试用设置</small>
              </span>
            </span>
            <ChevronDown className="editor-optional-chevron" size={ICON_SIZE.md} aria-hidden="true" />
          </button>

          {optionalExpanded && (
            <div id="editor-optional-settings" className="editor-optional-body">
              <section className="editor-fieldset" aria-labelledby="editor-organize-heading">
                <div className="editor-fieldset-heading">
                  <h2 id="editor-organize-heading">整理与展示</h2>
                  <p>这些内容会帮助其他人浏览和判断指令是否适合自己。</p>
                </div>

                <div className="form-group tag-metadata-editor">
                  <label htmlFor="prompt-tags">标签</label>
                  <div className="tag-input-container">
                    {selectedTagIds.length === 0 ? (
                      <span className="no-tags-placeholder">尚未选择标签</span>
                    ) : (
                      <div className="active-tags-list">
                        {selectedTagIds.map((tid) => {
                          const tag = allTags.find((t) => t.id === tid);
                          if (!tag) return null;
                          return (
                            <span key={tag.id} className="active-tag-chip">
                              {tag.name}
                              <button
                                type="button"
                                className="remove-tag-btn"
                                onClick={() => toggleTag(tag.id)}
                                disabled={!isAdmin}
                                aria-label={`移除标签 ${tag.name}`}
                              >
                                ×
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="tag-picker-row">
                      <select
                        id="prompt-tags"
                        value=""
                        onChange={(event) => {
                          if (event.target.value) toggleTag(event.target.value);
                        }}
                        aria-label="添加已有标签"
                      >
                        <option value="">选择已有标签…</option>
                        {allTags
                          .filter((tag) => !selectedTagIds.includes(tag.id))
                          .map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
                      </select>
                      <div className="tag-create-inline">
                        <input
                          id="new-tag-name"
                          type="text"
                          value={newTagName}
                          onChange={(e) => setNewTagName(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleCreateTag()}
                          placeholder="新建标签"
                          aria-label="新标签名称"
                          className="tag-create-input"
                        />
                        <button
                          type="button"
                          className="tag-create-btn"
                          onClick={handleCreateTag}
                          disabled={!newTagName.trim()}
                        >
                          添加
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                <div className="form-row">
                  <div className="form-group form-group-half">
                    <label htmlFor="prompt-category">分类</label>
                    <input
                      id="prompt-category"
                      type="text"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      placeholder="例如：写作、研发"
                      disabled={!isAdmin}
                      className="input-base"
                    />
                    <p className="field-hint">帮助读者按用途浏览和筛选。</p>
                  </div>
                  <div className="form-group form-group-half">
                    <label htmlFor="prompt-language">语言</label>
                    <input
                      id="prompt-language"
                      type="text"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      placeholder="例如：中文、English"
                      disabled={!isAdmin}
                      className="input-base"
                    />
                    <p className="field-hint">指令最主要的使用语言。</p>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="prompt-summary">简介</label>
                  <textarea
                    id="prompt-summary"
                    value={summary}
                    onChange={(e) => {
                      setSummary(e.target.value);
                      e.target.style.height = 'auto';
                      e.target.style.height = `${e.target.scrollHeight}px`;
                    }}
                    placeholder="简要说明这条指令能做什么"
                    className="auto-grow input-base"
                    rows={2}
                    disabled={!isAdmin}
                  />
                  <p className="field-hint">可留空，指令库会从正文提取摘要。</p>
                </div>
              </section>

              <section className="editor-fieldset" aria-labelledby="editor-usage-heading">
                <div className="editor-fieldset-heading">
                  <h2 id="editor-usage-heading">公开详情与试用</h2>
                  <p>保存草稿可不填。发布到公开指令库时，请补齐输入要求、预期产出和使用说明。</p>
                </div>

                <div className="form-group">
                  <label htmlFor="usage-mode">使用方式</label>
                  <select
                    id="usage-mode"
                    className="input-base"
                    value={usageMode}
                    onChange={e => setUsageMode(e.target.value as NonNullable<Prompt['usageMode']>)}
                    disabled={!isAdmin}
                  >
                    {Object.entries(EDITOR_USAGE_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>{label}</option>
                    ))}
                  </select>
                  <p className="field-hint">仅复制使用的指令不需要填写在线试用示例。</p>
                </div>

                <div className="form-row">
                  <div className="form-group form-group-half">
                    <label htmlFor="input-hint">用户需要提供</label>
                    <input
                      id="input-hint"
                      className="input-base"
                      value={inputHint}
                      onChange={e => setInputHint(e.target.value)}
                      placeholder="例如：一段待翻译的文本"
                      disabled={!isAdmin}
                    />
                  </div>
                  <div className="form-group form-group-half">
                    <label htmlFor="output-hint">用户会得到</label>
                    <input
                      id="output-hint"
                      className="input-base"
                      value={outputHint}
                      onChange={e => setOutputHint(e.target.value)}
                      placeholder="例如：自然流畅的中文译文"
                      disabled={!isAdmin}
                    />
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="usage-notes">使用说明</label>
                  <textarea
                    id="usage-notes"
                    className="input-base"
                    rows={3}
                    value={usageNotes}
                    onChange={e => setUsageNotes(e.target.value)}
                    placeholder="说明使用前需要准备什么，以及哪些场景不适合使用"
                    disabled={!isAdmin}
                  />
                </div>

                {usageMode !== 'external' && (
                  <div className="form-group">
                    <label htmlFor="sample-input">示例输入</label>
                    <textarea
                      id="sample-input"
                      className="input-base"
                      rows={3}
                      value={sampleInput}
                      onChange={e => setSampleInput(e.target.value)}
                      placeholder="提供一段可直接体验指令的示例内容"
                      disabled={!isAdmin}
                    />
                  </div>
                )}

                <div className="form-group">
                  <label htmlFor="prompt-sample-output">示例输出</label>
                  <textarea
                    id="prompt-sample-output"
                    value={sampleOutput}
                    onChange={(e) => {
                      setSampleOutput(e.target.value);
                      e.target.style.height = 'auto';
                      e.target.style.height = `${e.target.scrollHeight}px`;
                    }}
                    placeholder="粘贴一段有代表性的输出"
                    className="auto-grow input-base"
                    rows={4}
                    disabled={!isAdmin}
                  />
                  <p className="field-hint">显示在公开详情页，帮助读者了解可能的结果。</p>
                </div>
              </section>

              <div className="editor-favorite-row">
                <button
                  type="button"
                  className={`favorite-toggle-btn ${favorite ? 'active' : ''}`}
                  aria-pressed={favorite}
                  onClick={() => setFavorite(!favorite)}
                  disabled={!isAdmin}
                >
                  {favorite ? '★ 已加入首页推荐' : '☆ 加星并加入首页推荐'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
