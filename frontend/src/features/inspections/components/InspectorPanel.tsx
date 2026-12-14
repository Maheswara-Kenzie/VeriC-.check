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

export default function InspectorPanel({ onOpenReports }: { onOpenReports: () => void }) {
  const [steps, setSteps] = useState<SopStep[]>([])
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [error, setError] = useState('')
  const [reworkBusy, setReworkBusy] = useState(false)
  const [notification, setNotification] = useState<Notification | null>(null)
  const [productsLoading, setProductsLoading] = useState(true)

  useEffect(() => {
    api<{ sku_code: string; sop_steps: SopStep[] }[]>('/api/products', 'staff')
      .then(items => setSteps(items.find(item => item.sku_code === 'ELC-PSU-12V')?.sop_steps ?? []))
      .catch(reason => setError(reason.message))
      .finally(() => setProductsLoading(false))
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
    let timer = 0
    const refresh = async () => {
      try {
        const latest = await loadInspection(sessionId)
        if (active) setInspection(latest)
      } catch {
        // Keep current session visible during temporary API interruptions.
      }
      if (active) timer = window.setTimeout(() => void refresh(), 1800)
    }
    void refresh()
    return () => { active = false; window.clearTimeout(timer) }
  }, [sessionId])

  const currentAttemptLogs = useMemo(() => {
    if (!inspection) return []
    const lastRework = [...inspection.approvals].reverse().find(item => item.decision === 'SEND_TO_REWORK')
    if (!lastRework?.decided_at) return inspection.step_logs
    return inspection.step_logs.filter(log => (log.created_at ?? '') > (lastRework.decided_at ?? ''))
  }, [inspection])
  const currentStep = inspection ? steps[inspection.current_step - 1] : undefined
  const lastReworkAt = inspection ? [...inspection.approvals].reverse().find(item => item.decision === 'SEND_TO_REWORK')?.decided_at ?? '' : ''
  const completedSteps = inspection ? new Set([
    ...currentAttemptLogs.filter(log => log.verdict === 'PASS').map(log => log.step_number),
    ...inspection.approvals.filter(item => item.decision === 'APPROVED_PASS' && (!lastReworkAt || (item.decided_at ?? '') > lastReworkAt)).map(item => item.step_number),
  ]) : new Set<number>()
  const progress = steps.length ? Math.min(100, Math.round(completedSteps.size / steps.length * 100)) : 0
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

  function renderSop() {
    return <section className="panel sop-panel" id="inspection-sop">
      <div><p className="eyebrow">SOP aktif · {inspection?.sku_code ?? 'ELC-PSU-12V'}</p><h2 className="section-title">Urutan pemeriksaan</h2></div>
      {productsLoading ? <p className="muted">Memuat langkah SOP…</p> : steps.length === 0 ? <p className="muted">SOP produk belum tersedia.</p> : <ol className="sop-list">{steps.map(step => {
        const complete = completedSteps.has(step.step_number)
        const active = inspection?.status === 'IN_PROGRESS' && inspection.current_step === step.step_number
        return <li className={`sop-row ${active ? 'sop-row-active' : ''}`} key={step.step_number}><span className={`sop-state ${complete ? 'sop-state-complete' : active ? 'sop-state-active' : ''}`}>{complete ? '✓' : step.step_number.toString().padStart(2, '0')}</span><span>{step.title}</span><span className="sop-state-label">{complete ? 'Selesai' : active ? 'Aktif' : 'Menunggu'}</span></li>
      })}</ol>}
    </section>
  }

  return <div className="page-stack">
    <NotificationToast notification={notification} onDismiss={dismissNotification} />
    {error && <div role="alert" className="notice notice-error">{error}</div>}
    {!inspection && <div className="staff-layout">
      <StartForm onStart={start} />
      {renderSop()}
    </div>}
    {inspection && <>
      <section className="staff-hero">
        <div className="hero-topline"><span>{`Sesi inspeksi · #${inspection.id}`}</span><span className={`status-chip status-${inspection.status.toLowerCase()}`}>{inspection.status}</span></div>
        <div className="hero-main"><div><p className="hero-label">Nomor serial aktif</p><h2 className="hero-serial">{inspection.serial_number}</h2></div><strong className="step-progress">Langkah {inspection.status === 'PASSED' ? steps.length : inspection.current_step} dari {steps.length || 'belum tersedia'}</strong></div>
        <div className="hero-meta"><span>{inspection.sku_code}</span><span>Batch {inspection.batch_number}</span><span>WMS {inspection.wms_status}</span></div>
        <svg className="wave-progress" viewBox="0 0 270 18" role="img" aria-label={`Progres SOP ${progress}%`}><path className="wave-track" d="M2 10 C18 2 25 17 42 9 S67 3 82 10 S108 17 124 9 S150 3 166 10 S191 16 208 8 S226 5 268 10" /><path className="wave-value" pathLength="100" strokeDasharray={`${progress} 100`} d="M2 10 C18 2 25 17 42 9 S67 3 82 10 S108 17 124 9 S150 3 166 10 S191 16 208 8 S226 5 268 10" /></svg>
      </section>
      <nav className="quick-actions" aria-label="Aksi Staf QC">
        <button onClick={clearInspection}><span className="material-symbols-outlined" aria-hidden="true">add</span><span>Sesi baru</span></button>
        <a href="#inspection-sop"><span className="material-symbols-outlined" aria-hidden="true">fact_check</span><span>SOP</span></a>
        <button onClick={onOpenReports}><span className="material-symbols-outlined" aria-hidden="true">history</span><span>Riwayat barang</span></button>
      </nav>
      {inspection.label_unlocked && <section className="label-card" aria-label="Label QC PASSED"><span>VERIFIKASI SELESAI</span><strong>QC PASSED</strong><small>{inspection.serial_number} · {inspection.sku_code}</small></section>}
      {inspection.status === 'PENDING_APPROVAL' && <div className="notice notice-warning">Sesi menunggu keputusan Supervisor. Langkah berikutnya terkunci sampai persetujuan diberikan.</div>}
      {inspection.status === 'REWORK' && <div className="notice notice-warning rework-banner"><span>Supervisor meminta pengerjaan ulang. Periksa ulang semua langkah SOP dari awal; riwayat sebelumnya tetap tersimpan.</span><button className="button-primary" disabled={reworkBusy} onClick={() => void beginRework()}>{reworkBusy ? 'Membuka sesi rework…' : 'Mulai pengerjaan ulang'}</button></div>}
      {inspection.status === 'REJECTED' && <div className="notice notice-error">Sesi berstatus REJECTED. Label QC tetap terkunci; WMS tetap QUARANTINE.</div>}
      <div className="staff-layout staff-session-layout">
        <div className="session-primary">
          {currentStep && inspection.status === 'IN_PROGRESS' && <StepForm key={`${inspection.id}-${inspection.current_step}`} step={currentStep} onSubmit={send} />}
          {!currentStep && inspection.status === 'IN_PROGRESS' && <div className="notice notice-success">Semua langkah SOP selesai. Memproses status label.</div>}
          {renderSop()}
        </div>
        <ReasoningTrace inspection={inspection} />
      </div>
    </>}
  </div>
}
