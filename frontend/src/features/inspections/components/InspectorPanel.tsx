import { useEffect, useMemo, useState } from 'react'
import { api, ApiError } from '../../../lib/api'
import { loadInspection, startInspection, submitInspectionStep } from '../api'
import type { Inspection, SopStep } from '../types'
import StartForm from './StartForm'
import StepForm from './StepForm'
import ReasoningTrace from './ReasoningTrace'

export default function InspectorPanel() {
  const [steps, setSteps] = useState<SopStep[]>([])
  const [inspection, setInspection] = useState<Inspection | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { api<{ sku_code: string; sop_steps: SopStep[] }[]>('/api/products').then(items => setSteps(items.find(item => item.sku_code === 'ELC-PSU-12V')?.sop_steps ?? [])).catch(reason => setError(reason.message)) }, [])
  const activeStep = useMemo(() => inspection && steps[inspection.current_step - 1], [inspection, steps])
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
  return <div className="space-y-5">
    {!inspection && <StartForm onStart={start} />}
    {inspection && <>
      <section className="panel flex flex-wrap items-center justify-between gap-4">
        <div><p className="eyebrow">Sesi inspeksi · #{inspection.id}</p><h2 className="section-title">{inspection.serial_number}</h2><p className="muted mt-1">{inspection.sku_code} · batch {inspection.batch_number}</p></div>
        <div className="flex gap-2"><span className="status-pill">{inspection.status}</span><button className="button-quiet" onClick={() => setInspection(null)}>Sesi baru</button></div>
      </section>
      {inspection.label_unlocked && <section className="label-card" aria-label="Label QC PASSED"><span>VERIFIKASI SELESAI</span><strong>QC PASSED</strong><small>{inspection.serial_number} · {inspection.sku_code}</small></section>}
      {inspection.status === 'PENDING_APPROVAL' && <div className="notice notice-amber">Sesi menunggu keputusan Supervisor. Langkah berikutnya terkunci sampai persetujuan diberikan.</div>}
      {(inspection.status === 'REWORK' || inspection.status === 'REJECTED') && <div className="notice notice-red">Sesi berstatus {inspection.status}. Label QC belum dapat dibuka; WMS tetap QUARANTINE.</div>}
      {activeStep && inspection.status === 'IN_PROGRESS' && <StepForm key={`${inspection.id}-${activeStep.step_number}`} step={activeStep} onSubmit={send} />}
      {!activeStep && inspection.status === 'IN_PROGRESS' && <div className="notice notice-green">Semua langkah SOP selesai. Memproses status label.</div>}
      <ReasoningTrace inspection={inspection} />
    </>}
    {error && <div role="alert" className="notice notice-red">{error}</div>}
    {!inspection && steps.length > 0 && <section className="panel"><p className="eyebrow">SOP aktif · ELC-PSU-12V</p><h2 className="section-title mb-4">Urutan pemeriksaan</h2><ol className="grid gap-2 sm:grid-cols-2">{steps.map(step => <li key={step.step_number} className="sop-item"><span>{step.step_number.toString().padStart(2, '0')}</span>{step.title}</li>)}</ol></section>}
  </div>
}
