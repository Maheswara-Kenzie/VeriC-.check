const API_BASE = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

export type Role = 'staff' | 'supervisor'

export class ApiError extends Error {
  constructor(message: string, readonly detail: unknown) {
    super(message)
  }
}

export async function api<T>(path: string, role?: Role, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json')
  if (role) headers.set('X-Role', role)
  const response = await fetch(`${API_BASE}${path}`, { ...init, headers })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = typeof data.detail === 'string' ? data.detail : data.detail?.message ?? `HTTP ${response.status}`
    throw new ApiError(detail, data.detail)
  }
  return data as T
}
