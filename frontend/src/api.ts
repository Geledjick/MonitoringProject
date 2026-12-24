export type Source = {
  id: number
  name: string
  is_active: boolean
}
export type Aggregates = {
  count: number
  avg: number | null
  min: number | null
  max: number | null
  slope: number | null
  trend: 'up' | 'down' | 'flat'
}
export type Point = {
  measured_at: string
  value: number
}
export type Overview = {
  metric_id: number
  name: string
  unit: string
  last_value: number | null
  last_at: string | null
  first_value: number | null
  min: number | null
  max: number | null
}

export const PERIODS = { '1h': 1, '24h': 24, '7d': 168 } as const
export type Period = keyof typeof PERIODS

export async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}
export async function sendJson<T>(url: string, method: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!res.ok) throw new Error((await res.text()) || `HTTP ${res.status}`)
  return (res.status === 204 ? undefined : await res.json()) as T
}

export const hoursAgoIso = (h: number) =>
  new Date(Date.now() - h * 3600_000).toISOString()

export const fmt = (n: number | null | undefined, digits = 2) =>
  n == null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: digits })

// percent change between the first and the last value
export const changePct = (last: number | null, first: number | null) =>
  last == null || first == null || first === 0 ? null : ((last - first) / first) * 100

// unknown symbols fall back to gray
const COINS: Record<string, { title: string; short: string; color: string }> = {
  BTCUSDT: { title: 'Bitcoin', short: 'BTC', color: '#f7931a' },
  ETHUSDT: { title: 'Ethereum', short: 'ETH', color: '#7c8cff' },
  SOLUSDT: { title: 'Solana', short: 'SOL', color: '#14f195' },
}
export const coin = (name: string) =>
  COINS[name] ?? { title: name, short: name, color: '#8a90a2' }