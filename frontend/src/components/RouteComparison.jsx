import { ArrowDownRight, ArrowRight, ArrowUpRight, Check, Clock3, Route } from 'lucide-react'

function format(value, digits = 1) {
  return value !== null && value !== undefined && value !== ''
    && Number.isFinite(Number(value))
    ? Number(value).toFixed(digits)
    : '—'
}

function RouteCard({ title, route, color }) {
  const routeText = route?.path?.length ? route.path.join(' → ') : 'Route unavailable'
  const details = [
    ['Actual SUMO travel time', route?.completed ? `${format(route.travel_time)} s` : 'Not completed'],
    ['Route distance', `${format(route?.distance_m)} m`],
    ['Observed waiting time', `${format(route?.waiting_time)} s`],
    ['Estimated congestion-aware cost', `${format(route?.congestion_aware_cost)} s`],
  ]

  return (
    <article className="rounded-xl border border-slate-800 bg-slate-950/60 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm text-slate-400">{title}</p>
          <p className={`mt-2 text-sm font-semibold ${color}`}>{routeText}</p>
        </div>
        <Route className={color} size={19} aria-hidden="true" />
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-2">
        {details.map(([label, value]) => (
          <div key={label} className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-3">
            <p className="text-xs text-slate-500">{label}</p>
            <p className="mt-1 text-sm font-medium text-slate-200">{value}</p>
          </div>
        ))}
      </div>
      <p className={`mt-4 inline-flex items-center gap-2 text-xs ${route?.completed ? 'text-emerald-300' : 'text-amber-300'}`}>
        {route?.completed ? <Check size={14} /> : <Clock3 size={14} />}
        {route?.status || (route?.completed ? 'Arrived' : 'Journey incomplete')}
      </p>
    </article>
  )
}

function RouteComparison({ comparison }) {
  if (!comparison?.baseline || !comparison?.enhanced) {
    return <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-500">Route comparison is not available yet.</p>
  }

  const summary = comparison.comparison || {}
  const saved = summary.time_saved_seconds
  const improved = summary.travel_time_improvement_percent
  const sameRoute = !comparison.route_changed

  return (
    <div className="space-y-4">
      <div className={`flex items-start gap-3 rounded-xl border p-4 ${sameRoute ? 'border-slate-700 bg-slate-900/70' : 'border-cyan-900/60 bg-cyan-950/20'}`}>
        {sameRoute ? <ArrowRight className="mt-0.5 text-slate-300" size={18} /> : <Route className="mt-0.5 text-cyan-300" size={18} />}
        <p className="text-sm text-slate-300">
          {sameRoute
            ? 'Both algorithms selected the same road sequence.'
            : 'The predicted congestion costs changed the selected route.'}
        </p>
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <RouteCard title="Conventional A* · free-flow route selection" route={comparison.baseline} color="text-sky-300" />
        <RouteCard title="VQC-enhanced A* · predicted congestion costs" route={comparison.enhanced} color="text-purple-300" />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500">Time saved (baseline − enhanced)</p>
          <p className={`mt-2 flex items-center gap-1 text-lg font-semibold ${Number(saved) > 0 ? 'text-emerald-300' : Number(saved) < 0 ? 'text-red-300' : 'text-slate-200'}`}>
            {Number(saved) < 0 ? <ArrowDownRight size={17} /> : <ArrowUpRight size={17} />}
            {format(saved)} s
          </p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500">Travel-time change</p>
          <p className="mt-2 text-lg font-semibold text-slate-200">{format(improved)}%</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500">Distance difference (enhanced − baseline)</p>
          <p className="mt-2 text-lg font-semibold text-slate-200">{format(summary.distance_difference_m)} m</p>
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-500">High-congestion roads avoided</p>
          <p className="mt-2 text-lg font-semibold text-slate-200">{format(summary.high_congestion_edges_avoided, 0)}</p>
        </div>
      </div>
      <p className="text-xs leading-5 text-slate-500">
        Travel time is measured in SUMO. Congestion-aware route cost is an estimated routing weight, not measured journey duration. If a route does not complete, travel-time comparison is unavailable rather than inferred.
      </p>
    </div>
  )
}

export default RouteComparison
