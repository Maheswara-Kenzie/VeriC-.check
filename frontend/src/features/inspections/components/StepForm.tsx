import { useState, type FormEvent } from 'react'
import type { SopStep } from '../types'

type Props = { step: SopStep; onSubmit: (value: boolean | number | string, notes: string) => Promise<void> }

export default function StepForm({ step, onSubmit }: Props) {
  const [value, setValue] = useState<string | boolean>('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    if (step.type === 'boolean' && typeof value !== 'boolean') return
    try { await onSubmit(step.type === 'numeric' ? Number(value) : value, notes) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="panel space-y-5 step-form">
    <div className="flex items-start gap-4"><span className="step-number">{step.step_number.toString().padStart(2, '0')}</span><div><p className="eyebrow">Langkah aktif</p><h2 className="section-title">{step.title}</h2><p className="muted mt-1">{step.parameter}{step.unit ? ` · ${step.unit}` : ''}{step.min !== undefined ? ` · rentang ${step.min}–${step.max}` : ''}</p></div></div>
    {step.type === 'numeric' && <label className="field"><span>Hasil ukur {step.unit && `(${step.unit})`}</span><input autoFocus required type="number" step="any" value={value as string} onChange={e => setValue(e.target.value)} />{step.min !== undefined && <small className="field-hint">Rentang SOP: {step.min} sampai {step.max} {step.unit}</small>}</label>}
    {step.type === 'boolean' && <fieldset className="field"><legend>Hasil uji fungsi</legend><div className="flex flex-wrap gap-3"><button type="button" aria-pressed={value === true} onClick={() => setValue(true)} className={`choice ${value === true ? 'choice-selected' : ''}`}>Berfungsi</button><button type="button" aria-pressed={value === false} onClick={() => setValue(false)} className={`choice ${value === false ? 'choice-selected' : ''}`}>Tidak berfungsi</button></div></fieldset>}
    {step.type === 'text' && <label className="field"><span>Kondisi fisik (teks)</span><select required value={value as string} onChange={e => setValue(e.target.value)}><option value="" disabled>Pilih kondisi</option>{(step.accepted_values ?? []).map(item => <option key={item} value={item}>{item}</option>)}<option value="cacat ditemukan">cacat ditemukan</option></select></label>}
    <label className="field"><span>Catatan inspektur <small>Opsional</small></span><textarea value={notes} onChange={e => setNotes(e.target.value)} rows={3} placeholder="Catat temuan tekstual, misalnya bau, suara, atau kondisi komponen." /></label>
    <button className="button-primary w-full" disabled={busy}>{busy ? 'Mengevaluasi…' : 'Kirim hasil langkah'}</button>
  </form>
}
