import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getPendingApprovals, submitDecision } from '../api'
import type { Inspection } from '../../inspections/types'
import DecisionModal from './DecisionModal'
import NotificationToast, { type Notification } from '../../../components/NotificationToast'

type Filter = 'ALL' | 'BORDERLINE' | 'FAIL'

export default function SupervisorPanel() {
  const [items, setItems] = useState<Inspection[]>([])
  const [selected, setSelected] = useState<Inspection | null>(null)
  const [filter, setFilter] = useState<Filter>('ALL')
  const [error, setError] = useState('')
  const [notification, setNotification] = useState<Notification | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const requestActive = useRef(false)
  const dismissNotification = useCallback(() => setNotification(null), [])
  const refresh = useCallback(async (manual = false) => {
    if (requestActive.current) return
    requestActive.current = true
    if (manual) setRefreshing(true)
    try { setItems(await getPendingApprovals()); setError('') }
    catch (reason) { setError((reason as Error).message) }
    finally { requestActive.current = false; setLoading(false); setRefreshing(false) }
  }, [])

  useEffect(() => {
    let active = true
    let timer = 0
    const poll = async () => {
      await refresh()
      if (active) timer = window.setTimeout(() => void poll(), 1800)
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [refresh])

  const filtered = useMemo(() => items.filter(item => {
    if (filter === 'ALL') return true
    const ticket = item.approvals.find(approval => !approval.decision)
    return [...item.step_logs].reverse().find(log => log.step_number === ticket?.step_number)?.verdict === filter
  }), [filter, items])

  async function decide(decision: string, notes: string) {
    if (!selected) return
    try {
      await submitDecision(selected.id, decision, notes)
      const serial = selected.serial_number
      const messages: Record<string, Notification> = {
        APPROVED_PASS: { tone: 'success', message: `Persetujuan untuk ${serial} telah dikirim ke Staf QC.` },
        SEND_TO_REWORK: { tone: 'warning', message: `Rework ${serial} telah dikirim ke Staf QC.` },
        REJECTED_SCRAP: { tone: 'danger', message: `Penolakan untuk ${serial} telah dikirim ke Staf QC.` },
      }
      setNotification(messages[decision])
      setSelected(null)
      await refresh()
    } catch (reason) { setError((reason as Error).message) }
  }

  return <div className="page-stack">
    <NotificationToast notification={notification} onDismiss={dismissNotification} />
    <section className="queue-hero">
      <div className="hero-kicker">Human-in-the-loop</div>
      <div className="section-heading"><div><h2>Antrean Supervisor</h2><p>Tinjau hasil BORDERLINE atau FAIL sebelum graph melanjutkan inspeksi.</p></div><span className="queue-count">{loading ? 'Memuat…' : `${items.length} kasus tertunda`}</span></div>
      <svg className="wave-mark" viewBox="0 0 240 18" aria-hidden="true"><path d="M2 10 C18 2 25 17 42 9 S67 3 82 10 S108 17 124 9 S150 3 166 10 S191 16 208 8 S226 5 238 10" /></svg>
      <p className="polling-note"><span className="live-indicator" /> Diperbarui otomatis setiap 1,8 detik</p>
    </section>
    <section className="filter-row" aria-label="Filter antrean persetujuan">
      <div className="filter-pills">{(['ALL', 'BORDERLINE', 'FAIL'] as const).map(item => <button key={item} className={`filter-pill ${filter === item ? 'filter-active' : ''}`} aria-pressed={filter === item} onClick={() => setFilter(item)}>{item === 'ALL' ? 'Semua' : item}</button>)}</div>
      <button className="button-secondary" onClick={() => void refresh(true)} disabled={refreshing}>{refreshing ? 'Memuat…' : 'Muat ulang'}</button>
    </section>
    {error && <div role="alert" className="notice notice-error">{error}</div>}
    {loading && <section className="panel state-panel" role="status">Memuat antrean persetujuan…</section>}
    {!loading && !error && items.length === 0 && <section className="panel state-panel"><span className="empty-icon material-symbols-outlined" aria-hidden="true">task_alt</span><h2>Tidak ada persetujuan tertunda</h2><p className="muted">Kasus baru muncul saat hasil BORDERLINE atau FAIL menahan graph.</p></section>}
    {!loading && !error && items.length > 0 && filtered.length === 0 && <section className="panel state-panel"><h2>Tidak ada kasus {filter}</h2><p className="muted">Pilih filter lain untuk melihat antrean.</p></section>}
    {filtered.length > 0 && <section className="queue-grid" aria-label="Kasus persetujuan tertunda">{filtered.map(item => {
      const ticket = item.approvals.find(approval => !approval.decision)
      const stepLog = [...item.step_logs].reverse().find(log => log.step_number === ticket?.step_number)
      const verdict = stepLog?.verdict ?? 'BORDERLINE'
      return <article key={item.id} className="queue-card">
        <div className="section-heading"><div><p className="eyebrow">Batch {item.batch_number}</p><h3>{item.serial_number}</h3><p className="muted">{item.sku_code} · langkah {ticket?.step_number}</p></div><span className={`verdict verdict-${verdict.toLowerCase()}`}>{verdict}</span></div>
        <p className="escalation-copy">{ticket?.escalation_reason}</p>
        <button className="button-primary review-button" onClick={() => setSelected(item)}>Buka tinjauan</button>
      </article>
    })}</section>}
    {selected && <DecisionModal inspection={selected} onClose={() => setSelected(null)} onDecide={decide} />}
  </div>
}
