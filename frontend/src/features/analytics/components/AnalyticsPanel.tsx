import { useCallback, useEffect, useState } from 'react'
import { loadAnalytics, type AnalyticsData } from '../api'

type BatchState = 'ALL' | 'ACTIVE' | 'COMPLETED'

function formatPercent(value: number | null) {
  return value === null ? 'Belum ada sesi selesai' : `${value.toLocaleString('id-ID')}%`
}

export default function AnalyticsPanel() {
  const [data, setData] = useState<AnalyticsData | null>(null)
  const [batch, setBatch] = useState('')
  const [batchState, setBatchState] = useState<BatchState>('ALL')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async (selected: string, state: BatchState) => {
    setLoading(true)
    try { setData(await loadAnalytics(selected, state)); setError('') }
    catch (reason) { setError((reason as Error).message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { void refresh('', 'ALL') }, [refresh])

  const metrics = data?.metrics
  const visibleBatches = (data?.batches ?? []).filter(item => batchState === 'ALL' || (batchState === 'COMPLETED' ? item.completion : !item.completion))
  return <div className="page-stack">
    {error && <div className="notice notice-error" role="alert">{error}</div>}
    <section className="analytics-hero" aria-label="Ringkasan analitik QC">
      <div className="hero-kicker">Kinerja QC · ELC-PSU-12V</div>
      <p className="hero-label">Tingkat lolos pertama</p>
      <strong className="hero-kpi">{loading && !data ? 'Memuat…' : formatPercent(metrics?.first_pass_rate ?? null)}</strong>
      <div className="metric-strip">
        <div><span>Total unit diperiksa</span><strong>{metrics?.inspected_units ?? 'Belum ada data'}</strong></div>
        <div><span>Kasus BORDERLINE</span><strong>{metrics?.borderline_cases ?? 'Belum ada data'}</strong></div>
        <div><span>Kasus FAIL / scrap</span><strong>{metrics?.rejected_units ?? 'Belum ada data'}</strong></div>
      </div>
      <svg className="wave-mark" viewBox="0 0 240 18" role="img" aria-label="Garis aksen">
        <path d="M2 10 C18 2 25 17 42 9 S67 3 82 10 S108 17 124 9 S150 3 166 10 S191 16 208 8 S226 5 238 10" />
      </svg>
    </section>

    <section className="filter-row" aria-label="Filter batch analitik">
      <div className="filter-pills">
        {([['ALL', 'Semua batch'], ['ACTIVE', 'Aktif'], ['COMPLETED', 'Selesai']] as const).map(([state, label]) => <button key={state} className={`filter-pill ${batchState === state && batch === '' ? 'filter-active' : ''}`} aria-pressed={batchState === state && batch === ''} onClick={() => { setBatch(''); setBatchState(state); void refresh('', state) }}>{label}</button>)}
        {visibleBatches.map(item => <button key={item.batch_number} className={`filter-pill ${batch === item.batch_number ? 'filter-active' : ''}`} aria-pressed={batch === item.batch_number} onClick={() => { setBatch(item.batch_number); void refresh(item.batch_number, batchState) }}>{item.batch_number}</button>)}
      </div>
      <button className="button-secondary" onClick={() => void refresh(batch, batchState)} disabled={loading}>{loading ? 'Memuat…' : 'Muat ulang'}</button>
    </section>

    {loading && !data && <section className="panel state-panel" role="status">Memuat data analitik…</section>}
    {!loading && !error && data && data.metrics.inspected_units === 0 && <section className="panel state-panel"><h2>Belum ada data inspeksi</h2><p className="muted">Mulai sesi QC untuk mengisi ringkasan analitik.</p></section>}

    {data && <>
      <section className="analytics-grid">
        <article className="panel analytics-panel">
          <p className="eyebrow">Distribusi per langkah</p><h2 className="section-title">Hasil evaluasi langkah SOP</h2>
          {data.step_distribution.length === 0 ? <p className="muted">Belum ada hasil langkah untuk filter ini.</p> : <div className="bar-list">{data.step_distribution.map(row => {
            const total = row.pass + row.borderline + row.fail
            return <div className="bar-row" key={row.step_number}>
              <div className="bar-label"><span>{row.step_number.toString().padStart(2, '0')}. {row.title}</span><span>{total}</span></div>
              <div className="stacked-bar" role="img" aria-label={`${row.pass} PASS, ${row.borderline} BORDERLINE, ${row.fail} FAIL`}>
                <span className="bar-pass" style={{ width: `${total ? row.pass / total * 100 : 0}%` }} />
                <span className="bar-borderline" style={{ width: `${total ? row.borderline / total * 100 : 0}%` }} />
                <span className="bar-fail" style={{ width: `${total ? row.fail / total * 100 : 0}%` }} />
              </div>
              <div className="bar-legend"><span>PASS {row.pass}</span><span>BORDERLINE {row.borderline}</span><span>FAIL {row.fail}</span></div>
            </div>
          })}</div>}
        </article>
        <article className="panel analytics-panel">
          <p className="eyebrow">Alur eskalasi</p><h2 className="section-title">Penyebab eskalasi</h2>
          {data.escalation_causes.length === 0 ? <p className="muted">Belum ada eskalasi tercatat.</p> : <ol className="cause-list">{data.escalation_causes.map((cause, index) => <li key={`${cause.reason}-${index}`}><span>{cause.reason}</span><strong>{cause.count}</strong></li>)}</ol>}
        </article>
      </section>
      <section className="panel batch-panel">
        <div className="section-heading"><div><p className="eyebrow">Perbandingan batch</p><h2 className="section-title">Kelulusan dan pemulihan rework</h2></div><span className="muted">Nilai bersumber dari sesi tersimpan</span></div>
        {visibleBatches.length === 0 ? <p className="muted">Belum ada batch pada filter ini.</p> : <div className="batch-grid">{visibleBatches.map(item => <article className="batch-card" key={item.batch_number}><div className="section-heading"><strong>{item.batch_number}</strong><span className="status-chip">{item.completion ? 'Selesai' : 'Aktif'}</span></div><p className="batch-progress">{item.inspected_units} / {item.total_batch_units} unit</p><div className="batch-outcomes"><span className="tone-success">{item.passed} PASSED</span><span className="tone-warning">{item.rework} REWORK</span><span className="tone-error">{item.rejected} REJECTED</span></div><p className="muted">Pemulihan rework: {item.rework_recovered} dari {item.rework_sent} unit · Webhook {item.webhook_status}</p></article>)}</div>}
      </section>
    </>}
  </div>
}
