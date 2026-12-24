import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import CurrencyCard from './CurrencyCard'
import Detail from './Detail'
import AlertForm from './AlertForm'
import {
  type Overview,
  type Period,
  type Source,
  getJson
} from './api'

export default function App() {
  const [pickedSource, setPickedSource] = useState<number | null>(null)
  const [pickedMetric, setPickedMetric] = useState<number | null>(null)
  const [period, setPeriod] = useState<Period>('24h')

  const sources = useQuery({
    queryKey: ['sources'],
    queryFn: () => getJson<Source[]>('/api/sources'),
  })
  const sourceId = pickedSource ?? sources.data?.[0]?.id

  const overview = useQuery({
    queryKey: ['overview', sourceId],
    queryFn: () => getJson<Overview[]>(`/api/overview?source=${sourceId}`),
    enabled: sourceId !== undefined,
    refetchInterval: 10_000,
  })

  if (sources.error || overview.error) return <p className="msg">Error loading data</p>
  if (!sources.data || !overview.data || sourceId === undefined) return <p className="msg">Loading...</p>

  const selected = overview.data.find((o) => o.metric_id === pickedMetric) ?? overview.data[0]
  if (!selected) return <p className="msg">No metrics configured</p>

  return (
    <div className="page">
      <header className="topbar">
        <div>
          <h1>Crypto Monitor</h1>
          <div className="sub">Real-time prices, aggregates and trends</div>
        </div>
        <div className="top-right">
          <select value={sourceId} onChange={(e) => setPickedSource(Number(e.target.value))}>
            {sources.data.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          <div className="live">
            <i /> live · updated {new Date(overview.dataUpdatedAt).toLocaleTimeString()}
          </div>
        </div>
      </header>

      <div className="section-title">Market overview</div>
      <div className="coins">
        {overview.data.map((o) => (
          <CurrencyCard
            key={o.metric_id}
            o={o}
            sourceId={sourceId}
            selected={o.metric_id === selected.metric_id}
            onSelect={() => setPickedMetric(o.metric_id)}
          />
        ))}
      </div>

      <div className="section-title">Details</div>
      <Detail sourceId={sourceId} metric={selected} period={period} onPeriod={setPeriod} />
      <div className="section-title">Alerts</div>
      <AlertForm sourceId={sourceId} metrics={overview.data} />
    </div>
  )
}