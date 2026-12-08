function display(value, digits = 1) {
  return Number.isFinite(Number(value)) ? Number(value).toFixed(digits) : '—'
}

function occupancyPercent(value) {
  if (!Number.isFinite(Number(value))) return '—'
  const parsed = Number(value)
  return `${(parsed <= 1 ? parsed * 100 : parsed).toFixed(1)}%`
}

const congestionStyle = {
  Low: 'bg-emerald-400/10 text-emerald-300',
  Medium: 'bg-amber-400/10 text-amber-300',
  High: 'bg-red-400/10 text-red-300',
}

function CongestionTable({ predictions = [], selectedRoad, onSelectRoad }) {
  if (!predictions.length) {
    return <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-500">No prediction records are available. Run a simulation to generate them.</p>
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-800">
      <table className="w-full min-w-[820px] border-collapse text-left text-sm">
        <thead className="bg-slate-950 text-xs uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Road</th>
            <th className="px-4 py-3">Density<br /><span className="normal-case tracking-normal">(veh/km/lane)</span></th>
            <th className="px-4 py-3">Avg speed<br /><span className="normal-case tracking-normal">(m/s)</span></th>
            <th className="px-4 py-3">Queue<br /><span className="normal-case tracking-normal">(vehicles)</span></th>
            <th className="px-4 py-3">Occupancy</th>
            <th className="px-4 py-3">Prediction</th>
            <th className="px-4 py-3">Confidence</th>
            <th className="px-4 py-3">Future label</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800">
          {predictions.map((row) => (
            <tr key={row.edge_id} className={selectedRoad === row.edge_id ? 'bg-cyan-400/5' : 'bg-slate-900/40'}>
              <td className="px-4 py-3">
                <button type="button" onClick={() => onSelectRoad(row.edge_id)} className="font-semibold text-cyan-300 hover:text-cyan-200" aria-label={`Select road ${row.edge_id}`}>
                  {row.edge_id}
                </button>
              </td>
              <td className="px-4 py-3 text-slate-300">{display(row.density)}</td>
              <td className="px-4 py-3 text-slate-300">{display(row.average_speed)}</td>
              <td className="px-4 py-3 text-slate-300">{display(row.queue_length, 0)}</td>
              <td className="px-4 py-3 text-slate-300">{occupancyPercent(row.occupancy)}</td>
              <td className="px-4 py-3">
                <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${congestionStyle[row.congestion] || 'bg-slate-700 text-slate-300'}`}>
                  {row.congestion || 'Unknown'}
                </span>
              </td>
              <td className="px-4 py-3 text-slate-300">{Number.isFinite(Number(row.confidence)) ? `${(Number(row.confidence) * 100).toFixed(1)}%` : '—'}</td>
              <td className="px-4 py-3 text-slate-300">{row.actual_congestion || '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export default CongestionTable
