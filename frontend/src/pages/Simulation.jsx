import { useCallback, useEffect, useMemo, useState } from 'react'
import { Check, Info, Layers3, MousePointer2 } from 'lucide-react'
import ComparisonChart from '../components/ComparisonChart'
import CongestionTable from '../components/CongestionTable'
import ErrorState from '../components/ErrorState'
import LoadingState from '../components/LoadingState'
import RoadNetwork from '../components/RoadNetwork'
import RouteComparison from '../components/RouteComparison'
import TrafficControls from '../components/TrafficControls'
import {
  compareSimulation,
  getErrorMessage,
  getLatestPredictions,
  getLatestResults,
  getNetwork,
} from '../services/api'

const EMPTY_ARRAY = []

function numberText(value, digits = 2) {
  return value !== null && value !== undefined && Number.isFinite(Number(value))
    ? Number(value).toFixed(digits)
    : '—'
}

function Simulation() {
  const [network, setNetwork] = useState(null)
  const [savedPredictions, setSavedPredictions] = useState(null)
  const [savedComparison, setSavedComparison] = useState(null)
  const [comparison, setComparison] = useState(null)
  const [scenario, setScenario] = useState('mixed')
  const [seed, setSeed] = useState('42')
  const [departureTime, setDepartureTime] = useState('240')
  const [selectedRoad, setSelectedRoad] = useState('')
  const [showBaseline, setShowBaseline] = useState(true)
  const [showEnhanced, setShowEnhanced] = useState(true)
  const [loading, setLoading] = useState(true)
  const [running, setRunning] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [simulationError, setSimulationError] = useState('')

  const loadData = useCallback(async (refresh = false) => {
    if (refresh) setLoading(true)
    const [networkResult, predictionsResult, comparisonResult] = await Promise.allSettled([
      getNetwork(),
      getLatestPredictions(),
      getLatestResults(),
    ])
    if (networkResult.status === 'fulfilled') {
      setNetwork(networkResult.value)
      setSelectedRoad(networkResult.value.edges?.[0]?.edge_id || '')
    } else {
      setNetwork(null)
      setLoadError(getErrorMessage(networkResult.reason))
    }
    if (networkResult.status === 'fulfilled') setLoadError('')
    setSavedPredictions(predictionsResult.status === 'fulfilled' ? predictionsResult.value : null)
    setSavedComparison(comparisonResult.status === 'fulfilled' ? comparisonResult.value : null)
    setLoading(false)
  }, [])

  useEffect(() => {
    let active = true
    Promise.allSettled([getNetwork(), getLatestPredictions(), getLatestResults()])
      .then(([networkResult, predictionsResult, comparisonResult]) => {
        if (!active) return
        if (networkResult.status === 'fulfilled') {
          setNetwork(networkResult.value)
          setSelectedRoad(networkResult.value.edges?.[0]?.edge_id || '')
        } else {
          setLoadError(getErrorMessage(networkResult.reason))
        }
        setSavedPredictions(predictionsResult.status === 'fulfilled' ? predictionsResult.value : null)
        setSavedComparison(comparisonResult.status === 'fulfilled' ? comparisonResult.value : null)
        setLoading(false)
      })
    return () => { active = false }
  }, [])

  const activeComparison = comparison || savedComparison
  const predictions = comparison?.predictions
    || activeComparison?.predictions
    || savedPredictions?.road_segments
    || EMPTY_ARRAY
  const roads = useMemo(() => {
    const networkEdges = network?.edges || activeComparison?.roads || EMPTY_ARRAY
    const comparisonEdges = Object.fromEntries(
      (activeComparison?.roads || []).map((edge) => [edge.edge_id, edge]),
    )
    return networkEdges.map((edge) => ({
      ...edge,
      ...comparisonEdges[edge.edge_id],
    }))
  }, [activeComparison, network])
  const selectedData = useMemo(() => {
    const edge = roads.find((item) => item.edge_id === selectedRoad)
      || network?.edges?.[0]
      || null
    const prediction = predictions.find((item) => item.edge_id === (edge?.edge_id || selectedRoad))
    return edge ? { ...edge, ...prediction } : null
  }, [network, predictions, roads, selectedRoad])

  const runSimulation = async () => {
    if (running) return
    setRunning(true)
    setSimulationError('')
    try {
      const result = await compareSimulation({
        scenario,
        seed: Number(seed),
        departure_time: Number(departureTime),
      })
      setComparison(result)
      setSavedPredictions({ road_segments: result.predictions || [] })
      setSelectedRoad(result.predictions?.[0]?.edge_id || '')
    } catch (error) {
      setSimulationError(getErrorMessage(error))
    } finally {
      setRunning(false)
    }
  }

  const resetVisualization = () => {
    setComparison(null)
    setSimulationError('')
    setShowBaseline(true)
    setShowEnhanced(true)
    setSelectedRoad(network?.edges?.[0]?.edge_id || '')
  }

  return (
    <div className="space-y-7">
      <header className="border-b border-slate-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Interactive evaluation</p>
        <h1 className="mt-2 text-3xl font-semibold text-white">Simulation dashboard</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          Generate a seeded traffic scenario, compare static and VQC-weighted route selection, and inspect measured SUMO outcomes.
        </p>
      </header>

      <TrafficControls
        scenario={scenario}
        setScenario={setScenario}
        seed={seed}
        setSeed={setSeed}
        departureTime={departureTime}
        setDepartureTime={setDepartureTime}
        running={running}
        onRun={runSimulation}
        onReset={resetVisualization}
      />
      {running && <LoadingState label="Running prediction and two independent SUMO route evaluations. This can take a little while." />}
      {simulationError && <ErrorState message={simulationError} onRetry={runSimulation} />}
      {loadError && <ErrorState message={loadError} onRetry={() => loadData(true)} />}
      {loading && <LoadingState label="Loading SUMO network and latest saved simulation data" />}

      {!loading && (
        <>
          <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex items-center gap-2">
                  <Layers3 size={18} className="text-cyan-300" aria-hidden="true" />
                  <h2 className="text-lg font-semibold text-white">SUMO road network</h2>
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  Geometry and junction coordinates are returned by the backend. Select a road to inspect its data.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={showBaseline} onClick={() => setShowBaseline((value) => !value)} className={`rounded-lg border px-3 py-2 text-xs ${showBaseline ? 'border-sky-800 bg-sky-950/40 text-sky-200' : 'border-slate-700 text-slate-400'}`}>
                  {showBaseline ? <Check className="mr-1 inline" size={13} /> : null}Conventional A*
                </button>
                <button type="button" aria-pressed={showEnhanced} onClick={() => setShowEnhanced((value) => !value)} className={`rounded-lg border px-3 py-2 text-xs ${showEnhanced ? 'border-purple-800 bg-purple-950/40 text-purple-200' : 'border-slate-700 text-slate-400'}`}>
                  {showEnhanced ? <Check className="mr-1 inline" size={13} /> : null}VQC-enhanced A*
                </button>
              </div>
            </div>
            <RoadNetwork
              network={network}
              predictions={predictions}
              comparison={activeComparison}
              selectedRoad={selectedRoad}
              setSelectedRoad={setSelectedRoad}
              showBaseline={showBaseline}
              showEnhanced={showEnhanced}
            />
            <div className="mt-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <div className="flex items-center gap-2 text-sm font-medium text-white">
                <MousePointer2 size={16} className="text-cyan-300" aria-hidden="true" />
                Selected road: {selectedData?.edge_id || '—'}
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 lg:grid-cols-8">
                {[
                  ['Road ID', selectedData?.edge_id],
                  ['Length', selectedData?.length_m ?? selectedData?.length, 'm'],
                  ['Average speed', selectedData?.average_speed, 'm/s'],
                  ['Vehicle density', selectedData?.density, 'veh/km/lane'],
                  ['Queue length', selectedData?.queue_length, 'vehicles'],
                  ['Occupancy', selectedData?.occupancy == null ? null : `${numberText(Number(selectedData.occupancy) <= 1 ? Number(selectedData.occupancy) * 100 : selectedData.occupancy, 1)}%`],
                  ['Prediction', selectedData?.congestion],
                  ['VQC confidence', selectedData?.confidence == null ? null : `${numberText(Number(selectedData.confidence) * 100, 1)}%`],
                  ['Baseline cost', selectedData?.baseline_cost, 's'],
                  ['Dynamic cost', selectedData?.dynamic_cost, 's'],
                ].map(([label, value, unit]) => (
                  <div key={label} className="min-w-0">
                    <p className="text-slate-500">{label}</p>
                    <p className="mt-1 truncate font-medium text-slate-200">
                      {value === null || value === undefined ? '—' : `${typeof value === 'number' ? numberText(value) : value}${unit ? ` ${unit}` : ''}`}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Road-level VQC predictions</h2>
              <p className="mt-1 text-sm text-slate-500">Predictions use observed traffic features; future labels are shown only for evaluation.</p>
            </div>
            <CongestionTable predictions={predictions} selectedRoad={selectedRoad} onSelectRoad={setSelectedRoad} />
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Ambulance route comparison</h2>
              <p className="mt-1 text-sm text-slate-500">
                {activeComparison ? `Scenario ${activeComparison.scenario}, seed ${activeComparison.seed}, request time ${activeComparison.simulation_time ?? activeComparison.baseline?.requested_departure ?? '—'} s` : 'Run a simulation to compare the two route decisions.'}
              </p>
            </div>
            <RouteComparison comparison={activeComparison} />
          </section>

          <section className="space-y-4">
            <div>
              <h2 className="text-lg font-semibold text-white">Performance measurements</h2>
              <p className="mt-1 flex items-start gap-2 text-xs leading-5 text-slate-500">
                <Info size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                Charts reflect backend measurements and predictions. Incomplete journeys remain unavailable; route costs are estimates, not measured travel times.
              </p>
            </div>
            <ComparisonChart comparison={activeComparison} predictions={predictions} />
          </section>
        </>
      )}
    </div>
  )
}

export default Simulation
