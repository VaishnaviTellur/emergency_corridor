import { LoaderCircle } from 'lucide-react'

function LoadingState({ label = 'Loading data' }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-5 text-sm text-slate-400" role="status" aria-live="polite">
      <LoaderCircle className="animate-spin text-cyan-300" size={18} aria-hidden="true" />
      {label}
    </div>
  )
}

export default LoadingState
