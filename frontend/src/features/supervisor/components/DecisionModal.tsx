import { useCallback, useEffect, useRef, useState } from 'react'
import type { Inspection } from '../../inspections/types'

type Props = { inspection: Inspection; onClose: () => void; onDecide: (decision: string, notes: string) => Promise<void> }

export default function DecisionModal({ inspection, onClose, onDecide }: Props) {
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const requestClose = useCallback(() => {
    if (busy) return
    if (notes.trim()) setConfirmDiscard(true)
    else onClose()
  }, [busy, notes, onClose])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const handleCancel = (event: Event) => { event.preventDefault(); if (confirmDiscard) setConfirmDiscard(false); else requestClose() }
    dialog.addEventListener('cancel', handleCancel)
    return () => dialog.removeEventListener('cancel', handleCancel)
  }, [confirmDiscard, requestClose])

  async function decide(decision: string) {
    setBusy(true)
    try { await onDecide(decision, notes) }
    finally { setBusy(false) }
  }

  const ticket = inspection.approvals.find(item => !item.decision)
  return <dialog ref={dialogRef} className="modal decision-dialog" aria-labelledby="decision-title" onMouseDown={event => { if (event.target === event.currentTarget) requestClose() }}>
    <div className="section-heading"><div><p className="eyebrow">Human-in-the-loop · sesi #{inspection.id}</p><h2 id="decision-title" className="section-title">Tinjau hasil QC</h2></div><button className="button-secondary" onClick={requestClose}>Tutup</button></div>
    <p className="muted">{inspection.serial_number} · langkah {ticket?.step_number ?? inspection.current_step}</p>
    <div className="notice notice-warning">{ticket?.escalation_reason ?? 'Hasil membutuhkan tinjauan Supervisor.'}</div>
    <label className="field"><span>Catatan keputusan</span><textarea rows={3} value={notes} onChange={event => setNotes(event.target.value)} placeholder="Tulis alasan keputusan untuk audit." /></label>
    <div className="decision-actions">
      <button disabled={busy} className="button-primary" onClick={() => void decide('APPROVED_PASS')}>Setujui langkah</button>
      <button disabled={busy} className="button-warning" onClick={() => void decide('SEND_TO_REWORK')}>Kirim rework</button>
      <button disabled={busy} className="button-danger" onClick={() => void decide('REJECTED_SCRAP')}>Tolak / scrap</button>
    </div>
    {confirmDiscard && <div className="confirm-scrim"><section className="confirm-dialog" role="alertdialog" aria-modal="true" aria-labelledby="discard-title" aria-describedby="discard-copy"><h3 id="discard-title">Buang catatan keputusan?</h3><p id="discard-copy">Catatan belum dikirim. Jika dialog ditutup, catatan ini akan hilang.</p><div className="confirm-actions"><button autoFocus className="button-secondary" onClick={() => setConfirmDiscard(false)}>Kembali</button><button className="button-danger" onClick={onClose}>Buang catatan</button></div></section></div>}
  </dialog>
}
