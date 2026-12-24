'use client';

import { useEffect, useState } from 'react';
import { adminApi, type AiRequestPage } from './admin-api';
import { AiRequestDialog, aiRequestKinds, aiRequestStatuses, requestTime } from './AiRequestDialog';
import styles from './admin.module.css';

interface Queue { paused: boolean; queued: number; running: number; historical: number }
interface HistoryStats { pending: number; failed: number; queued: number; processing: number }

function beijingDay(daysAgo: number) {
  return new Date(Date.now() + 8 * 3600000 - daysAgo * 86400000).toISOString().slice(0, 10);
}

export function AiQueuePanel({ active }: { active: boolean }) {
  const [queue, setQueue] = useState<Queue | null>(null);
  const [requests, setRequests] = useState<AiRequestPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmHistory, setConfirmHistory] = useState(false);
  const [from, setFrom] = useState(() => beijingDay(6));
  const [to, setTo] = useState(() => beijingDay(0));
  const [stats, setStats] = useState<HistoryStats | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyResult, setHistoryResult] = useState('');
  const [checking, setChecking] = useState(false);

  async function checkHistory() {
    setChecking(true); setHistoryError(''); setStats(null);
    try {
      setStats(await adminApi<HistoryStats>(`admin/ai/history?${new URLSearchParams({ from, to })}`, ''));
    } catch (problem) {
      setHistoryError(problem instanceof Error ? problem.message : '历史统计读取失败');
    } finally { setChecking(false); }
  }

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function load() {
      try {
        const [nextQueue, nextRequests] = await Promise.all([
          adminApi<Queue>('admin/ai/queue', ''),
          adminApi<AiRequestPage>(`admin/ai/requests?page=${page}`, ''),
        ]);
        if (cancelled) return;
        setQueue(nextQueue); setError('');
        if (page > nextRequests.totalPages) { setPage(nextRequests.totalPages); return; }
        setRequests(nextRequests);
      } catch (problem) {
        if (!cancelled) setError(problem instanceof Error ? problem.message : '请求记录读取失败');
      } finally {
        if (!cancelled) {
          setLoading(false);
          if (page === 1) timer = setTimeout(() => void load(), 3000);
        }
      }
    }
    void load();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [active, page, revision]);

  function refresh() { setLoading(true); setRevision(value => value + 1); }
  function turnPage(next: number) { setLoading(true); setError(''); setPage(next); }
  async function action(path: string, body: unknown, method: string) {
    setBusy(true); setError('');
    try {
      const result = await adminApi<Queue & { prepared?: number }>(path, '', body, method);
      setQueue(result);
      if (result.prepared !== undefined) setHistoryResult(`${from} 至 ${to} 已准备 ${result.prepared} 条新闻，已排队和已完成的新闻不会重复提交。`);
      setConfirmHistory(false); refresh();
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : '队列操作失败';
      if (path === 'admin/ai/history') { setHistoryError(message); setStats(null); }
      else setError(message);
    }
    finally { setBusy(false); }
  }

  return <section className={styles.card}>
    <div className={styles.sectionTitle}><h2>队列与请求记录</h2>
      <button type="button" disabled={loading} onClick={refresh}>{loading ? '读取中…' : '刷新记录'}</button></div>
    {queue && <>
      <p>{queue.paused ? '队列已暂停' : '队列运行中'} · 排队 {queue.queued} · 处理中 {queue.running} · 历史积压 {queue.historical}</p>
      <div className={styles.actions}>
        <button type="button" disabled={busy} onClick={() => void action('admin/ai/queue', { paused: !queue.paused }, 'PUT')}>{queue.paused ? '继续队列' : '暂停队列'}</button>
        <button type="button" disabled={busy || confirmHistory} onClick={() => { setConfirmHistory(true); setHistoryResult(''); void checkHistory(); }}>处理历史未完成新闻</button>
      </div>
      {historyResult && <p role="status">{historyResult}</p>}
      {confirmHistory && <div className={styles.notice}>
        <p>按北京时间的发布日期筛选，包含首尾两天。无发布时间时按首次发现时间。</p>
        <div className={styles.actions}>
          <label>开始日期<input type="date" value={from} max={to} disabled={busy || checking} onChange={e => { setFrom(e.target.value); setStats(null); setHistoryError(''); }} /></label>
          <label>结束日期<input type="date" value={to} min={from} disabled={busy || checking} onChange={e => { setTo(e.target.value); setStats(null); setHistoryError(''); }} /></label>
          <button type="button" disabled={busy || checking || !from || !to || from > to} onClick={() => void checkHistory()}>{checking ? '统计中…' : '统计所选时段'}</button>
        </div>
        {from > to && to && <p role="alert">开始日期不能晚于结束日期</p>}
        {stats && <p role="status">待处理 <strong>{stats.pending}</strong> 条（含失败 {stats.failed} 条） · 已排队 {stats.queued} 条 · 处理中 {stats.processing} 条</p>}
        {historyError && <p role="alert" className={styles.error}>{historyError}</p>}
        <p>只提交所选时段内的待处理新闻，每批最多 3 条，按请求次数计入每日额度。已排队任务照常执行。</p>
        <div className={styles.formActions}>
          <button type="button" disabled={busy || checking} onClick={() => setConfirmHistory(false)}>取消</button>
          <button type="button" className={styles.primary} disabled={busy || checking || !stats?.pending} onClick={() => void action('admin/ai/history', { from, to }, 'POST')}>{busy ? '准备中…' : '启动历史处理'}</button>
        </div>
      </div>}
    </>}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <div className={styles.requestList} aria-label="AI 实际请求记录" aria-busy={loading}>
      {requests?.items.map(request => <article key={request.id} className={styles.requestRow}>
        <div><strong>{aiRequestKinds[request.kind] || request.kind}</strong><span className={styles.requestStatus} data-status={request.status}>{aiRequestStatuses[request.status] || request.status}</span>
          <small>{requestTime(request.startedAt)} · {request.model} · 第 {request.attempt} 次尝试{request.elapsedMs !== null ? ` · ${(request.elapsedMs / 1000).toFixed(1)} 秒` : ''}</small></div>
        <button type="button" aria-haspopup="dialog" aria-label={`查看${requestTime(request.startedAt)}的${aiRequestKinds[request.kind] || request.kind}请求详情`} onClick={() => setSelectedId(request.id)}>查看详情</button>
      </article>)}
      {!requests && loading && <p role="status">正在读取请求记录…</p>}
      {requests && !requests.items.length && <p>暂无实际请求记录。</p>}
    </div>
    {requests && <nav className={`${styles.actions} ${styles.requestPagination}`} aria-label="请求记录分页">
      <span>共 {requests.total} 次 · 第 {requests.page} / {requests.totalPages} 页 · 保留 {requests.retentionDays ?? 7} 天</span>
      <button type="button" disabled={loading || page <= 1} onClick={() => turnPage(page - 1)}>上一页</button>
      <button type="button" disabled={loading || page >= requests.totalPages} onClick={() => turnPage(page + 1)}>下一页</button>
    </nav>}
    {selectedId && <AiRequestDialog key={selectedId} id={selectedId} onClose={() => setSelectedId(null)} />}
  </section>;
}
