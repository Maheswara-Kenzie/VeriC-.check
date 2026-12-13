import { useState } from 'react'
import type { Inspection } from '../../inspections/types'

type Props = { inspection: Inspection; onClose: () => void; onDecide: (decision: string, notes: string) => Promise<void> }

export default function DecisionModal({ inspection, onClose, onDecide }: Props) {
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  async function decide(decision: string) { setBusy(true); try { await onDecide(decision, notes) } finally { setBusy(false) } }
  const ticket = inspection.approvals.find(item => !item.decision)
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) onClose() }}>
    <section className="modal panel" role="dialog" aria-modal="true" aria-labelledby="decision-title">
      <div className="flex items-start justify-between gap-4"><div><p className="eyebrow">Human-in-the-loop · sesi #{inspection.id}</p><h2 id="decision-title" className="section-title">Tinjau borderline</h2></div><button className="button-quiet" aria-label="Tutup dialog" onClick={onClose}>Tutup</button></div>
      <p className="muted">{inspection.serial_number} · langkah {ticket?.step_number ?? inspection.current_step}</p>
      <div className="notice notice-amber">{ticket?.escalation_reason ?? 'Hasil membutuhkan tinjauan Supervisor.'}</div>
      <label className="field"><span>Catatan keputusan</span><textarea rows={3} value={notes} onChange={event => setNotes(event.target.value)} placeholder="Tulis alasan keputusan untuk audit." /></label>
      <div className="grid gap-2 sm:grid-cols-3">
        <button disabled={busy} className="button-primary" onClick={() => decide('APPROVED_PASS')}>Setujui langkah</button>
        <button disabled={busy} className="button-secondary" onClick={() => decide('SEND_TO_REWORK')}>Kirim rework</button>
        <button disabled={busy} className="button-danger" onClick={() => decide('REJECTED_SCRAP')}>Tolak / scrap</button>
      </div>
    </section>
  </div>
}
