import type { Inspection } from '../types'

export default function ReasoningTrace({ inspection }: { inspection: Inspection }) {
  return <section className="panel space-y-4">
    <div className="flex items-center justify-between"><div><p className="eyebrow">Audit agen</p><h2 className="section-title">Reasoning trace</h2></div><span className="status-pill">{inspection.status}</span></div>
    {inspection.step_logs.length === 0 && <p className="muted">Hasil dan alasan evaluasi tampil setelah langkah dikirim.</p>}
    <ol className="space-y-3">{inspection.step_logs.map((log, index) => <li key={`${log.step_number}-${index}`} className="trace-item">
      <div className="flex items-center justify-between gap-3"><strong>Langkah {log.step_number}: {log.title}</strong><span className={`verdict verdict-${log.verdict.toLowerCase()}`}>{log.verdict}</span></div>
      <p className="muted mt-2">Input: <span className="text-neutral-200">{String(log.input_value)}</span>{log.inspector_notes && ` · Catatan: ${log.inspector_notes}`}</p>
      <p className="mt-2 text-sm leading-6 text-neutral-300">{log.ai_reasoning}</p>
    </li>)}</ol>
    {inspection.actions.length > 0 && <div className="border-t border-neutral-800 pt-4"><p className="eyebrow mb-3">Aksi tercatat</p><div className="flex flex-wrap gap-2">{inspection.actions.map((action, i) => <span key={`${action.tool_name}-${i}`} className="action-tag">{action.tool_name} · {action.status}</span>)}</div></div>}
  </section>
}
