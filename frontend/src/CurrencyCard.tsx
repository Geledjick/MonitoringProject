import type { CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  Line,
  LineChart,
  ResponsiveContainer,
  YAxis
} from 'recharts'
import {
  type Overview,
  type Point,
  changePct,
  coin, fmt,
  getJson,
  hoursAgoIso
} from './api'

type Props = {
  o: Overview
  sourceId: number
  selected: boolean
  onSelect: () => void
}

export default function CurrencyCard({ o, sourceId, selected, onSelect }: Props) {
  const c = coin(o.name)

  const spark = useQuery({
    queryKey: ['spark', sourceId, o.metric_id],
    queryFn: async () => {
      const rows = await getJson<Point[]>(
        `/api/measurements?source=${sourceId}&metric=${o.metric_id}` +
          `&from=${encodeURIComponent(hoursAgoIso(24))}&points=48`,
      )
      return rows.map((r) => ({ value: r.value }))
    },
    refetchInterval: 30_000,
  })

  const ch = changePct(o.last_value, o.first_value)
  const dir = ch == null ? '' : ch >= 0 ? 'up' : 'down'

  return (
    <div
      className={`coin-card ${selected ? 'selected' : ''}`}
      style={{ '--accent': c.color } as CSSProperties}
      onClick={onSelect}
    >
      <div className="coin-head">
        <span className="coin-dot" />
        <div>
          <div className="coin-name">{c.title}</div>
          <div className="coin-short">{c.short} / {o.unit}</div>
        </div>
      </div>
      <div className="coin-price">{fmt(o.last_value)}</div>
      <div className={`coin-change ${dir}`}>
        {ch == null ? '—' : `${ch >= 0 ? '▲' : '▼'} ${Math.abs(ch).toFixed(2)}% · 24h`}
      </div>
      <div className="spark">
        <ResponsiveContainer width="100%" height={56}>
          <LineChart data={spark.data ?? []}>
            <YAxis hide domain={['dataMin', 'dataMax']} />
            <Line
              type="monotone"
              dataKey="value"
              stroke={ch == null || ch >= 0 ? '#0ecb81' : '#f6465d'}
              strokeWidth={2}
              dot={false}
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="coin-range">
        Low {fmt(o.min)} · High {fmt(o.max)}
      </div>
    </div>
  )
}