import { api } from '../../lib/api'
import type { Inspection } from '../inspections/types'

export function getPendingApprovals() { return api<Inspection[]>('/api/supervisor/pending', 'supervisor') }

export function submitDecision(id: number, decision: string, supervisor_notes: string) {
  return api<Inspection>(`/api/supervisor/decide/${id}`, 'supervisor', { method: 'POST', body: JSON.stringify({ decision, supervisor_notes }) })
}
