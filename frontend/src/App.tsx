import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  CartesianGrid, Line, LineChart,
  ResponsiveContainer, Tooltip,
  XAxis, YAxis,
} from 'recharts'

type Point = { measured_at: string; value: number }
type Source = { id: number; name: string; is_active: boolean }
type Metric = { id: number; name: string; unit: string }
type Aggregates = {
  count: number
  avg: number | null
  min: number | null
  max: number | null
  slope: number | null
  trend: 'up' | 'down' | 'flat'
}

// name to num of hours
const PERIODS = { '1h': 1, '24h': 24, '7d': 168, '1m': 720 } as const
type Period = keyof typeof PERIODS

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// num formatting
const fmt = (n: number | null) =>
  n === null ? '—' : n.toLocaleString(undefined, { maximumFractionDigits: 2 })

const TREND = { up: '↑', down: '↓', flat: '→' } as const

export default function App() {
  // state what the user selected
  const [pickedSource, setPickedSource] = useState<number | null>(null)
  const [pickedMetric, setPickedMetric] = useState<number | null>(null)
  const [period, setPeriod] = useState<Period>('24h')

  const sources = useQuery({
    queryKey: ['sources'],
    queryFn: () => getJson<Source[]>('/api/sources'),
  })
  const metrics = useQuery({
    queryKey: ['metrics'],
    queryFn: () => getJson<Metric[]>('/api/metrics'),
  })

  const sourceId = pickedSource ?? sources.data?.[0]?.id
  const metricId = pickedMetric ?? metrics.data?.[0]?.id

  const points = useQuery({
    queryKey: ['measurements', sourceId, metricId, period],
    queryFn: async () => {
      const from = new Date(Date.now() - PERIODS[period] * 3_600_000).toISOString()
      const rows = await getJson<Point[]>(
        `/api/measurements?source=${sourceId}&metric=${metricId}&from=${encodeURIComponent(from)}`,
      )
      // the chart wants the time as a num not a str
      return rows.map((r) => ({ t: Date.parse(r.measured_at), value: r.value }))
    },
    enabled: sourceId !== undefined && metricId !== undefined,
    refetchInterval: 10_000,
  })
  
  const agg = useQuery({
    // any change in this vec means diff request refetch auto
    queryKey: ['aggregates', sourceId, metricId, period],
    queryFn: () => {
      const from = new Date(Date.now() - PERIODS[period] * 3_600_000).toISOString()
      return getJson<Aggregates>(
        `/api/aggregates?source=${sourceId}&metric=${metricId}&from=${encodeURIComponent(from)}`,
      )
    },
    enabled: sourceId !== undefined && metricId !== undefined, // wait for the lists
    refetchInterval: 10_000, // auto refresh every 10 seconds
  })

  if (sources.error || metrics.error) return <p>Error loading data</p>
  if (!sources.data || !metrics.data) return <p>Loading...</p>

  const a = agg.data

  return (
    <div className="page">
      <h1>Monitoring</h1>

      <div className="controls">
        <select value={sourceId} onChange={(e) => setPickedSource(Number(e.target.value))}>
          {sources.data.map((s) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>
        <select value={metricId} onChange={(e) => setPickedMetric(Number(e.target.value))}>
          {metrics.data.map((m) => (
            <option key={m.id} value={m.id}>{m.name}</option>
          ))}
        </select>
        <select value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
          {Object.keys(PERIODS).map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
      </div>

      <div className="cards">
        <div className="card"><div className="label">Average</div><div className="value">{fmt(a?.avg ?? null)}</div></div>
        <div className="card"><div className="label">Minimum</div><div className="value">{fmt(a?.min ?? null)}</div></div>
        <div className="card"><div className="label">Maximum</div><div className="value">{fmt(a?.max ?? null)}</div></div>
        <div className="card"><div className="label">Points</div><div className="value">{a?.count ?? '—'}</div></div>
        <div className="card">
          <div className="label">Trend</div>
          <div className={`value ${a?.trend ?? ''}`}>{a ? TREND[a.trend] : '—'}</div>
        </div>
      </div>

      <div className="chart">
        <ResponsiveContainer width="100%" height={360}>
          <LineChart data={points.data ?? []}>
            <CartesianGrid stroke="#2a2e3b" />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={(t: number) =>
                new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              }
              stroke="#8a90a2"
            />
            <YAxis domain={['auto', 'auto']} stroke="#8a90a2" width={80} />
            <Tooltip
              labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
              contentStyle={{ background: '#1e212b', border: '1px solid #333846' }}
            />
            <Line
              type="monotone"
              dataKey="value"
              stroke="#3ecf8e"
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}