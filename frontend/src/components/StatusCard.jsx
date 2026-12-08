function StatusCard({ title, value, description, icon: Icon, state = 'unknown' }) {
  const indicator = {
    ready: 'bg-emerald-400',
    warning: 'bg-amber-400',
    error: 'bg-red-400',
    unknown: 'bg-slate-500',
  }[state]

  return (
    <article className="rounded-2xl border border-slate-800 bg-slate-900/70 p-5">
      <div className="flex items-start justify-between gap-4">
        <span className="rounded-xl border border-slate-700 bg-slate-950 p-2.5 text-cyan-300">
          <Icon size={20} aria-hidden="true" />
        </span>
        <span className={`mt-1 h-2.5 w-2.5 rounded-full ${indicator}`} aria-hidden="true" />
      </div>
      <p className="mt-5 text-sm text-slate-400">{title}</p>
      <p className="mt-1 text-lg font-semibold text-white">{value}</p>
      <p className="mt-2 text-xs leading-5 text-slate-500">{description}</p>
    </article>
  )
}

export default StatusCard
