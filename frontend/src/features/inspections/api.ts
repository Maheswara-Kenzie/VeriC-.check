import { api } from '../../lib/api'
import type { Inspection } from './types'

export function startInspection(input: { sku_code: string; batch_number: string; serial_number: string; total_batch_units: number }) {
  return api<Inspection>('/api/inspections/start', 'staff', { method: 'POST', body: JSON.stringify(input) })
}

export function submitInspectionStep(id: number, input: { step_number: number; input_value: boolean | number | string; inspector_notes: string }) {
  return api<Inspection>(`/api/inspections/${id}/step`, 'staff', { method: 'POST', body: JSON.stringify(input) })
}

export function loadInspection(id: number) {
  return api<Inspection>(`/api/inspections/${id}`)
}

export function restartRework(id: number) {
  return api<Inspection>(`/api/inspections/${id}/rework`, 'staff', { method: 'POST' })
}
