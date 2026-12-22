import { useQuery } from '@tanstack/react-query'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import {
  type Aggregates, type Overview, PERIODS, type Period, type Point,
  changePct, coin, fmt, getJson, hoursAgoIso,
} from './api'

const TREND = {
  up: '↑ Rising',
  down: '↓ Falling',
  flat: '→ Flat'
} as const

type Props = {
  sourceId: number
  metric: Overview
  period: Period
  onPeriod: (p: Period) => void
}

export default function Detail({ sourceId, metric, period, onPeriod }: Props) {
  const c = coin(metric.name)
  const ch = changePct(metric.last_value, metric.first_value)
  const dir = ch == null ? '' : ch >= 0 ? 'up' : 'down'
  const hours = PERIODS[period]
  const from = () => encodeURIComponent(hoursAgoIso(hours))
  const base = `source=${sourceId}&metric=${metric.metric_id}`

  const agg = useQuery({
    queryKey: ['aggregates', sourceId, metric.metric_id, period],
    queryFn: () => getJson<Aggregates>(`/api/aggregates?${base}&from=${from()}`),
    refetchInterval: 10_000,
  })

  const points = useQuery({
    queryKey: ['measurements', sourceId, metric.metric_id, period],
    queryFn: async () => {
      const rows = await getJson<Point[]>(`/api/measurements?${base}&from=${from()}&points=300`)
      return rows.map((r) => ({ t: Date.parse(r.measured_at), value: r.value }))
    },
    refetchInterval: 10_000,
  })

  const a = agg.data
  const tick = (t: number) =>
    hours > 24
      ? new Date(t).toLocaleDateString([], { day: '2-digit', month: 'short' })
      : new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  return (
    <section>
      <div className="ticker">
        <div className="pair">
          <span className="star">★</span>
          <div>
            <b>{c.short}/{metric.unit}</b>
            <small>{c.title} Price</small>
          </div>
        </div>
        <div className={`last ${dir}`}>{fmt(metric.last_value)}</div>
        <div className="t-item">
          <small>24h Change</small>
          <span className={dir}>
            {ch == null ? '—' : `${ch >= 0 ? '+' : ''}${ch.toFixed(2)}%`}
          </span>
        </div>
        <div className="t-item"><small>24h High</small><span>{fmt(metric.max)}</span></div>
        <div className="t-item"><small>24h Low</small><span>{fmt(metric.min)}</span></div>
      </div>

      <div className="tabs">
        <span className="label">Time</span>
        {(Object.keys(PERIODS) as Period[]).map((p) => (
          <button key={p} className={p === period ? 'active' : ''} onClick={() => onPeriod(p)}>
            {p}
          </button>
        ))}
      </div>

      <div className="stats">
        <div className="stat"><span>Average</span><b>{fmt(a?.avg)}</b></div>
        <div className="stat"><span>Minimum</span><b>{fmt(a?.min)}</b></div>
        <div className="stat"><span>Maximum</span><b>{fmt(a?.max)}</b></div>
        <div className="stat"><span>Points</span><b>{a?.count ?? '—'}</b></div>
        <div className="stat">
          <span>Trend</span>
          <b className={a?.trend ?? ''}>{a ? TREND[a.trend] : '—'}</b>
        </div>
      </div>

      <div className="chart">
        <ResponsiveContainer width="100%" height={380}>
          <AreaChart data={points.data ?? []}>
            <defs>
              <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={c.color} stopOpacity={0.35} />
                <stop offset="100%" stopColor={c.color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="#262b38" vertical={false} />
            <XAxis
              dataKey="t"
              type="number"
              scale="time"
              domain={['dataMin', 'dataMax']}
              tickFormatter={tick}
              stroke="#8a90a2"
            />
            <YAxis domain={['auto', 'auto']} stroke="#8a90a2" width={80} tickFormatter={(v: number) => fmt(v, 0)} />
            <Tooltip
              labelFormatter={(t) => new Date(Number(t)).toLocaleString()}
              formatter={(v) => [fmt(Number(v)), 'Price']}
              contentStyle={{ background: '#1e222d', border: '1px solid #2a2f3d', borderRadius: 8 }}
            />
            <Area
              type="monotone"
              dataKey="value"
              stroke={c.color}
              strokeWidth={2}
              fill="url(#fill)"
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  )
}