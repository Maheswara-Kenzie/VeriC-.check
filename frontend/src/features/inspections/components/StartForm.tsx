import { useState, type FormEvent } from 'react'

type Props = { onStart: (input: { sku_code: string; batch_number: string; serial_number: string; total_batch_units: number }) => Promise<void> }

export default function StartForm({ onStart }: Props) {
  const [batch, setBatch] = useState('DEMO-2026-003')
  const [units, setUnits] = useState(100)
  const [serial, setSerial] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try { await onStart({ sku_code: 'ELC-PSU-12V', batch_number: batch, serial_number: serial, total_batch_units: units }) }
    finally { setBusy(false) }
  }
  return <form onSubmit={submit} className="panel panel-soft space-y-5">
    <div><p className="eyebrow">Sesi baru</p><h2 className="section-title">Mulai inspeksi</h2></div>
    <label className="field"><span>SKU produk</span><input value="ELC-PSU-12V" readOnly /></label>
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="field"><span>Nomor batch</span><input required value={batch} onChange={e => setBatch(e.target.value)} /></label>
      <label className="field"><span>Total unit batch</span><input required type="number" min={1} value={units} onChange={e => setUnits(Number(e.target.value))} /></label>
    </div>
    <label className="field"><span>Nomor serial</span><input required value={serial} onChange={e => setSerial(e.target.value)} placeholder="Contoh: PSU-001" /></label>
    <button className="button-primary w-full" disabled={busy}>{busy ? 'Membuat sesi…' : 'Mulai sesi inspeksi'}</button>
  </form>
}
