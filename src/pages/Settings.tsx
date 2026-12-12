import { useEffect, useState, type FormEvent } from 'react';
import { Icon as RiIcon } from '@iconify/react';
import { AI_ENDPOINT_PRESETS, getAIEndpointPreset } from '../config/aiEndpoints';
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

export default function Settings() {
  useNoIndex();
  const { user } = useAuth();
  const defaultPreset = getAIEndpointPreset(aiConnectionService.getDefaultEndpointId()) || AI_ENDPOINT_PRESETS[0];
  const [isLoading, setIsLoading] = useState(true);
  const [endpointId, setEndpointId] = useState(defaultPreset.id);
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState(defaultPreset.models[0] || '');
  const [showApiKey, setShowApiKey] = useState(false);
  const [savedConnection, setSavedConnection] = useState<AIConnectionConfig | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [statusMessage, setStatusMessage] = useState<StatusMessage | null>(null);
  const endpoint = getAIEndpointPreset(endpointId) || defaultPreset;

  useEffect(() => {
    let active = true;
    void aiConnectionService.load()
      .then(connection => {
        if (!active) return;
        setSavedConnection(connection);
        if (!connection) return;
        const preset = getAIEndpointPreset(connection.endpointId);
        if (!preset) return;
        setEndpointId(preset.id);
        setModel(connection.model);
        setApiKey(connection.apiKey);
        setHasUnsavedChanges(false);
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

  function handleEndpointChange(nextEndpointId: string) {
    const nextEndpoint = getAIEndpointPreset(nextEndpointId);
    if (!nextEndpoint) return;
    setEndpointId(nextEndpoint.id);
    setModel(nextEndpoint.models[0] || '');
    setHasUnsavedChanges(true);
    setSaveState('idle');
    setStatusMessage(null);
    if (savedConnection?.endpointId !== nextEndpoint.id) {
      setApiKey('');
    }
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
      const saved = await aiConnectionService.save({
        endpointId: endpoint.id,
        apiKey,
        model,
      });
      setSavedConnection(saved);
      setApiKey(saved.apiKey);
      setModel(saved.model);
      setHasUnsavedChanges(false);

      if (!user) {
        setSaveState('success');
        setStatusMessage({
          type: 'success',
          text: '连接已保存在当前浏览器。登录后可立即测试连接。',
        });
        return;
      }

      const idToken = await user.getIdToken();
      const result = await aiConnectionService.test(saved, idToken);
      if (!result.ok) {
        setSaveState('error');
        setStatusMessage({
          type: 'error',
          text: `连接已保存，但测试失败：${result.error}`,
        });
        return;
      }

      setSaveState('success');
      setStatusMessage({
        type: 'success',
        text: `连接成功，${saved.endpointLabel} 可正常返回内容。`,
      });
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
    const confirmed = window.confirm(
      `确定要删除 ${savedConnection.endpointLabel} 的连接吗？\n\n` +
      'API Key 和 Model 设置将从当前浏览器永久删除。',
    );
    if (!confirmed) return;

    setSaveState('saving');
    setStatusMessage(null);
    try {
      await aiConnectionService.remove();
      setSavedConnection(null);
      setApiKey('');
      setEndpointId(defaultPreset.id);
      setModel(defaultPreset.models[0] || '');
      setShowApiKey(false);
      setHasUnsavedChanges(false);
      setSaveState('success');
      setStatusMessage({ type: 'success', text: '连接与 API Key 已从当前浏览器删除。' });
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
        title="模型设置 — Prompt Kit"
        description="使用 API URL、API Key 与 Model 配置个人模型连接。"
        canonical="https://www.205011.xyz/settings"
      />

      <header className="settings-header">
        <div>
          <h1>模型设置</h1>
          <p>选择 API URL，填写 API Key 与 Model，即可在试用页使用自己的模型。</p>
        </div>
        <p className="settings-privacy-note">
          <RiIcon icon="ri:lock-2-line" width={14} height={14} aria-hidden="true" />
          API Key 保存在当前浏览器。在线试用和连接测试会经本站服务器转发给所选模型服务商。
        </p>
      </header>

      <form className="connection-card" onSubmit={handleSave} aria-busy={isLoading || saveState === 'saving'}>
        <div className="connection-card-head">
          <div>
            <span className="connection-kicker">个人模型连接</span>
            <h2>三个设置，直接开始</h2>
          </div>
          <span className={`connection-state${savedConnection && !hasUnsavedChanges ? ' is-saved' : ''}`}>
            {savedConnection
              ? hasUnsavedChanges ? '有未保存更改' : '已保存'
              : hasUnsavedChanges ? '未保存' : '未设置'}
          </span>
        </div>

        <div className="connection-fields">
          <div className="connection-field">
            <label htmlFor="api-endpoint">API URL</label>
            <select
              id="api-endpoint"
              value={endpoint.id}
              onChange={event => handleEndpointChange(event.target.value)}
              disabled={isLoading || saveState === 'saving'}
              className="connection-control"
            >
              {AI_ENDPOINT_PRESETS.map(preset => (
                <option key={preset.id} value={preset.id}>
                  {preset.label} · {preset.url}
                </option>
              ))}
            </select>
            <p className="field-helper">
              当前地址：<code>{endpoint.url}</code>
              <a href={endpoint.keyUrl} target="_blank" rel="noopener noreferrer">
                获取 API Key <span aria-hidden="true">↗</span>
              </a>
            </p>
          </div>

          <div className="connection-field">
            <label htmlFor="api-key">API Key</label>
            <div className="secret-input-row">
              <input
                id="api-key"
                type={showApiKey ? 'text' : 'password'}
                value={apiKey}
                onChange={event => {
                  setApiKey(event.target.value);
                  setHasUnsavedChanges(true);
                  setSaveState('idle');
                  setStatusMessage(null);
                }}
                placeholder={`输入 ${endpoint.label} API Key`}
                autoComplete="off"
                spellCheck={false}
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
                  width={18}
                  height={18}
                  aria-hidden="true"
                />
              </button>
            </div>
            <p className="field-helper">只保存在当前浏览器，不会写入账号或云端资料库。</p>
          </div>

          <div className="connection-field">
            <label htmlFor="model-name">Model</label>
            <input
              id="model-name"
              type="text"
              list="model-suggestions"
              value={model}
              onChange={event => {
                setModel(event.target.value);
                setHasUnsavedChanges(true);
                setSaveState('idle');
                setStatusMessage(null);
              }}
              placeholder="输入模型 ID"
              autoComplete="off"
              spellCheck={false}
              disabled={isLoading || saveState === 'saving'}
              className="connection-control"
            />
            <datalist id="model-suggestions">
              {endpoint.models.map(modelId => <option key={modelId} value={modelId} />)}
            </datalist>
            <p className="field-helper">可以直接输入服务商提供的任何模型 ID。</p>
          </div>
        </div>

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
              className="btn-danger connection-delete"
              onClick={handleDelete}
              disabled={saveState === 'saving'}
            >
              删除连接
            </button>
          )}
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

      <aside className="settings-help" aria-labelledby="settings-help-title">
        <RiIcon icon="ri:information-line" width={17} height={17} aria-hidden="true" />
        <div>
          <h2 id="settings-help-title">模型返回错误时</h2>
          <p>先确认 Model 仍由服务商提供，再检查 API Key 是否具有该模型的权限。URL 会与所选预设绑定，避免请求发送到未验证的地址。</p>
        </div>
      </aside>
    </div>
  );
}
