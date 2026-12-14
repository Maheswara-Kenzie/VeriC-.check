import type { Inspection } from '../types'

type StepLog = Inspection['step_logs'][number]

function TraceItem({ log }: { log: StepLog }) {
  return <li className="trace-item">
    <div className="section-heading"><strong>Langkah {log.step_number}: {log.title}</strong><span className={`verdict verdict-${log.verdict.toLowerCase()}`}>{log.verdict}</span></div>
    <p className="muted mt-2">Input: <span className="trace-value">{String(log.input_value)}</span>{log.inspector_notes && ` · Catatan: ${log.inspector_notes}`}</p>
    <p className="trace-reasoning">{log.ai_reasoning}</p>
  </li>
}

export default function ReasoningTrace({ inspection }: { inspection: Inspection }) {
  const logs = [...inspection.step_logs].sort((a, b) => (a.created_at ?? '').localeCompare(b.created_at ?? ''))
  const reworkApprovals = inspection.approvals
    .filter(item => item.decision === 'SEND_TO_REWORK' && item.decided_at)
    .sort((a, b) => (a.decided_at ?? '').localeCompare(b.decided_at ?? ''))
  let attemptStart = ''
  const previousAttempts = reworkApprovals.map((approval, index) => {
    const end = approval.decided_at ?? ''
    const attemptLogs = logs.filter(log => (log.created_at ?? '') >= attemptStart && (log.created_at ?? '') <= end)
    attemptStart = end
    return { approval, index: index + 1, logs: attemptLogs }
  })
  const currentLogs = attemptStart ? logs.filter(log => (log.created_at ?? '') > attemptStart) : logs

  return <section className="panel trace-panel">
    <div className="section-heading"><div><p className="eyebrow">Audit agen</p><h2 className="section-title">Reasoning trace</h2></div><span className={`status-chip status-${inspection.status.toLowerCase()}`}>{inspection.status}</span></div>
    {currentLogs.length === 0 && <p className="muted">Hasil dan alasan evaluasi tampil setelah langkah dikirim.</p>}
    <ol className="trace-list">{currentLogs.map((log, index) => <TraceItem key={`${log.step_number}-${log.created_at ?? index}`} log={log} />)}</ol>
    {previousAttempts.map(attempt => <details className="attempt-details" key={attempt.approval.id}>
      <summary>Rework #{attempt.index} · riwayat sebelum keputusan</summary>
      <p className="muted">{attempt.approval.escalation_reason}</p>
      {attempt.logs.length ? <ol className="trace-list">{attempt.logs.map((log, index) => <TraceItem key={`${attempt.approval.id}-${log.step_number}-${index}`} log={log} />)}</ol> : <p className="muted">Log untuk periode ini tidak ditemukan.</p>}
    </details>)}
    {inspection.actions.length > 0 && <div className="action-history"><p className="eyebrow">Aksi tercatat</p><div className="filter-pills">{inspection.actions.map((action, index) => <span key={`${action.tool_name}-${index}`} className="action-tag">{action.tool_name} · {action.status}</span>)}</div></div>}
  </section>
}
