'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { beginRead, finishRead, visibleRead } from '@/lib/practice-history-read'

type Job = {
  id: string
  language: string
  state: string
  verdict: string | null
  source?: string
  createdAt: string
  diagnostics?: string
  result?: { passed: number; total: number; timeMs: number | null; memoryKb: number | null }
}
type History = { rows: Job[]; page: number; totalPages: number }
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export default function PracticeHistoryPage() {
  const { user, loading } = useAuth()
  if (loading) return <p role="status">Loading account…</p>
  if (!user)
    return (
      <main className="p-6">
        <Link href="/login">Sign in to view your private history</Link>
      </main>
    )
  // Mount private state for exactly one signed-in subject. A different
  // account cannot inherit a previous subject's selected source or rows.
  return <OwnedHistory key={user.id} ownerId={user.id} />
}

function OwnedHistory({ ownerId }: { ownerId: string }) {
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [history, setHistory] = useState(() => beginRead<History>('', 0))
  const [detail, setDetail] = useState(() => beginRead<Job>('', 0))
  const listSerial = useRef(0)
  const detailSerial = useRef(0)
  const detailAbort = useRef<AbortController | null>(null)
  const listScope = ownerId + ':page:' + page
  const detailScope = ownerId + ':job:' + (selectedId ?? '')
  const list = visibleRead(history, listScope)
  const job = visibleRead(detail, detailScope)
  const open = useCallback(async (id: string) => {
    if (!uuid.test(id)) return
    const scope = ownerId + ':job:' + id
    detailAbort.current?.abort()
    const controller = new AbortController()
    detailAbort.current = controller
    const serial = ++detailSerial.current
    setSelectedId(id)
    setDetail(beginRead<Job>(scope, serial))
    try {
      const response = await api.get<Job>(`/practice/jobs/${id}`, { signal: controller.signal })
      if (controller.signal.aborted || serial !== detailSerial.current) return
      if (response.data?.id !== id) throw new Error('Unexpected result')
      setDetail(previous => finishRead(previous, scope, serial, response.data))
      const url = new URL(window.location.href)
      url.searchParams.set('job', id)
      window.history.replaceState(null, '', url)
    } catch {
      if (!controller.signal.aborted && serial === detailSerial.current)
        setDetail(previous => finishRead(previous, scope, serial, null))
    }
  }, [ownerId])

  useEffect(() => {
    const controller = new AbortController()
    const serial = ++listSerial.current
    setHistory(beginRead<History>(listScope, serial))
    void api.get<History>('/practice/history', { params: { page, limit: 20 }, signal: controller.signal })
      .then(response => {
        if (controller.signal.aborted || serial !== listSerial.current) return
        const data = response.data
        if (!data || data.page !== page || !Array.isArray(data.rows) || data.rows.length > 20 ||
            !Number.isSafeInteger(data.totalPages) || data.totalPages < 0)
          throw new Error('Unexpected history page')
        setHistory(previous => finishRead(previous, listScope, serial, data))
      })
      .catch(() => {
        if (!controller.signal.aborted && serial === listSerial.current)
          setHistory(previous => finishRead(previous, listScope, serial, null))
      })
    return () => controller.abort()
  }, [listScope, page, retry])

  useEffect(() => {
    const id = new URL(window.location.href).searchParams.get('job')
    if (id && uuid.test(id)) void open(id)
    return () => {
      detailAbort.current?.abort()
      detailSerial.current++
    }
  }, [open])

  return (
    <main className="max-w-5xl mx-auto p-4 space-y-4">
      <h1 className="text-3xl font-bold">Your practice history</h1>
      <p>History remains available after a problem is withdrawn.</p>
      {list.status === 'loading' && <p role="status">Loading practice history…</p>}
      {list.status === 'error' && (
        <div>
          <p role="alert">History could not be loaded.</p>
          <button type="button" className="underline" onClick={() => setRetry(n => n + 1)}>Retry history</button>
        </div>
      )}
      {list.status === 'ready' && list.data?.rows.length === 0 && (
        <p role="status">{page === 1 ? 'No practice history yet.' : 'This history page is empty. Return to an earlier page.'}</p>
      )}
      {list.status === 'ready' && list.data && list.data.rows.length > 0 && (
        <ul>
          {list.data.rows.map(j => (
            <li key={j.id}>
              <button className="underline p-2" onClick={() => void open(j.id)}>
                {j.language} · {j.verdict ?? j.state} · {new Date(j.createdAt).toLocaleString()}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-4">
        <button disabled={page <= 1 || list.status === 'loading'} onClick={() => setPage(p => p - 1)}>
          Previous
        </button>
        <span>Page {page}</span>
        <button disabled={list.status !== 'ready' || !list.data || page >= list.data.totalPages} onClick={() => setPage(p => p + 1)}>
          Next
        </button>
      </div>
      {selectedId && job.status === 'loading' && <p role="status">Loading selected job…</p>}
      {selectedId && job.status === 'error' && (
        <div>
          <p role="alert">This job is unavailable or belongs to another account.</p>
          <button type="button" className="underline" onClick={() => void open(selectedId)}>Retry selected job</button>
        </div>
      )}
      {job.status === 'ready' && job.data && (
        <article className="border p-3 space-y-3">
          <h2>Server status: {job.data.verdict ?? job.data.state}</h2>
          <p>{job.data.language} · {new Date(job.data.createdAt).toLocaleString()}</p>
          <button onClick={() => void open(job.data!.id)}>Refresh job</button>
          {job.data.result && (
            <p>
              Passed {job.data.result.passed}/{job.data.result.total}. CPU{' '}
              {job.data.result.timeMs ?? 'unavailable'} ms; peak sandbox memory{' '}
              {job.data.result.memoryKb ?? 'unavailable'} KiB.
            </p>
          )}
          <pre className="overflow-auto">{job.data.source}</pre>
          {job.data.diagnostics && <pre className="overflow-auto">{job.data.diagnostics}</pre>}
        </article>
      )}
    </main>
  )
}
