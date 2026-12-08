import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowRight,
  Atom,
  CarFront,
  CircleCheck,
  Clock3,
  GitBranch,
  RefreshCw,
  Route,
  Server,
  Waypoints,
} from 'lucide-react'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import StatusCard from '../components/StatusCard'
import { getBackendStatus, getErrorMessage, getLatestResults, getNetwork } from '../services/api'

const scenarios = ['low', 'medium', 'high', 'mixed', 'upper_busy', 'lower_busy']

function Home() {
  const [status, setStatus] = useState(null)
  const [network, setNetwork] = useState(null)
  const [latest, setLatest] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const loadOverview = useCallback(async (refresh = false) => {
    if (refresh) setLoading(true)
    const [statusResult, networkResult, latestResult] = await Promise.allSettled([
      getBackendStatus(),
      getNetwork(),
      getLatestResults(),
    ])
    if (statusResult.status === 'fulfilled') {
      setStatus(statusResult.value)
      setError(networkResult.status === 'rejected' ? getErrorMessage(networkResult.reason) : '')
    } else {
      setStatus(null)
      setError(getErrorMessage(statusResult.reason))
    }
    if (networkResult.status === 'rejected' && statusResult.status === 'fulfilled') {
      setError(getErrorMessage(networkResult.reason))
    } else if (statusResult.status === 'fulfilled') {
      setError('')
    }
    setNetwork(networkResult.status === 'fulfilled' ? networkResult.value : null)
    setLatest(latestResult.status === 'fulfilled' ? latestResult.value : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.allSettled([getBackendStatus(), getNetwork(), getLatestResults()])
      .then(([statusResult, networkResult, latestResult]) => {
        if (!active) return
        if (statusResult.status === 'fulfilled') {
          setStatus(statusResult.value)
        } else {
          setStatus(null)
          setError(getErrorMessage(statusResult.reason))
        }
        setNetwork(networkResult.status === 'fulfilled' ? networkResult.value : null)
        setLatest(latestResult.status === 'fulfilled' ? latestResult.value : null)
        setLoading(false)
      })
    return () => { active = false }
  }, [])

  const ready = status?.readiness
  const cards = [
    {
      title: 'FastAPI backend',
      value: status?.backend || 'Unavailable',
      description: 'Live API response',
      icon: Server,
      state: status?.backend === 'Connected' ? 'ready' : 'error',
    },
    {
      title: 'SUMO simulation',
      value: ready?.simulation_ready ? 'Ready' : 'Not ready',
      description: ready?.simulation_ready
        ? 'Executable, network, and configuration found'
        : 'Check SUMO installation and network files',
      icon: CarFront,
      state: ready?.simulation_ready ? 'ready' : 'warning',
    },
    {
      title: 'VQC inference',
      value: ready?.model_inference === 'success' ? 'Verified' : 'Unavailable',
      description: ready?.model_files_available
        ? 'Model files found; inference is checked separately'
        : 'Model and/or scaler file is missing',
      icon: Atom,
      state: ready?.model_inference === 'success' ? 'ready' : 'warning',
    },
    {
      title: 'A* routing',
      value: ready?.routing_ready ? 'Ready' : 'Not ready',
      description: 'Directed route graph connectivity check',
      icon: Route,
      state: ready?.routing_ready ? 'ready' : 'warning',
    },
  ]

  return (
    <div className="space-y-8">
      <section className="flex flex-col justify-between gap-5 border-b border-slate-800 pb-7 lg:flex-row lg:items-end">
        <div>
          <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">
            <Activity size={15} aria-hidden="true" />
            Emergency traffic intelligence
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
            Smart Emergency Corridor
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">
            Evaluate congestion-aware ambulance routing by combining SUMO traffic simulation,
            Variational Quantum Classifier predictions, and A* route search.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 self-start lg:self-auto">
          <button type="button" onClick={() => loadOverview(true)} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-700 px-4 py-2.5 text-sm text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-50">
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            Refresh status
          </button>
          <Link to="/simulation" className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300">
            Open simulation
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </section>

      {error && <ErrorState message={error} onRetry={() => loadOverview(true)} />}
      {loading && <LoadingState label="Checking backend and loading saved results" />}

      {!loading && status && (
        <section aria-labelledby="readiness-title">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="readiness-title" className="text-lg font-semibold text-white">System readiness</h2>
              <p className="mt-1 text-sm text-slate-500">Values are read from the running backend.</p>
            </div>
            {ready?.model_inference_error && (
              <p className="max-w-xl text-xs text-amber-300" role="status">
                VQC inference check: {ready.model_inference_error}
              </p>
            )}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((card) => <StatusCard key={card.title} {...card} />)}
          </div>
        </section>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4" aria-label="Network and experiment snapshot">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-sm text-slate-400">SUMO road segments</p>
          <p className="mt-2 text-3xl font-semibold text-white">{network?.road_segment_count ?? '—'}</p>
          <p className="mt-2 text-xs text-slate-500">Includes access and destination connectors</p>
        </article>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
          <p className="text-sm text-slate-400">Routing junctions</p>
          <p className="mt-2 text-3xl font-semibold text-white">{network?.routing_junction_count ?? network?.junction_count ?? '—'}</p>
          <p className="mt-2 text-xs text-slate-500">Graph nodes returned by the API</p>
        </article>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:col-span-2">
          <div className="flex items-center gap-2 text-sm text-slate-400">
            <Clock3 size={16} aria-hidden="true" />
            Latest saved comparison
          </div>
          {latest ? (
            <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <p><span className="text-slate-500">Scenario: </span><span className="text-white">{latest.scenario}</span></p>
              <p><span className="text-slate-500">Conventional: </span><span className="text-white">{latest.baseline?.completed ? `${latest.baseline.travel_time} s` : 'Not completed'}</span></p>
              <p><span className="text-slate-500">VQC-enhanced: </span><span className="text-white">{latest.enhanced?.completed ? `${latest.enhanced.travel_time} s` : 'Not completed'}</span></p>
            </div>
          ) : (
            <p className="mt-3 text-sm text-slate-500">No saved comparison is available yet.</p>
          )}
        </article>
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.3fr_0.7fr]">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <Waypoints size={18} className="text-cyan-300" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-white">Evaluation workflow</h2>
          </div>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ['01', 'SUMO traffic', 'Seeded demand across road corridors'],
              ['02', 'VQC prediction', 'Four measured traffic features per road'],
              ['03', 'A* routing', 'Compare free-flow and predicted costs'],
              ['04', 'Travel-time test', 'Run each selected route independently'],
            ].map(([number, title, detail]) => (
              <div key={number} className="rounded-xl border border-slate-800 bg-slate-950/70 p-4">
                <span className="text-xs font-semibold text-cyan-300">{number}</span>
                <h3 className="mt-3 text-sm font-semibold text-white">{title}</h3>
                <p className="mt-2 text-xs leading-5 text-slate-500">{detail}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <div className="flex items-center gap-2">
            <GitBranch size={18} className="text-cyan-300" aria-hidden="true" />
            <h2 className="text-lg font-semibold text-white">Traffic scenarios</h2>
          </div>
          <p className="mt-2 text-sm text-slate-500">Available demand profiles in the evaluation pipeline.</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {scenarios.map((scenario) => (
              <span key={scenario} className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-slate-300">{scenario}</span>
            ))}
          </div>
        </div>
      </section>

      <section className="grid gap-3 sm:grid-cols-3" aria-label="Dashboard navigation">
        {[
          { to: '/simulation', icon: CarFront, title: 'Run a simulation', detail: 'Set scenario, seed, and dispatch time.' },
          { to: '/results', icon: CircleCheck, title: 'Review experiments', detail: 'Explore paired and incomplete trials.' },
          { to: '/model', icon: Atom, title: 'Inspect the VQC', detail: 'View evaluation metrics and circuit details.' },
        ].map(({ to, icon: Icon, title, detail }) => (
          <Link key={to} to={to} className="group rounded-xl border border-slate-800 bg-slate-900/50 p-4 transition hover:border-cyan-900 hover:bg-slate-900">
            <div className="flex items-center justify-between">
              <Icon size={19} className="text-cyan-300" aria-hidden="true" />
              <ArrowRight size={16} className="text-slate-600 transition group-hover:translate-x-1 group-hover:text-cyan-300" aria-hidden="true" />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-white">{title}</h3>
            <p className="mt-1 text-xs text-slate-500">{detail}</p>
          </Link>
        ))}
      </section>
    </div>
  )
}

export default Home
