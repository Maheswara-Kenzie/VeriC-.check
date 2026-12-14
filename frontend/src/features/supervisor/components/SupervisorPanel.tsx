import { useCallback, useEffect, useState } from 'react'
import { getPendingApprovals, submitDecision } from '../api'
import type { Inspection } from '../../inspections/types'
import DecisionModal from './DecisionModal'
import NotificationToast, { type Notification } from '../../../components/NotificationToast'

export default function SupervisorPanel() {
  const [items, setItems] = useState<Inspection[]>([])
  const [selected, setSelected] = useState<Inspection | null>(null)
  const [error, setError] = useState('')
  const [notification, setNotification] = useState<Notification | null>(null)
  const dismissNotification = useCallback(() => setNotification(null), [])
  const refresh = useCallback(async () => { try { setItems(await getPendingApprovals()); setError('') } catch (reason) { setError((reason as Error).message) } }, [])
  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => void refresh(), 1800)
    return () => window.clearInterval(timer)
  }, [refresh])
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
    }
    catch (reason) { setError((reason as Error).message) }
  }
  return <div className="space-y-5">
    <NotificationToast notification={notification} onDismiss={dismissNotification} />
    <section className="panel panel-soft flex items-center justify-between gap-4"><div><p className="eyebrow">Human-in-the-loop</p><h2 className="section-title">Antrean Supervisor</h2><p className="muted mt-1">Tinjau hasil BORDERLINE atau FAIL sebelum graph melanjutkan inspeksi.</p></div><button className="button-secondary" onClick={() => void refresh()}>Muat ulang</button></section>
    {error && <div role="alert" className="notice notice-red">{error}</div>}
    {items.length === 0 ? <section className="panel panel-soft empty-state"><span className="empty-icon">✓</span><h3>Tidak ada persetujuan tertunda</h3><p className="muted">Kasus baru muncul di sini saat hasil BORDERLINE atau FAIL menahan graph.</p></section> : <section className="grid gap-4 lg:grid-cols-2">{items.map(item => {
      const ticket = item.approvals.find(approval => !approval.decision)
      const stepLog = item.step_logs.find(log => log.step_number === ticket?.step_number)
      return <article key={item.id} className="panel space-y-4"><div className="flex justify-between gap-3"><div><p className="eyebrow">Batch {item.batch_number}</p><h3 className="font-semibold text-neutral-900">{item.serial_number}</h3><p className="muted mt-1">{item.sku_code} · langkah {ticket?.step_number}</p></div><span className={`verdict verdict-${stepLog?.verdict.toLowerCase() ?? 'borderline'}`}>{stepLog?.verdict ?? 'BORDERLINE'}</span></div><p className="text-sm leading-6 text-neutral-700">{ticket?.escalation_reason}</p><button className="button-primary w-full" onClick={() => setSelected(item)}>Buka tinjauan</button></article>
    })}</section>}
    {selected && <DecisionModal inspection={selected} onClose={() => setSelected(null)} onDecide={decide} />}
  </div>
}
