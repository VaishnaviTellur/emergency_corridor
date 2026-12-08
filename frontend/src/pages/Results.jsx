import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, Filter, TableProperties } from 'lucide-react'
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
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import { getErrorMessage, getResearchResults } from '../services/api'

const isComplete = (value) => value === true || value === 1 || String(value).toLowerCase() === 'true'
const finite = (value) => value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value))
const mean = (values) => values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null
const format = (value, digits = 1) => finite(value) ? Number(value).toFixed(digits) : '—'

function downloadCsv(rows) {
  if (!rows.length) return
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))]
  const escape = (value) => {
    const text = value === null || value === undefined ? '' : String(value)
    return `"${text.replaceAll('"', '""')}"`
  }
  const content = [columns.map(escape).join(','), ...rows.map((row) => columns.map((column) => escape(row[column])).join(','))].join('\r\n')
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'emergency-corridor-research-results.csv'
  anchor.click()
  URL.revokeObjectURL(url)
}

function SummaryCard({ label, value, note }) {
  return (
    <article className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-white">{value}</p>
      {note && <p className="mt-1 text-xs text-slate-500">{note}</p>}
    </article>
  )
}

function Results() {
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [scenario, setScenario] = useState('all')
  const [sortKey, setSortKey] = useState('scenario')
  const [sortAscending, setSortAscending] = useState(true)

  const loadResults = useCallback(async (refresh = false) => {
    if (refresh) setLoading(true)
    try {
      const data = await getResearchResults()
      setResults(Array.isArray(data.results) ? data.results : [])
      setError('')
    } catch (requestError) {
      setError(getErrorMessage(requestError))
      setResults([])
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    getResearchResults()
      .then((data) => {
        if (active) setResults(Array.isArray(data.results) ? data.results : [])
      })
      .catch((requestError) => {
        if (active) setError(getErrorMessage(requestError))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => { active = false }
  }, [])

  const scenarios = useMemo(() => [...new Set(results.map((row) => row.scenario).filter(Boolean))].sort(), [results])
  const filtered = useMemo(
    () => scenario === 'all' ? results : results.filter((row) => row.scenario === scenario),
    [results, scenario],
  )
  const paired = useMemo(
    () => results.filter((row) => isComplete(row.baseline_completed)
      && isComplete(row.enhanced_completed)
      && finite(row.baseline_time)
      && finite(row.enhanced_time)),
    [results],
  )
  const pairedImprovements = paired
    .filter((row) => Number(row.baseline_time) > 0)
    .map((row) => (Number(row.baseline_time) - Number(row.enhanced_time)) / Number(row.baseline_time) * 100)

  const scenarioData = useMemo(() => scenarios.map((name) => {
    const group = paired.filter((row) => row.scenario === name)
    return {
      scenario: name,
      baseline: mean(group.map((row) => Number(row.baseline_time))),
      enhanced: mean(group.map((row) => Number(row.enhanced_time))),
    }
  }).filter((row) => row.baseline !== null || row.enhanced !== null), [paired, scenarios])

  const sorted = useMemo(() => [...filtered].sort((left, right) => {
    const a = left[sortKey]
    const b = right[sortKey]
    if (!finite(a) || !finite(b)) {
      const compared = String(a ?? '').localeCompare(String(b ?? ''), undefined, { numeric: true })
      return sortAscending ? compared : -compared
    }
    const compared = Number(a) - Number(b)
    return sortAscending ? compared : -compared
  }), [filtered, sortAscending, sortKey])

  const selectSort = (key) => {
    if (sortKey === key) setSortAscending((current) => !current)
    else {
      setSortKey(key)
      setSortAscending(true)
    }
  }

  const headers = [
    ['scenario', 'Scenario'],
    ['seed', 'Seed'],
    ['baseline_route', 'Conventional route'],
    ['enhanced_route', 'Enhanced route'],
    ['baseline_time', 'Baseline time (s)'],
    ['enhanced_time', 'Enhanced time (s)'],
    ['improvement_percent', 'Improvement (%)'],
    ['baseline_completed', 'Baseline status'],
    ['enhanced_completed', 'Enhanced status'],
  ]

  return (
    <div className="space-y-7">
      <header className="border-b border-slate-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Experimental evidence</p>
        <h1 className="mt-2 text-3xl font-semibold text-white">Research results</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          Results are loaded from the project CSV. Paired travel-time summaries include only experiments where both routes completed; incomplete trials and negative improvements remain visible.
        </p>
      </header>

      {error && <ErrorState message={error} onRetry={() => loadResults(true)} />}
      {loading && <LoadingState label="Loading experiment records from the backend" />}

      {!loading && !error && (
        <>
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Research summary">
            <SummaryCard label="Total experiments" value={results.length} />
            <SummaryCard label="Completed paired trials" value={paired.length} note="Both ambulances arrived" />
            <SummaryCard label="Baseline completion rate" value={`${format(results.length ? results.filter((row) => isComplete(row.baseline_completed)).length / results.length * 100 : null)}%`} />
            <SummaryCard label="Enhanced completion rate" value={`${format(results.length ? results.filter((row) => isComplete(row.enhanced_completed)).length / results.length * 100 : null)}%`} />
            <SummaryCard label="Mean paired improvement" value={`${format(mean(pairedImprovements))}%`} note="Negative values are retained" />
            <SummaryCard label="Mean paired baseline time" value={`${format(mean(paired.map((row) => Number(row.baseline_time))))} s`} />
            <SummaryCard label="Mean paired enhanced time" value={`${format(mean(paired.map((row) => Number(row.enhanced_time))))} s`} />
          </section>

          <section className="grid gap-4 lg:grid-cols-2">
            <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">Paired travel time by scenario</h2>
              {scenarioData.length ? (
                <div className="h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={scenarioData} margin={{ top: 5, right: 8, left: -18, bottom: 5 }}>
                      <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
                      <XAxis dataKey="scenario" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                      <YAxis tick={{ fill: '#64748b', fontSize: 10 }} />
                      <Tooltip contentStyle={{ background: '#0f172a', border: '1px solid #334155', borderRadius: 8 }} />
                      <Legend />
                      <Bar dataKey="baseline" name="Conventional A*" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="enhanced" name="VQC-enhanced A*" fill="#c084fc" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : <p className="flex h-72 items-center justify-center text-sm text-slate-500">No completed paired experiments to chart.</p>}
            </article>
            <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
              <h2 className="mb-4 text-sm font-semibold text-white">Scenario coverage</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {scenarios.map((name) => {
                  const allRows = results.filter((row) => row.scenario === name)
                  const pairedRows = paired.filter((row) => row.scenario === name)
                  return (
                    <div key={name} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
                      <p className="font-medium capitalize text-white">{name.replace('_', ' ')}</p>
                      <p className="mt-2 text-xs text-slate-400">{allRows.length} experiments · {pairedRows.length} paired completions</p>
                      <p className="mt-1 text-xs text-slate-500">Mean paired change: {format(mean(pairedRows.filter((row) => Number(row.baseline_time) > 0).map((row) => (Number(row.baseline_time) - Number(row.enhanced_time)) / Number(row.baseline_time) * 100)))}%</p>
                    </div>
                  )
                })}
              </div>
            </article>
          </section>

          <section className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <div className="flex items-center gap-2">
                  <TableProperties size={17} className="text-cyan-300" aria-hidden="true" />
                  <h2 className="text-lg font-semibold text-white">Individual experiments</h2>
                </div>
                <p className="mt-1 text-xs text-slate-500">{filtered.length} of {results.length} records · select a column heading to sort</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300">
                  <Filter size={14} aria-hidden="true" />
                  <span className="sr-only">Filter by scenario</span>
                  <select value={scenario} onChange={(event) => setScenario(event.target.value)} className="bg-transparent outline-none">
                    <option value="all">All scenarios</option>
                    {scenarios.map((name) => <option key={name} value={name}>{name}</option>)}
                  </select>
                </label>
                <button type="button" onClick={() => downloadCsv(filtered)} disabled={!filtered.length} className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-300 hover:border-slate-500 disabled:opacity-40">
                  <Download size={14} aria-hidden="true" /> Export CSV
                </button>
              </div>
            </div>
            {sorted.length ? (
              <div className="overflow-x-auto rounded-xl border border-slate-800">
                <table className="w-full min-w-[1180px] border-collapse text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400">
                    <tr>
                      {headers.map(([key, label]) => (
                        <th key={key} className="px-3 py-3 font-medium">
                          <button type="button" onClick={() => selectSort(key)} className="hover:text-white" aria-label={`Sort by ${label}`}>
                            {label}{sortKey === key ? (sortAscending ? ' ↑' : ' ↓') : ''}
                          </button>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800">
                    {sorted.map((row, index) => {
                      const pairedRow = finite(row.baseline_time) && finite(row.enhanced_time)
                      const improvement = pairedRow && Number(row.baseline_time) > 0
                        ? (Number(row.baseline_time) - Number(row.enhanced_time)) / Number(row.baseline_time) * 100
                        : null
                      return (
                        <tr key={`${row.scenario}-${row.seed}-${index}`} className="bg-slate-900/40">
                          <td className="px-3 py-3 capitalize text-slate-200">{String(row.scenario || '—').replace('_', ' ')}</td>
                          <td className="px-3 py-3 text-slate-300">{row.seed ?? '—'}</td>
                          <td className="px-3 py-3 text-slate-300">{row.baseline_route || '—'}</td>
                          <td className="px-3 py-3 text-slate-300">{row.enhanced_route || '—'}</td>
                          <td className="px-3 py-3 text-slate-300">{format(row.baseline_time)}</td>
                          <td className="px-3 py-3 text-slate-300">{format(row.enhanced_time)}</td>
                          <td className={`px-3 py-3 font-medium ${improvement < 0 ? 'text-red-300' : improvement > 0 ? 'text-emerald-300' : 'text-slate-300'}`}>{improvement === null ? '—' : `${format(improvement)}%`}</td>
                          <td className="px-3 py-3">{isComplete(row.baseline_completed) ? <span className="text-emerald-300">Completed</span> : <span className="text-amber-300">Incomplete</span>}</td>
                          <td className="px-3 py-3">{isComplete(row.enhanced_completed) ? <span className="text-emerald-300">Completed</span> : <span className="text-amber-300">Incomplete</span>}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-500">No experiment records match this filter.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}

export default Results
