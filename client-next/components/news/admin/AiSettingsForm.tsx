'use client';

import { useState } from 'react';
import { adminApi, type AiSettings, type SaveSettings } from './admin-api';
import styles from './admin.module.css';

export function AiSettingsForm({ initial, busy, onSave }: { initial: AiSettings; busy: boolean; onSave: SaveSettings }) {
  const [draft, setDraft] = useState(initial);
  const [apiKey, setApiKey] = useState('');
  const [dailyLimit, setDailyLimit] = useState(() => String(initial.dailyLimit));
  const [models, setModels] = useState<string[] | null>(null);
  const [modelsLoading, setModelsLoading] = useState(false); const [modelsError, setModelsError] = useState('');
  const change = <K extends keyof AiSettings>(key: K, value: AiSettings[K]) => setDraft(old => ({ ...old, [key]: value }));
  function clearModels() { setModels(null); setModelsError(''); }
  function selectProvider(providerId: string) {
    const provider = initial.providers.find(item => item.id === providerId);
    setApiKey(''); clearModels();
    setDraft(old => ({ ...old, providerId, providerName: provider?.name ?? '', protocol: provider?.protocol ?? 'responses',
      baseUrl: provider?.baseUrl ?? '', model: provider?.model ?? '', keyConfigured: provider?.keyConfigured ?? false }));
  }
  async function refreshModels() {
    setModelsLoading(true); setModelsError(''); setModels(null);
    try { const result = await adminApi<{ models: string[] }>('admin/ai/models', '', { providerId: draft.providerId, baseUrl: draft.baseUrl, apiKey }, 'POST'); setModels(result.models); }
    catch (error) { setModelsError(error instanceof Error ? error.message : '无法获取模型列表'); }
    finally { setModelsLoading(false); }
  }
  return <form className={`${styles.card} ${styles.compact}`} onSubmit={async event => {
    event.preventDefault();
    if (modelsLoading) return;
    const limit = Number(dailyLimit);
    if (!dailyLimit.trim() || !Number.isInteger(limit)) return;
    const result = await onSave('admin/ai', { providerId: draft.providerId, providerName: draft.providerName, enabled: draft.enabled, protocol: draft.protocol, baseUrl: draft.baseUrl, model: draft.model, dailyLimit: limit, instructions: draft.instructions, apiKey, intervalMs: draft.intervalMs, autoAnalyzeNew: draft.autoAnalyzeNew, newsOutputTokens: draft.newsOutputTokens });
    if (result) { setDraft(result.ai); setApiKey(''); }
  }}>
    <div className={styles.sectionTitle}><h2>模型设置</h2><label className={styles.check}><input type="checkbox" checked={draft.enabled} onChange={e => change('enabled', e.target.checked)} />启用 AI</label></div>
    <div className={styles.fields}>
      <label>模型商
        <select value={draft.providerId} disabled={busy || modelsLoading} onChange={e => selectProvider(e.target.value)}>
          {initial.providers.map(p => <option key={p.id} value={p.id}>{p.name}{p.id === initial.providerId ? '（当前）' : ''}</option>)}
          <option value="">＋ 新增模型商</option>
        </select>
      </label>
      <label>模型商名称<input required maxLength={200} value={draft.providerName} disabled={busy || modelsLoading} onChange={e => change('providerName', e.target.value)} /></label>
      <label>接口协议
        <select value={draft.protocol} disabled={busy || modelsLoading} onChange={e => change('protocol', e.target.value === 'chat-completions' ? 'chat-completions' : 'responses')}>
          <option value="responses">Responses</option>
          <option value="chat-completions">Chat Completions</option>
        </select>
      </label>
      <label>接口地址（Base URL）<input type="url" required value={draft.baseUrl} disabled={busy || modelsLoading} onChange={e => { change('baseUrl', e.target.value); clearModels(); }} /><small>填写服务根地址（如以 /v1 结尾），程序会自动追加 {draft.protocol === 'chat-completions' ? '/chat/completions' : '/responses'}。</small></label>
      <label>API Key · {draft.keyConfigured ? '已配置' : '未配置'}<input id="ai-api-key" type="password" autoComplete="new-password" value={apiKey} maxLength={1000} disabled={busy || modelsLoading} onChange={e => { setApiKey(e.target.value); clearModels(); }} placeholder="沿用同一服务时可留空" /></label>
      <div className={`${styles.secretField} ${styles.wide}`}>
        <label htmlFor="ai-model">模型</label><div className={styles.inputAction}><input id="ai-model" list="ai-model-list" required value={draft.model} maxLength={200} disabled={busy || modelsLoading} onChange={e => change('model', e.target.value)} /><button type="button" disabled={busy || modelsLoading || !draft.baseUrl.trim() || !apiKey.trim() && !draft.keyConfigured} onClick={() => void refreshModels()}>{modelsLoading ? '获取中…' : '获取模型'}</button></div>
        <datalist id="ai-model-list">{models?.map(model => <option key={model} value={model} />)}</datalist>
        {models && <small role="status">{models.length ? `已获取 ${models.length} 个模型。请选择支持所选协议和 JSON 输出的模型。` : '列表为空，请手动填写模型 ID。'}</small>}
        {modelsError && <p className={styles.error} role="alert">{modelsError} 目录查询（GET /models）独立于生成请求，仍可手动填写模型 ID 并保存。</p>}
      </div>
      <label>每日调用上限（UTC）<input type="number" min={0} max={100000} required value={dailyLimit} onChange={e => setDailyLimit(e.target.value)} /><small>失败也计入额度。</small></label>
      <label>请求间隔（毫秒）<input type="number" min={0} max={60000} required value={draft.intervalMs} onChange={e => change('intervalMs', Number(e.target.value))} /><small>上次请求完成后开始计时。</small></label>
      <label>新闻输出预算（tokens）<input type="number" min={1024} max={32768} required value={draft.newsOutputTokens} onChange={e => change('newsOutputTokens', Number(e.target.value))} /><small>含推理与最终输出，默认 8192。</small></label>
      <div className={styles.fieldToggle}><label className={styles.check}><input type="checkbox" checked={draft.autoAnalyzeNew} onChange={e => change('autoAnalyzeNew', e.target.checked)} />自动分析新增内容</label></div>
    </div>
    <details className={styles.details}><summary>筛选指令与输出协议</summary>
      <label className={styles.fullField}>额外筛选指令<textarea rows={3} maxLength={4000} value={draft.instructions} onChange={e => change('instructions', e.target.value)} placeholder="例如：优先关注政策动向和突发事件。" /></label>
      <details><summary>基础提示词与 JSON 协议</summary><pre tabIndex={0}>{initial.protocolPrompt}</pre></details>
    </details>
    <div className={styles.formActions}><span>保存后新请求使用所选模型商。每日额度和队列由所有模型商共享。</span><button className={styles.primary} disabled={busy || modelsLoading} type="submit">{busy ? '保存中…' : draft.providerId === initial.providerId ? '保存 AI 配置' : '保存并切换模型商'}</button></div>
  </form>;
}
