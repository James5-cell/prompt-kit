import { ICON_SIZE } from '../config/iconSizes';
import { useEffect, useState, type FormEvent } from 'react';
import { Icon as RiIcon } from '@iconify/react';
import {
  AI_ENDPOINT_PRESETS,
  getAIEndpointPreset,
  getAIEndpointPresetByUrl,
} from '../config/aiEndpoints';
import { useAuth } from '../auth/AuthContext';
import { aiConnectionService, type AIConnectionConfig } from '../services/aiConnectionService';
import { useNoIndex } from '../hooks/useNoIndex';
import SEOHead from '../components/SEOHead';
import './Settings.css';

type SaveState = 'idle' | 'saving' | 'success' | 'error';

interface StatusMessage {
  type: 'success' | 'error';
  text: string;
}

const COMMON_ENDPOINT_IDS = new Set(['nvidia', 'openai', 'deepseek', 'groq']);

export default function Settings() {
  useNoIndex();
  const { user } = useAuth();
  const defaultPreset = getAIEndpointPreset(aiConnectionService.getDefaultEndpointId()) || AI_ENDPOINT_PRESETS[0];
  const [isLoading, setIsLoading] = useState(true);
  const [apiUrl, setApiUrl] = useState(defaultPreset.url);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(defaultPreset.models[0] || '');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savedConnection, setSavedConnection] = useState<AIConnectionConfig | null>(null);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const matchedPreset = getAIEndpointPresetByUrl(apiUrl);

  useEffect(() => {
    let active = true;
    void aiConnectionService.load()
      .then(connection => {
        if (!active || !connection) return;
        setSavedConnection(connection);
        setApiUrl(connection.apiUrl);
        setApiKey(connection.apiKey);
        setModel(connection.model);
      })
      .catch(error => {
        console.error('Failed to load AI connection:', error);
        if (active) setStatusMessage({ type: 'error', text: '无法读取本机模型设置，请刷新后重试。' });
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => { active = false; };
  }, []);

  function markEdited() {
    setSaveState('idle');
    setStatusMessage(null);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!apiKey.trim()) {
      setSaveState('error');
      setStatusMessage({ type: 'error', text: '请输入 API Key。' });
      return;
    }
    if (!model.trim()) {
      setSaveState('error');
      setStatusMessage({ type: 'error', text: '请输入 Model。' });
      return;
    }

    setSaveState('saving');
    setStatusMessage(null);
    try {
      const saved = await aiConnectionService.save({ apiUrl, apiKey, model });
      setSavedConnection(saved);
      setApiUrl(saved.apiUrl);
      setApiKey(saved.apiKey);
      setModel(saved.model);

      if (!user) {
        setSaveState('success');
        setStatusMessage({ type: 'success', text: '连接已保存在当前浏览器。' });
        return;
      }

      const idToken = await user.getIdToken();
      const result = await aiConnectionService.test(saved, idToken);
      if (!result.ok) {
        setSaveState('error');
        setStatusMessage({
          type: 'error',
          text: `已保存，但连接失败。${result.error}`,
        });
        return;
      }

      setSaveState('success');
      setStatusMessage({ type: 'success', text: '连接成功。' });
    } catch (error) {
      setSaveState('error');
      setStatusMessage({
        type: 'error',
        text: error instanceof Error ? error.message : '保存失败，请重试。',
      });
    }
  }

  async function handleDelete() {
    if (!savedConnection) return;
    const confirmed = window.confirm('确定要删除当前连接吗？API Key 和 Model 设置会从当前浏览器永久删除。');
    if (!confirmed) return;

    setSaveState('saving');
    setStatusMessage(null);
    try {
      await aiConnectionService.remove();
      setSavedConnection(null);
      setApiUrl(defaultPreset.url);
      setApiKey('');
      setModel(defaultPreset.models[0] || '');
      setShowApiKey(false);
      setSaveState('success');
      setStatusMessage({ type: 'success', text: '连接已删除。' });
    } catch (error) {
      setSaveState('error');
      setStatusMessage({
        type: 'error',
        text: error instanceof Error ? error.message : '删除失败，请重试。',
      });
    }
  }

  const saveLabel = saveState === 'saving'
    ? '测试中…'
    : user
      ? '保存并测试'
      : '保存连接';

  return (
    <div className="settings-page">
      <SEOHead
        noindex
        title="模型设置 — Prompt Kit"
        description="使用 API URL、API Key 与 Model 配置个人模型连接。"
        canonical="https://www.205011.xyz/settings"
      />

      <header className="settings-header">
        <h1>模型设置</h1>
        <p>连接你自己的 OpenAI 兼容 API 或 Anthropic API。</p>
      </header>

      <form className="connection-card" onSubmit={handleSave} aria-busy={isLoading || saveState === 'saving'}>
        <div className="connection-fields">
          <div className="connection-field">
            <div className="field-label-row">
              <label htmlFor="api-endpoint">API URL</label>
              <span>填写基础地址</span>
            </div>
            <input
              id="api-endpoint"
              type="url"
              list="api-url-suggestions"
              value={apiUrl}
              onChange={event => {
                setApiUrl(event.target.value);
                markEdited();
              }}
              placeholder="https://api.example.com/v1"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              inputMode="url"
              required
              disabled={isLoading || saveState === 'saving'}
              className="connection-control"
            />
            <datalist id="api-url-suggestions">
              {AI_ENDPOINT_PRESETS
                .filter(preset => COMMON_ENDPOINT_IDS.has(preset.id))
                .map(preset => (
                  <option key={preset.id} value={preset.url}>{preset.label}</option>
                ))}
            </datalist>
          </div>

          <div className="connection-field">
            <div className="field-label-row">
              <label htmlFor="api-key">API Key</label>
              {matchedPreset && (
                <a href={matchedPreset.keyUrl} target="_blank" rel="noopener noreferrer">
                  获取密钥 <span aria-hidden="true">↗</span>
                </a>
              )}
            </div>
            <div className="secret-input-row">
              <input
                id="api-key"
                type={showApiKey ? 'text' : 'password'}
                value={apiKey}
                onChange={event => {
                  setApiKey(event.target.value);
                  markEdited();
                }}
                placeholder="输入 API Key"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                disabled={isLoading || saveState === 'saving'}
                className="connection-control"
              />
              <button
                type="button"
                className="secret-toggle"
                aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                title={showApiKey ? '隐藏 API Key' : '显示 API Key'}
                onClick={() => setShowApiKey(value => !value)}
              >
                <RiIcon
                  icon={showApiKey ? 'ri:eye-off-line' : 'ri:eye-line'}
                  width={ICON_SIZE.lg}
                  height={ICON_SIZE.lg}
                  aria-hidden="true"
                />
              </button>
            </div>
          </div>

          <div className="connection-field">
            <div className="field-label-row">
              <label htmlFor="model-name">Model</label>
            </div>
            <input
              id="model-name"
              type="text"
              value={model}
              onChange={event => {
                setModel(event.target.value);
                markEdited();
              }}
              placeholder="输入服务商提供的模型 ID"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              disabled={isLoading || saveState === 'saving'}
              className="connection-control"
            />
          </div>
        </div>

        <div className="connection-footer">
          <div className="connection-actions">
            <button
              type="submit"
              className="btn-primary connection-save"
              disabled={isLoading || saveState === 'saving'}
            >
              {saveLabel}
            </button>
            {savedConnection && (
              <button
                type="button"
                className="connection-delete"
                onClick={handleDelete}
                disabled={saveState === 'saving'}
              >
                删除连接
              </button>
            )}
          </div>

          <p className="connection-note">
            <RiIcon icon="ri:lock-2-line" width={ICON_SIZE.sm} height={ICON_SIZE.sm} aria-hidden="true" />
            API Key 只保存在当前浏览器，测试与试用请求会经本站转发。
          </p>
        </div>

        {statusMessage && (
          <p
            className={`connection-message ${statusMessage.type}`}
            role={statusMessage.type === 'error' ? 'alert' : 'status'}
          >
            {statusMessage.text}
          </p>
        )}
      </form>
    </div>
  );
}
