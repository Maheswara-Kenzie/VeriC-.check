import { api } from '../../lib/api'

export type AnalyticsData = {
  selected_batch: string | null
  batches: {
    batch_number: string
    total_batch_units: number
    inspected_units: number
    passed: number
    rework: number
    rejected: number
    rework_sent: number
    rework_recovered: number
    webhook_status: string
    completion: boolean
  }[]
  metrics: {
    first_pass_rate: number | null
    first_pass_units: number
    terminal_units: number
    inspected_units: number
    borderline_cases: number
    rejected_units: number
    rework_sent: number
    rework_recovered: number
  }
  step_distribution: { step_number: number; title: string; pass: number; borderline: number; fail: number }[]
  escalation_causes: { reason: string; count: number }[]
}

export function loadAnalytics(batch?: string, batchState = 'ALL') {
  const params = new URLSearchParams({ batch_state: batchState })
  if (batch) params.set('batch_number', batch)
  const query = `?${params}`
  return api<AnalyticsData>(`/api/analytics${query}`, 'supervisor')
}

export type InspectionReportRow = {
  id: number
  serial_number: string
  batch_number: string
  sku_code: string
  status: string
  wms_status: string
  label_unlocked: boolean
  created_at: string
  updated_at: string
  latest_verdict: string | null
  latest_notes: string
}

export function loadInspectionReport(q: string, verdict: string, offset = 0) {
  const params = new URLSearchParams({ q, verdict, offset: String(offset) })
  return api<{ items: InspectionReportRow[]; count: number; limit: number; offset: number }>(`/api/reports/inspections?${params}`, 'supervisor')
}
