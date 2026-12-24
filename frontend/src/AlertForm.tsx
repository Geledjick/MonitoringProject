import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { type Overview, sendJson } from './api'

type Props = { sourceId: number; metrics: Overview[] }

export default function AlertForm({ sourceId, metrics }: Props) {
  const [email, setEmail] = useState('')
  const [metricId, setMetricId] = useState<number>(metrics[0]?.metric_id)
  const [direction, setDirection] = useState<'above' | 'below'>('above')
  const [price, setPrice] = useState('')

  const create = useMutation({
    mutationFn: () =>
      sendJson<void>('/api/alerts', 'POST', {
        email,
        source_id: sourceId,
        metric_id: metricId,
        direction,
        price: Number(price),
      }),
  })

  return (
    <form
      className="panel auth"
      onSubmit={(e) => {
        e.preventDefault()
        create.mutate()
      }}
    >
      <h3>Email alerts</h3>
      <p className="hint">Get an email when a price crosses your limit. Every email has an unsubscribe link.</p>
      <input type="email" placeholder="Your email" value={email} onChange={(e) => setEmail(e.target.value)} required />
      <div className="alert-form">
        <select value={metricId} onChange={(e) => setMetricId(Number(e.target.value))}>
          {metrics.map((m) => (
            <option key={m.metric_id} value={m.metric_id}>{m.name}</option>
          ))}
        </select>
        <select value={direction} onChange={(e) => setDirection(e.target.value as 'above' | 'below')}>
          <option value="above">goes above</option>
          <option value="below">falls below</option>
        </select>
        <input type="number" step="any" placeholder="Price" value={price} onChange={(e) => setPrice(e.target.value)} required />
      </div>
      <button type="submit" className="primary" disabled={create.isPending}>Notify me</button>
      {create.isSuccess && <div className="ok">Done! We will email {email} when the price crosses the limit.</div>}
      {create.error && <div className="error">{create.error.message}</div>}
    </form>
  )
}