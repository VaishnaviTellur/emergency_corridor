import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

const colors = { baseline: '#38bdf8', enhanced: '#c084fc' }

function ChartPanel({ title, data, unit = 's', keys = ['baseline', 'enhanced'], seriesNames = {} }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/50 p-4">
      <h3 className="mb-3 text-sm font-medium text-slate-300">{title}</h3>
      {data.some((row) => keys.some((key) => Number.isFinite(row[key]))) ? (
        <div className="h-56">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: '#94a3b8', fontSize: 11 }} />
              <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8 }}
                labelStyle={{ color: '#e2e8f0' }}
                formatter={(value) => [Number.isFinite(Number(value)) ? `${Number(value).toFixed(2)} ${unit}` : 'Unavailable', '']}
              />
              <Legend />
              {keys.map((key) => (
                <Bar
                  key={key}
                  dataKey={key}
                  name={seriesNames[key] || (key === 'baseline' ? 'Conventional A*' : 'VQC-enhanced A*')}
                  fill={colors[key] || '#34d399'}
                  radius={[4, 4, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <p className="flex h-56 items-center justify-center text-sm text-slate-500">No complete measurements to chart.</p>
      )}
    </div>
  )
}

function ComparisonChart({ comparison, predictions = [] }) {
  const baseline = comparison?.baseline || {}
  const enhanced = comparison?.enhanced || {}
  const travelTimes = [{
    label: 'Travel time',
    baseline: baseline.completed ? Number(baseline.travel_time) : null,
    enhanced: enhanced.completed ? Number(enhanced.travel_time) : null,
  }]
  const distances = [{
    label: 'Route distance',
    baseline: Number(baseline.distance_m),
    enhanced: Number(enhanced.distance_m),
  }]
  const waits = [{
    label: 'Waiting time',
    baseline: Number(baseline.waiting_time),
    enhanced: Number(enhanced.waiting_time),
  }]
  const costs = [{
    label: 'Estimated cost',
    baseline: Number(baseline.congestion_aware_cost),
    enhanced: Number(enhanced.congestion_aware_cost),
  }]
  const count = (name) => predictions.filter((row) => row.congestion === name).length
  const congestion = [
    { label: 'Low', baseline: count('Low') },
    { label: 'Medium', baseline: count('Medium') },
    { label: 'High', baseline: count('High') },
  ]

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <ChartPanel title="Measured SUMO travel time" data={travelTimes} />
      <ChartPanel title="Route distance" data={distances} unit="m" />
      <ChartPanel title="Observed waiting time" data={waits} />
      <ChartPanel title="Estimated congestion-aware cost" data={costs} />
      <ChartPanel title="VQC congestion distribution by road" data={congestion} keys={['baseline']} unit="roads" seriesNames={{ baseline: 'Road segments' }} />
    </div>
  )
}

export default ComparisonChart
