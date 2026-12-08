import { AlertCircle, RefreshCw } from 'lucide-react'

function ErrorState({ message, onRetry }) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-red-900/70 bg-red-950/30 p-5 sm:flex-row sm:items-center sm:justify-between" role="alert">
      <div className="flex items-start gap-3">
        <AlertCircle className="mt-0.5 shrink-0 text-red-300" size={19} aria-hidden="true" />
        <p className="text-sm text-red-100">{message || 'Unable to load data from the backend.'}</p>
      </div>
      {onRetry && (
        <button type="button" onClick={onRetry} className="inline-flex items-center gap-2 self-start rounded-lg border border-red-800 px-3 py-2 text-sm text-red-100 hover:bg-red-900/50 sm:self-auto">
          <RefreshCw size={15} aria-hidden="true" />
          Retry
        </button>
      )}
    </div>
  )
}

export default ErrorState
