export type SopStep = {
  step_number: number
  title: string
  type: 'numeric' | 'boolean' | 'text'
  parameter: string
  unit?: string
  min?: number
  max?: number
  borderline_margin?: number
  accepted_values?: string[]
}

export type Inspection = {
  id: number
  thread_id: string
  batch_number: string
  serial_number: string
  sku_code: string
  current_step: number
  status: string
  label_unlocked: boolean
  label_payload: { label: string; serial_number: string; sku_code: string } | null
  wms_status: string
  step_logs: { step_number: number; title: string; input_value: unknown; inspector_notes: string; verdict: string; ai_reasoning: string; created_at?: string }[]
  approvals: { id: number; step_number: number; escalation_reason: string; decision: string | null; supervisor_notes: string; created_at?: string; decided_at?: string | null }[]
  actions: { tool_name: string; status: string; payload: Record<string, unknown> }[]
}
