import { useCallback, useEffect, useState } from 'react'
import { Atom, Cpu, Layers3, Waves } from 'lucide-react'
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import { getErrorMessage, getModelMetrics } from '../services/api'

const formatPercent = (value) => Number.isFinite(Number(value)) ? `${(Number(value) * 100).toFixed(1)}%` : '—'

function Metric({ label, value }) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
    </div>
  )
}

function QuantumModel() {
  const [metrics, setMetrics] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const loadMetrics = useCallback(async (refresh = false) => {
    if (refresh) setLoading(true)
    try {
      setMetrics(await getModelMetrics())
      setError('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    getModelMetrics()
      .then((data) => {
        if (!active) return
        setMetrics(data)
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const matrix = metrics?.confusion_matrix || []
  const maximum = Math.max(1, ...matrix.flat().map((value) => Number(value) || 0))
  const names = metrics?.class_names || []

  return (
    <div className="space-y-7">
      <header className="border-b border-slate-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Model evaluation</p>
        <h1 className="mt-2 text-3xl font-semibold text-white">Variational Quantum Classifier</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          Metrics and architecture details are loaded from the project’s saved evaluation artifacts and implementation configuration.
        </p>
      </header>

      {error && <ErrorState message={error} onRetry={() => loadMetrics(true)} />}
      {loading && <LoadingState label="Loading VQC evaluation metrics and training history" />}

      {!loading && metrics && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="VQC evaluation metrics">
            <Metric label="Accuracy" value={formatPercent(metrics.accuracy)} />
            <Metric label="Precision" value={formatPercent(metrics.precision)} />
            <Metric label="Recall" value={formatPercent(metrics.recall)} />
            <Metric label="F1-score" value={formatPercent(metrics.f1_score)} />
            <Metric label="Test samples" value={metrics.test_samples ?? '—'} />
          </section>

          <section className="grid gap-4 xl:grid-cols-[1fr_1fr]">
            <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <Atom className="text-cyan-300" size={19} aria-hidden="true" />
                <h2 className="text-lg font-semibold text-white">Implemented architecture</h2>
              </div>
              <p className="mt-4 rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs leading-6 text-cyan-100 sm:text-sm">
                {metrics.architecture || 'Architecture details unavailable'}
              </p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Metric label="Input features" value={metrics.feature_columns?.length ?? '—'} />
                <Metric label="Qubits" value={metrics.num_qubits ?? '—'} />
                <Metric label="Variational layers" value={metrics.variational_layers ?? '—'} />
                <Metric label="Output classes" value={names.length || '—'} />
              </div>
              <div className="mt-5 space-y-3">
                {(metrics.feature_columns || []).map((feature, index) => {
                  const descriptions = {
                    density: 'Vehicle density per road length and lane',
                    average_speed: 'Measured average traffic speed',
                    queue_length: 'Number of halted vehicles',
                    occupancy: 'Measured lane occupancy',
                  }
                  return (
                    <div key={feature} className="flex items-start gap-3 text-sm">
                      <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-cyan-400/10 text-[10px] font-semibold text-cyan-300">{index + 1}</span>
                      <div>
                        <p className="font-medium text-slate-200">{feature}</p>
                        <p className="mt-0.5 text-xs text-slate-500">{descriptions[feature] || 'Traffic input feature'}</p>
                      </div>
                    </div>
                  )
                })}
              </div>
              <p className="mt-5 text-xs text-slate-500">Outputs: {(names.length ? names : ['Low', 'Medium', 'High']).join(' · ')}</p>
            </article>

            <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
              <div className="flex items-center gap-2">
                <Layers3 className="text-cyan-300" size={19} aria-hidden="true" />
                <h2 className="text-lg font-semibold text-white">Confusion matrix</h2>
              </div>
              <p className="mt-2 text-xs text-slate-500">Rows are actual classes; columns are predicted classes.</p>
              {matrix.length ? (
                <div className="mt-5 overflow-x-auto">
                  <div
                    className="mx-auto grid min-w-[300px] max-w-lg gap-2"
                    style={{ gridTemplateColumns: `90px repeat(${names.length}, minmax(60px, 1fr))` }}
                  >
                    <span />
                    {names.map((name) => <span key={name} className="text-center text-[10px] text-slate-400">{name}</span>)}
                    {matrix.map((row, rowIndex) => (
                      <div key={names[rowIndex] || rowIndex} className="contents">
                        <span className="flex items-center text-xs text-slate-400">{names[rowIndex] || `Class ${rowIndex}`}</span>
                        {row.map((count, columnIndex) => {
                          const intensity = Math.min(0.75, Number(count) / maximum)
                          return (
                            <div
                              key={`${rowIndex}-${columnIndex}`}
                              className="grid aspect-square place-items-center rounded-lg border border-cyan-300/10 text-sm font-semibold text-white"
                              style={{ backgroundColor: `rgba(34, 211, 238, ${0.08 + intensity * 0.7})` }}
                              aria-label={`${names[rowIndex]} predicted as ${names[columnIndex]}: ${count}`}
                            >
                              {count}
                            </div>
                          )
                        })}
                      </div>
                    ))}
                  </div>
                  <p className="mt-3 text-center text-[10px] text-slate-500">Predicted class →</p>
                </div>
              ) : <p className="mt-5 text-sm text-slate-500">No confusion matrix found in metrics artifact.</p>}
            </article>
          </section>

          <section className="grid gap-4 xl:grid-cols-2">
            <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <div className="flex items-center gap-2">
                <Waves className="text-cyan-300" size={18} aria-hidden="true" />
                <h2 className="text-lg font-semibold text-white">Training history</h2>
              </div>
              {metrics.training_history?.length ? (
                <div className="mt-4 h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={metrics.training_history} margin={{ top: 5, right: 12, left: -20, bottom: 5 }}>
                      <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                      <XAxis dataKey="epoch" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <YAxis domain={[0, 1]} tick={{ fill: '#64748b', fontSize: 10 }} />
                      <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                      <Line type="monotone" dataKey="train_accuracy" name="Training accuracy" stroke="#38bdf8" dot={false} />
                      <Line type="monotone" dataKey="validation_f1" name="Validation F1" stroke="#c084fc" dot={false} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="mt-4 text-sm text-slate-500">Training history is not available.</p>}
            </article>
            <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <div className="flex items-center gap-2">
                <Cpu className="text-cyan-300" size={18} aria-hidden="true" />
                <h2 className="text-lg font-semibold text-white">How predictions inform routing</h2>
              </div>
              <ol className="mt-4 space-y-4 text-sm">
                <li className="flex gap-3"><span className="text-cyan-300">01</span><span className="text-slate-300">Classical traffic measurements are scaled and encoded using PennyLane angle embedding.</span></li>
                <li className="flex gap-3"><span className="text-cyan-300">02</span><span className="text-slate-300">A variational circuit produces outputs that a learned linear layer maps to congestion classes.</span></li>
                <li className="flex gap-3"><span className="text-cyan-300">03</span><span className="text-slate-300">The predicted class selects a congestion penalty for each road’s estimated A* cost.</span></li>
                <li className="flex gap-3"><span className="text-cyan-300">04</span><span className="text-slate-300">The chosen route is evaluated in a separate SUMO run; ground-truth future labels are used for evaluation, not route selection.</span></li>
              </ol>
              <p className="mt-5 rounded-lg border border-amber-900/60 bg-amber-950/20 p-3 text-xs leading-5 text-amber-100">
                The current circuit uses the {metrics.quantum_simulator || 'configured simulator'}. These results do not demonstrate quantum advantage or superiority over classical alternatives.
              </p>
            </article>
          </section>
        </>
      )}
    </div>
  )
}

export default QuantumModel
