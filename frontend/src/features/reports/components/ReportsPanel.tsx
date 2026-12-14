import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { api } from '../../../lib/api'
import type { Inspection } from '../../inspections/types'
import { loadInspectionReport, type InspectionReportRow } from '../../analytics/api'

const filters = ['ALL', 'PASSED', 'REWORK', 'REJECTED'] as const

export default function ReportsPanel() {
  const [query, setQuery] = useState('')
  const [search, setSearch] = useState('')
  const [verdict, setVerdict] = useState<string>('ALL')
  const [items, setItems] = useState<InspectionReportRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Inspection | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  const refresh = useCallback(async (text: string, state: string) => {
    setLoading(true)
    try { const result = await loadInspectionReport(text, state); setItems(result.items); setTotal(result.count); setError('') }
    catch (reason) { setError((reason as Error).message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void refresh('', 'ALL') }, [refresh])

  async function openAudit(item: InspectionReportRow) {
    setSelected(null)
    setDetailLoading(true)
    try { setSelected(await api<Inspection>(`/api/inspections/${item.id}`, 'supervisor')) }
    catch (reason) { setError((reason as Error).message) }
    finally { setDetailLoading(false) }
  }

  async function loadMore() {
    setLoadingMore(true)
    try {
      const result = await loadInspectionReport(search, verdict, items.length)
      setItems(current => [...current, ...result.items])
      setTotal(result.count)
      setError('')
    } catch (reason) { setError((reason as Error).message) }
    finally { setLoadingMore(false) }
  }

  function submitSearch(event: FormEvent) {
    event.preventDefault()
    setSearch(query)
    void refresh(query, verdict)
  }

  return <div className="page-stack">
    <section className="report-hero">
      <div><p className="hero-kicker">Laporan kualitas · ELC-PSU-12V</p><h2>Riwayat audit unit</h2><p>Temukan sesi QC dan periksa keputusan serta status WMS.</p></div>
      <div className="report-count"><strong>{items.length}</strong><span>dari {total} sesi</span></div>
    </section>
    <section className="panel report-tools">
      <form className="search-form" onSubmit={submitSearch}>
        <label className="search-field"><span className="material-symbols-outlined" aria-hidden="true">search</span><span className="visually-hidden">Cari serial, batch, atau catatan</span><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Cari serial, batch, atau catatan…" /></label>
        <button className="button-primary" type="submit" disabled={loading}>{loading ? 'Mencari…' : 'Cari'}</button>
      </form>
      <div className="filter-pills" aria-label="Filter status">
        {filters.map(item => <button key={item} className={`filter-pill ${verdict === item ? 'filter-active' : ''}`} aria-pressed={verdict === item} onClick={() => { setVerdict(item); void refresh(search, item) }}>{item === 'ALL' ? 'Semua' : item}</button>)}
      </div>
    </section>
    {error && <div className="notice notice-error" role="alert">{error}</div>}
    {detailLoading && <section className="panel state-panel" role="status">Memuat detail audit…</section>}
    {loading && <section className="panel state-panel" role="status">Memuat riwayat inspeksi…</section>}
    {!loading && !error && items.length === 0 && <section className="panel state-panel"><h2>Belum ada riwayat yang cocok</h2><p className="muted">Ubah kata pencarian atau filter status.</p></section>}
    {!loading && items.length > 0 && <section className="panel audit-list" aria-label="Log keputusan dan status WMS">
      <div className="section-heading"><div><p className="eyebrow">Log keputusan &amp; status WMS</p><h2 className="section-title">Riwayat audit unit</h2></div><span className="muted">{items.length} dari {total} sesi</span></div>
      {items.map(item => <article className="audit-row" key={item.id}>
        <div className="audit-copy"><div className="section-heading"><strong>{item.serial_number}</strong><span className={`status-chip status-${item.status.toLowerCase()}`}>{item.status}</span></div><p className="eyebrow">{item.batch_number} · {item.sku_code}</p><p className="muted">{item.latest_verdict ? `Langkah terakhir: ${item.latest_verdict}` : 'Belum ada hasil langkah'}{item.latest_notes ? ` · ${item.latest_notes}` : ''}</p><p className="wms-line">WMS: {item.wms_status} · Label {item.label_unlocked ? 'terbuka' : 'terkunci'}</p></div>
        <button className="button-secondary audit-button" onClick={() => void openAudit(item)}>Detail audit</button>
      </article>)}
      {items.length < total && <button className="button-secondary load-more" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Memuat…' : 'Muat lebih banyak'}</button>}
    </section>}
    {selected && <AuditDialog inspection={selected} onClose={() => setSelected(null)} />}
  </div>
}

function AuditDialog({ inspection, onClose }: { inspection: Inspection; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    dialog.showModal()
    return () => { if (dialog.open) dialog.close() }
  }, [])
  return <dialog ref={dialogRef} className="modal audit-modal" aria-labelledby="audit-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <div className="section-heading"><div><p className="eyebrow">Sesi #{inspection.id} · {inspection.batch_number}</p><h2 className="section-title" id="audit-title">Detail audit · {inspection.serial_number}</h2></div><button className="button-secondary" onClick={onClose}>Tutup</button></div>
      <p className="wms-line">Status {inspection.status} · WMS {inspection.wms_status} · label {inspection.label_unlocked ? 'terbuka' : 'terkunci'}</p>
      <div className="audit-modal-scroll">
        <h3>Hasil pemeriksaan</h3>
        {inspection.step_logs.length === 0 ? <p className="muted">Belum ada hasil langkah.</p> : inspection.step_logs.map((log, index) => <article className="trace-item" key={`${log.step_number}-${index}`}><div className="section-heading"><strong>Langkah {log.step_number}: {log.title}</strong><span className={`verdict verdict-${log.verdict.toLowerCase()}`}>{log.verdict}</span></div><p>Input: {String(log.input_value)}</p>{log.inspector_notes && <p>Catatan: {log.inspector_notes}</p>}<p>{log.ai_reasoning}</p></article>)}
        <h3>Keputusan Supervisor</h3>
        {inspection.approvals.length === 0 ? <p className="muted">Tidak ada keputusan Supervisor.</p> : inspection.approvals.map(item => <article className="audit-decision" key={item.id}><strong>{item.decision ?? 'Menunggu keputusan'}</strong><p>{item.escalation_reason}</p>{item.supervisor_notes && <p>Catatan: {item.supervisor_notes}</p>}</article>)}
        {inspection.actions.length > 0 && <><h3>Aksi tercatat</h3>{inspection.actions.map((item, index) => <p className="muted" key={`${item.tool_name}-${index}`}>{item.tool_name} · {item.status}</p>)}</>}
      </div>
  </dialog>
}
