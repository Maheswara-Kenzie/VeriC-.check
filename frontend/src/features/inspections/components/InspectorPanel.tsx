import { useCallback, useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../../../lib/api'
import NotificationToast, { type Notification } from '../../../components/NotificationToast'
import { loadInspection, restartRework, startInspection, submitInspectionStep } from '../api'
import type { Inspection, SopStep } from '../types'
import StartForm from './StartForm'
import StepForm from './StepForm'
import ReasoningTrace from './ReasoningTrace'

const ACTIVE_SESSION_KEY = 'vericheck:staff-session-id'

function decisionNotification(inspection: Inspection): Notification | null {
  const approval = [...inspection.approvals].reverse().find(item => item.decision)
  if (!approval?.decision) return null
  if (approval.decision === 'APPROVED_PASS') return { tone: 'success', message: `Supervisor menyetujui langkah QC untuk ${inspection.serial_number}. Lanjutkan pemeriksaan.` }
  if (approval.decision === 'SEND_TO_REWORK') return { tone: 'warning', message: `Supervisor mengirimi Anda rework untuk ${inspection.serial_number}.` }
  if (approval.decision === 'REJECTED_SCRAP') return { tone: 'danger', message: `Supervisor menolak unit ${inspection.serial_number}.` }
  return null
}

export default function InspectorPanel() {
  const [steps, setSteps] = useState<SopStep[]>([])
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [error, setError] = useState('')
  const [reworkBusy, setReworkBusy] = useState(false)
  const [notification, setNotification] = useState<Notification | null>(null)

  useEffect(() => {
    api<{ sku_code: string; sop_steps: SopStep[] }[]>('/api/products')
      .then(items => setSteps(items.find(item => item.sku_code === 'ELC-PSU-12V')?.sop_steps ?? []))
      .catch(reason => setError(reason.message))
    const savedId = window.localStorage.getItem(ACTIVE_SESSION_KEY)
    if (savedId) void loadInspection(Number(savedId)).then(setInspection).catch(() => window.localStorage.removeItem(ACTIVE_SESSION_KEY))
  }, [])

  useEffect(() => {
    if (!inspection) return
    window.localStorage.setItem(ACTIVE_SESSION_KEY, String(inspection.id))
    const approval = [...inspection.approvals].reverse().find(item => item.decision)
    const marker = approval ? `${approval.id}:${approval.decision}:${approval.decided_at ?? ''}` : 'none'
    const key = `vericheck:last-decision:${inspection.id}`
    const previous = window.localStorage.getItem(key)
    if (approval && previous !== marker) setNotification(decisionNotification(inspection))
    if (previous !== marker) window.localStorage.setItem(key, marker)
  }, [inspection])

  const sessionId = inspection?.id
  useEffect(() => {
    if (sessionId === undefined) return
    let active = true
    const refresh = async () => {
      try {
        const latest = await loadInspection(sessionId)
        if (active) setInspection(latest)
      } catch {
        // Keep current session visible during temporary API interruptions.
      }
    }
    const timer = window.setInterval(() => void refresh(), 1800)
    return () => { active = false; window.clearInterval(timer) }
  }, [sessionId])

  const activeStep = useMemo(() => inspection && steps[inspection.current_step - 1], [inspection, steps])
  const dismissNotification = useCallback(() => setNotification(null), [])

  async function start(input: { sku_code: string; batch_number: string; serial_number: string; total_batch_units: number }) {
    setError('')
    try { setInspection(await startInspection(input)) } catch (reason) {
      if (reason instanceof ApiError && typeof reason.detail === 'object' && reason.detail && 'existing_session' in reason.detail) {
        setInspection(reason.detail.existing_session as Inspection)
      } else setError((reason as Error).message)
    }
  }

  async function send(value: boolean | number | string, notes: string) {
    if (!inspection) return
    setError('')
    try { setInspection(await submitInspectionStep(inspection.id, { step_number: inspection.current_step, input_value: value, inspector_notes: notes })) }
    catch (reason) { setError((reason as Error).message); setInspection(await loadInspection(inspection.id).catch(() => inspection)) }
  }

  async function beginRework() {
    if (!inspection) return
    setError('')
    setReworkBusy(true)
    try { setInspection(await restartRework(inspection.id)) }
    catch (reason) { setError((reason as Error).message) }
    finally { setReworkBusy(false) }
  }

  function clearInspection() {
    window.localStorage.removeItem(ACTIVE_SESSION_KEY)
    setInspection(null)
  }

  return <div className="space-y-5">
    <NotificationToast notification={notification} onDismiss={dismissNotification} />
    {!inspection && <StartForm onStart={start} />}
    {inspection && <>
      <section className="panel flex flex-wrap items-center justify-between gap-4">
        <div><p className="eyebrow">Sesi inspeksi · #{inspection.id}</p><h2 className="section-title">{inspection.serial_number}</h2><p className="muted mt-1">{inspection.sku_code} · batch {inspection.batch_number}</p></div>
        <div className="flex gap-2"><span className="status-pill">{inspection.status}</span><button className="button-quiet" onClick={clearInspection}>Sesi baru</button></div>
      </section>
      {inspection.label_unlocked && <section className="label-card" aria-label="Label QC PASSED"><span>VERIFIKASI SELESAI</span><strong>QC PASSED</strong><small>{inspection.serial_number} · {inspection.sku_code}</small></section>}
      {inspection.status === 'PENDING_APPROVAL' && <div className="notice notice-amber">Sesi menunggu keputusan Supervisor. Langkah berikutnya terkunci sampai persetujuan diberikan.</div>}
      {inspection.status === 'REWORK' && <div className="panel space-y-4"><div className="notice notice-amber">Supervisor meminta pengerjaan ulang. Periksa ulang semua langkah SOP dari awal; riwayat sebelumnya tetap tersimpan.</div><button className="button-primary w-full" disabled={reworkBusy} onClick={() => void beginRework()}>{reworkBusy ? 'Membuka sesi rework…' : 'Mulai pengerjaan ulang'}</button></div>}
      {inspection.status === 'REJECTED' && <div className="notice notice-red">Sesi berstatus REJECTED. Label QC tetap terkunci; WMS tetap QUARANTINE.</div>}
      {activeStep && inspection.status === 'IN_PROGRESS' && <StepForm key={`${inspection.id}-${activeStep.step_number}`} step={activeStep} onSubmit={send} />}
      {!activeStep && inspection.status === 'IN_PROGRESS' && <div className="notice notice-green">Semua langkah SOP selesai. Memproses status label.</div>}
      <ReasoningTrace inspection={inspection} />
    </>}
    {error && <div role="alert" className="notice notice-red">{error}</div>}
    {!inspection && steps.length > 0 && <section className="panel panel-soft"><p className="eyebrow">SOP aktif · ELC-PSU-12V</p><h2 className="section-title mb-4">Urutan pemeriksaan</h2><ol className="grid gap-2 sm:grid-cols-2">{steps.map(step => <li key={step.step_number} className="sop-item"><span>{step.step_number.toString().padStart(2, '0')}</span>{step.title}</li>)}</ol></section>}
  </div>
}
