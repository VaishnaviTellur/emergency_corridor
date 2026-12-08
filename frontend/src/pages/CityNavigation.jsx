import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Ambulance,
  CircleAlert,
  Clock3,
  Crosshair,
  LocateFixed,
  MapPin,
  Pause,
  Play,
  RotateCcw,
  Route,
  Search,
  ShieldAlert,
  Square,
} from 'lucide-react'
import L from 'leaflet'
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import SumoSimulationView from '../components/SumoSimulationView'
import {
  deleteCityPlan,
  getErrorMessage,
  getNavigationNetwork,
  getNavigationStatus,
  planCityRoute,
  searchNavigationLocations,
  simulateCityPlan,
} from '../services/api'

const CITY_CENTER = [13.3285139, 77.1265622]
const ORIGIN_ICON = L.divIcon({
  className: 'route-marker route-marker-origin',
  html: 'A',
  iconSize: [34, 34],
  iconAnchor: [17, 17],
})
const DESTINATION_ICON = L.divIcon({
  className: 'route-marker route-marker-destination',
  html: 'B',
  iconSize: [34, 34],
  iconAnchor: [17, 17],
})

function createAmbulanceIcon(heading = 0) {
  const safeHeading = Number.isFinite(heading) ? heading - 90 : -90
  return L.divIcon({
    className: 'ambulance-marker-container',
    html: `<span class="ambulance-sprite" style="transform:rotate(${safeHeading}deg)"><i></i><b>+</b></span>`,
    iconSize: [42, 30],
    iconAnchor: [21, 15],
  })
}

function MapPicker({ mode, onPick }) {
  useMapEvents({
    click(event) {
      if (mode) {
        onPick(mode, {
          latitude: event.latlng.lat,
          longitude: event.latlng.lng,
          label: 'Selected map point',
        })
      }
    },
  })
  return null
}

function RouteMapView({ geometry }) {
  const map = useMap()

  useEffect(() => {
    if (geometry?.length > 1) {
      map.fitBounds(geometry, { padding: [40, 40], maxZoom: 16 })
    }
  }, [geometry, map])

  return null
}

function LocationSearch({
  title,
  role,
  value,
  onChange,
  onSubmit,
  onSelect,
  results,
  searching,
  disabled,
}) {
  return (
    <div className="relative">
      <form className="space-y-1.5" onSubmit={(event) => onSubmit(event, role, value)}>
        <label htmlFor={`${role}-search`} className="block text-xs font-semibold uppercase tracking-wide text-slate-500">
          {title}
        </label>
        <div className="flex gap-2">
          <div className="relative min-w-0 flex-1">
            {role === 'source'
              ? <MapPin className="pointer-events-none absolute left-3 top-3 text-sky-600" size={16} aria-hidden="true" />
              : <MapPin className="pointer-events-none absolute left-3 top-3 text-rose-600" size={16} aria-hidden="true" />}
            <input
              id={`${role}-search`}
              value={value}
              disabled={disabled}
              onChange={(event) => onChange(role, event.target.value)}
              placeholder="Search a Tumakuru place"
              autoComplete="off"
              className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 focus:border-cyan-600 focus:ring-2 focus:ring-cyan-100"
            />
          </div>
          <button
            type="submit"
            disabled={searching || disabled}
            aria-label={`Search ${role}`}
            className="rounded-xl border border-slate-300 bg-white px-3 text-slate-600 transition hover:border-cyan-600 hover:text-cyan-700 disabled:opacity-50"
          >
            <Search size={17} aria-hidden="true" />
          </button>
        </div>
      </form>

      {results.length > 0 && (
        <div className="absolute left-0 right-0 top-[4.35rem] z-30 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          {results.map((result) => (
            <button
              type="button"
              key={`${result.latitude},${result.longitude},${result.label}`}
              onClick={() => onSelect(role, result)}
              className="block w-full border-b border-slate-100 px-3 py-2.5 text-left text-xs leading-5 text-slate-700 last:border-b-0 hover:bg-cyan-50"
            >
              {result.label}
            </button>
          ))}
        </div>
      )}
      {searching && <p className="mt-1 text-xs text-cyan-700" role="status">Searching OpenStreetMap…</p>}
    </div>
  )
}

function formatSeconds(value) {
  return Number.isFinite(value) ? `${value.toFixed(1)} s` : '—'
}

function formatDistance(value) {
  return Number.isFinite(value) ? `${(value / 1000).toFixed(2)} km` : '—'
}

function CityNavigation() {
  const [navigationStatus, setNavigationStatus] = useState(null)
  const [statusError, setStatusError] = useState('')
  const [network, setNetwork] = useState(null)
  const [networkLoading, setNetworkLoading] = useState(false)
  const [networkError, setNetworkError] = useState('')
  const [source, setSource] = useState(null)
  const [destination, setDestination] = useState(null)
  const [sourceQuery, setSourceQuery] = useState('')
  const [destinationQuery, setDestinationQuery] = useState('')
  const [searchState, setSearchState] = useState({ role: '', results: [] })
  const [searchingRole, setSearchingRole] = useState('')
  const [pickMode, setPickMode] = useState('')
  const [traffic, setTraffic] = useState('typical')
  const [seed, setSeed] = useState('42')
  const [plan, setPlan] = useState(null)
  const [simulation, setSimulation] = useState(null)
  const [routeError, setRouteError] = useState('')
  const [planning, setPlanning] = useState(false)
  const [simulating, setSimulating] = useState(false)
  const [simulationAttempted, setSimulationAttempted] = useState(false)
  const [usingGps, setUsingGps] = useState(false)
  const [showAlternateRoute, setShowAlternateRoute] = useState(true)
  const [algorithm, setAlgorithm] = useState('enhanced')
  const [playing, setPlaying] = useState(false)
  const [playbackSpeed, setPlaybackSpeed] = useState(1)
  const [frameIndex, setFrameIndex] = useState(0)
  const pendingPlanId = useRef(null)
  const releaseRequest = useRef(null)

  useEffect(() => {
    let active = true
    getNavigationStatus()
      .then(async (status) => {
        if (!active) return
        setNavigationStatus(status)
        setStatusError('')
        if (!status.available) return
        setNetworkLoading(true)
        try {
          const cityNetwork = await getNavigationNetwork()
          if (active) setNetwork(cityNetwork)
        } catch (error) {
          if (active) setNetworkError(getErrorMessage(error))
        } finally {
          if (active) setNetworkLoading(false)
        }
      })
      .catch((error) => {
        if (active) setStatusError(getErrorMessage(error))
      })
    return () => { active = false }
  }, [])

  useEffect(() => () => {
    const planId = pendingPlanId.current
    if (planId) {
      deleteCityPlan(planId).catch((error) => {
        console.warn('Unable to release the pending SUMO route plan:', getErrorMessage(error))
      })
    }
  }, [])

  const activeRun = simulation?.runs?.[algorithm] || null
  const frames = activeRun?.frames || []
  const visibleFrameIndex = Math.min(frameIndex, Math.max(0, frames.length - 1))
  const activeFrame = frames[visibleFrameIndex] || null
  const activeAmbulance = activeFrame?.ambulance || null
  const selectedRoute = plan?.[algorithm] || null
  const alternateAlgorithm = algorithm === 'enhanced' ? 'baseline' : 'enhanced'
  const alternateRoute = plan?.[alternateAlgorithm] || null
  const routeAvailable = navigationStatus?.available === true
  const isPicking = Boolean(pickMode)
  const ambulanceIcon = useMemo(
    () => createAmbulanceIcon(activeAmbulance?.heading_deg),
    [activeAmbulance?.heading_deg],
  )

  const displayedRouteLine = useMemo(
    () => selectedRoute?.geometry || [],
    [selectedRoute],
  )
  const projectedRoute = useMemo(
    () => selectedRoute?.projected_geometry || [],
    [selectedRoute],
  )

  useEffect(() => {
    if (!playing || frames.length < 2) return undefined
    const timer = window.setInterval(() => {
      setFrameIndex((current) => Math.min(current + 1, frames.length - 1))
    }, 1000 / playbackSpeed)
    return () => window.clearInterval(timer)
  }, [frameIndex, frames.length, playbackSpeed, playing])

  const releasePendingPlan = async () => {
    if (releaseRequest.current) {
      await releaseRequest.current
      return
    }
    const planId = pendingPlanId.current
    if (!planId) return
    pendingPlanId.current = null
    const request = deleteCityPlan(planId).catch((error) => {
      if (error.response?.status === 404 || error.response?.status === 410) return
      pendingPlanId.current = planId
      throw error
    })
    releaseRequest.current = request
    try {
      await request
    } finally {
      releaseRequest.current = null
    }
  }

  const clearJourney = () => {
    setPlaying(false)
    setFrameIndex(0)
    setPlan(null)
    setSimulation(null)
    setSimulationAttempted(false)
    if (pendingPlanId.current) {
      releasePendingPlan().catch((error) => {
        setRouteError(getErrorMessage(error))
      })
    }
  }

  const updateQuery = (role, value) => {
    if (plan) clearJourney()
    if (role === 'source') setSourceQuery(value)
    else setDestinationQuery(value)
    setSearchState({ role: '', results: [] })
  }

  const submitSearch = async (event, role, query) => {
    event.preventDefault()
    setRouteError('')
    if (query.trim().length < 3) {
      setRouteError('Enter at least three characters to search for a place.')
      return
    }
    setSearchingRole(role)
    setSearchState({ role: '', results: [] })
    try {
      const response = await searchNavigationLocations(query.trim())
      setSearchState({ role, results: response.results || [] })
      if (!response.results?.length) {
        setRouteError('No matching Tumakuru-area places were found.')
      }
    } catch (error) {
      setRouteError(getErrorMessage(error))
    } finally {
      setSearchingRole('')
    }
  }

  const selectLocation = (role, place) => {
    const value = {
      latitude: place.latitude,
      longitude: place.longitude,
      label: place.label,
    }
    if (role === 'source') {
      setSource(value)
      setSourceQuery(place.label)
    } else {
      setDestination(value)
      setDestinationQuery(place.label)
    }
    setSearchState({ role: '', results: [] })
    setPickMode('')
    clearJourney()
  }

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      setRouteError('This browser does not support location access.')
      return
    }
    setUsingGps(true)
    setRouteError('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setSource({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          label: 'Current GPS location',
        })
        setSourceQuery('Current GPS location')
        clearJourney()
        setUsingGps(false)
      },
      (error) => {
        setRouteError(`Unable to read your location: ${error.message}`)
        setUsingGps(false)
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    )
  }

  const requestRoute = async () => {
    if (!source || !destination || planning || simulating || !routeAvailable) return
    setPlanning(true)
    setRouteError('')
    setPlaying(false)
    setSimulation(null)
    setSimulationAttempted(false)
    try {
      await releasePendingPlan()
      const result = await planCityRoute({
        source_latitude: source.latitude,
        source_longitude: source.longitude,
        destination_latitude: destination.latitude,
        destination_longitude: destination.longitude,
        source_label: source.label,
        destination_label: destination.label,
        traffic,
        seed: Number(seed),
        departure_time: 180,
      })
      pendingPlanId.current = result.plan_id
      setPlan(result)
      setAlgorithm('enhanced')
      setFrameIndex(0)
    } catch (error) {
      setRouteError(getErrorMessage(error))
    } finally {
      setPlanning(false)
    }
  }

  const startSimulation = async () => {
    if (!plan?.plan_id || simulating || simulationAttempted) return
    setSimulating(true)
    setSimulationAttempted(true)
    setRouteError('')
    setPlaying(false)
    pendingPlanId.current = null
    try {
      const result = await simulateCityPlan(plan.plan_id)
      setSimulation(result)
      setFrameIndex(0)
      setPlaying(result.runs?.[algorithm]?.frames?.length > 1)
    } catch (error) {
      setRouteError(getErrorMessage(error))
    } finally {
      setSimulating(false)
    }
  }

  const routeButtonDisabled = (
    !routeAvailable
    || !source
    || !destination
    || planning
    || simulating
    || !/^\d+$/.test(seed)
    || Number(seed) > 2147483647
  )

  const journeyStatus = activeRun
    ? activeAmbulance?.arrived
      ? 'Destination reached'
      : !activeRun.completed && visibleFrameIndex >= frames.length - 1
        ? 'Journey incomplete'
        : activeAmbulance
          ? 'En route'
          : 'Waiting for departure'
    : simulationAttempted
      ? 'Simulation unavailable'
      : plan
        ? 'Route ready'
        : 'Choose locations'
  const playbackOutcome = activeRun
    ? activeAmbulance?.arrived
      ? 'Destination reached'
      : !activeRun.completed && visibleFrameIndex >= frames.length - 1
      ? 'Journey incomplete'
      : 'Recorded playback'
    : ''

  const elapsedSeconds = activeFrame && plan
    ? Math.max(0, activeFrame.time - plan.observation_time)
    : null
  const comparison = simulation?.comparison
  const baselineRun = simulation?.runs?.baseline
  const enhancedRun = simulation?.runs?.enhanced

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1500px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="rounded-xl bg-cyan-50 p-2 text-cyan-700">
              <Ambulance size={24} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-base font-semibold text-slate-900">Smart Emergency Corridor</h1>
              <p className="text-xs text-slate-500">Tumakuru · synchronized SUMO route research</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className={`flex items-center gap-1.5 text-xs ${statusError ? 'text-rose-700' : routeAvailable ? 'text-emerald-700' : 'text-amber-700'}`}>
              <i className={`h-2 w-2 rounded-full ${statusError ? 'bg-rose-500' : routeAvailable ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {statusError ? 'Backend unavailable' : routeAvailable ? 'Backend connected' : 'City network unavailable'}
            </span>
            <span className="hidden items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-xs text-amber-800 sm:inline-flex">
              <ShieldAlert size={14} aria-hidden="true" />
              Research prototype — not for dispatch
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1500px] space-y-4 px-4 py-4 sm:px-6 sm:py-6">
        <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                <Route size={17} className="text-cyan-700" aria-hidden="true" />
                Journey planner
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Plan the route first. SUMO journeys begin only when you start the simulation.
              </p>
            </div>
            {navigationStatus?.available && (
              <span className="text-xs text-slate-500">
                {navigationStatus.edge_count.toLocaleString()} emergency-access roads
              </span>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_minmax(220px,1fr)_auto_auto] xl:items-end">
            <LocationSearch
              title="Origin"
              role="source"
              value={sourceQuery}
              onChange={updateQuery}
              onSubmit={submitSearch}
              onSelect={selectLocation}
              results={searchState.role === 'source' ? searchState.results : []}
              searching={searchingRole === 'source'}
              disabled={planning || simulating}
            />
            <LocationSearch
              title="Destination"
              role="destination"
              value={destinationQuery}
              onChange={updateQuery}
              onSubmit={submitSearch}
              onSelect={selectLocation}
              results={searchState.role === 'destination' ? searchState.results : []}
              searching={searchingRole === 'destination'}
              disabled={planning || simulating}
            />
            <button
              type="button"
              onClick={useCurrentLocation}
              disabled={usingGps || planning || simulating}
              className="inline-flex h-[42px] items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-sm text-slate-700 hover:border-cyan-600 hover:text-cyan-800 disabled:opacity-50"
            >
              {usingGps ? <Crosshair size={16} className="animate-pulse" /> : <LocateFixed size={16} />}
              Use My Location
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                aria-pressed={pickMode === 'source'}
                disabled={planning || simulating}
                onClick={() => setPickMode((current) => current === 'source' ? '' : 'source')}
                className={`h-[42px] rounded-xl border px-3 text-xs ${pickMode === 'source' ? 'border-sky-500 bg-sky-50 text-sky-800' : 'border-slate-300 text-slate-600 hover:border-sky-500'}`}
              >
                Select Source on Map
              </button>
              <button
                type="button"
                aria-pressed={pickMode === 'destination'}
                disabled={planning || simulating}
                onClick={() => setPickMode((current) => current === 'destination' ? '' : 'destination')}
                className={`h-[42px] rounded-xl border px-3 text-xs ${pickMode === 'destination' ? 'border-rose-500 bg-rose-50 text-rose-800' : 'border-slate-300 text-slate-600 hover:border-rose-500'}`}
              >
                Select Destination
              </button>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="block text-xs text-slate-500">
              Simulated traffic
              <select
                value={traffic}
                onChange={(event) => {
                  clearJourney()
                  setTraffic(event.target.value)
                }}
                disabled={planning || simulating}
                className="mt-1 block rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-cyan-600"
              >
                <option value="light">Light demand</option>
                <option value="typical">Typical demand</option>
                <option value="busy">Busy demand</option>
              </select>
            </label>
            <label className="block text-xs text-slate-500">
              Repeatable seed
              <input
                type="number"
                min="0"
                max="2147483647"
                value={seed}
                onChange={(event) => {
                  clearJourney()
                  setSeed(event.target.value)
                }}
                disabled={planning || simulating}
                className="mt-1 block w-32 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-cyan-600"
              />
            </label>
            <button
              type="button"
              onClick={requestRoute}
              disabled={routeButtonDisabled}
              className="inline-flex min-w-48 items-center justify-center gap-2 rounded-xl bg-cyan-700 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-cyan-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {planning ? <Activity size={17} className="animate-pulse" /> : <Route size={17} />}
              {planning ? 'Finding optimal route…' : 'Find Optimal Route'}
            </button>
            {plan && !simulating && (
              <button
                type="button"
                onClick={clearJourney}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2.5 text-xs text-slate-600 hover:border-rose-400 hover:text-rose-700"
              >
                <Square size={13} aria-hidden="true" />
                Clear
              </button>
            )}
          </div>

          {isPicking && (
            <p className="mt-3 rounded-lg bg-cyan-50 px-3 py-2 text-xs text-cyan-800" role="status">
              Click the geographical map to set the {pickMode}.
            </p>
          )}
          {statusError && (
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800" role="alert">
              Backend status unavailable: {statusError}
            </p>
          )}
          {navigationStatus && !routeAvailable && (
            <div className="mt-3 rounded-lg bg-amber-50 p-3 text-xs leading-5 text-amber-900" role="status">
              <p className="flex items-center gap-2 font-semibold"><CircleAlert size={15} />City routing is unavailable</p>
              <p className="mt-1">{navigationStatus.reason}</p>
              <p className="mt-2 break-all rounded bg-white/70 p-2 font-mono text-[11px]">{navigationStatus.import_command}</p>
            </div>
          )}
          {routeError && (
            <p className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs leading-5 text-rose-800" role="alert">
              {routeError}
            </p>
          )}
        </section>

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <MapPin size={16} className="text-cyan-700" aria-hidden="true" />
              Geographical Route Map · Tumakuru, Karnataka
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-sky-600" />Origin</span>
              <span className="inline-flex items-center gap-1.5"><i className="h-2.5 w-2.5 rounded-full bg-rose-600" />Destination</span>
              <span className="inline-flex items-center gap-1.5"><i className="h-0.5 w-4 bg-blue-600" />Selected SUMO route</span>
            </div>
          </div>
          {isPicking && (
            <div className="absolute z-10 ml-4 mt-3 rounded-lg bg-white/95 px-3 py-2 text-xs text-cyan-800 shadow">
              Click the map to set the {pickMode}.
            </div>
          )}
          <MapContainer
            center={CITY_CENTER}
            zoom={14}
            scrollWheelZoom
            className="h-[55vh] min-h-[400px] w-full"
          >
            <TileLayer
              attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
              url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            />
            <MapPicker
              mode={pickMode}
              onPick={(role, place) => {
                selectLocation(role, place)
                if (role === 'source') setSourceQuery('Map-selected origin')
                else setDestinationQuery('Map-selected destination')
              }}
            />
            <RouteMapView geometry={displayedRouteLine} />
            {showAlternateRoute && alternateRoute?.geometry?.length > 1 && (
              <Polyline
                positions={alternateRoute.geometry}
                pathOptions={{ color: '#64748b', weight: 4, opacity: 0.65, dashArray: '7 8' }}
              />
            )}
            {displayedRouteLine.length > 1 && (
              <Polyline
                positions={displayedRouteLine}
                pathOptions={{ color: '#2563eb', weight: 6, opacity: 0.9 }}
              />
            )}
            {(plan?.source?.selected || source) && (
              <CircleMarker
                center={[
                  (plan?.source?.selected || source).latitude,
                  (plan?.source?.selected || source).longitude,
                ]}
                radius={5}
                pathOptions={{ color: '#fff', weight: 2, fillColor: '#0ea5e9', fillOpacity: 1 }}
              />
            )}
            {(plan?.destination?.selected || destination) && (
              <CircleMarker
                center={[
                  (plan?.destination?.selected || destination).latitude,
                  (plan?.destination?.selected || destination).longitude,
                ]}
                radius={5}
                pathOptions={{ color: '#fff', weight: 2, fillColor: '#e11d48', fillOpacity: 1 }}
              />
            )}
            {plan?.source?.snapped && (
              <CircleMarker
                center={[plan.source.snapped.latitude, plan.source.snapped.longitude]}
                radius={4}
                pathOptions={{ color: '#075985', weight: 2, fillColor: '#fff', fillOpacity: 1 }}
              />
            )}
            {plan?.destination?.snapped && (
              <CircleMarker
                center={[plan.destination.snapped.latitude, plan.destination.snapped.longitude]}
                radius={4}
                pathOptions={{ color: '#9f1239', weight: 2, fillColor: '#fff', fillOpacity: 1 }}
              />
            )}
            {(plan?.source?.selected || source) && (
              <Marker
                position={[
                  (plan?.source?.selected || source).latitude,
                  (plan?.source?.selected || source).longitude,
                ]}
                icon={ORIGIN_ICON}
                title="Selected source"
              />
            )}
            {(plan?.destination?.selected || destination) && (
              <Marker
                position={[
                  (plan?.destination?.selected || destination).latitude,
                  (plan?.destination?.selected || destination).longitude,
                ]}
                icon={DESTINATION_ICON}
                title="Selected destination"
              />
            )}
            {(activeFrame?.background_vehicles || []).map((vehicle) => (
              <CircleMarker
                key={vehicle.vehicle_id}
                center={[vehicle.latitude, vehicle.longitude]}
                radius={3}
                pathOptions={{ color: '#92400e', weight: 1, fillColor: '#f59e0b', fillOpacity: 0.9 }}
              />
            ))}
            {activeAmbulance?.latitude != null && activeAmbulance?.longitude != null && (
              <Marker
                position={[activeAmbulance.latitude, activeAmbulance.longitude]}
                icon={ambulanceIcon}
                title={`SUMO ambulance · ${activeAmbulance.speed_kmh?.toFixed(1) ?? '—'} km/h`}
              />
            )}
          </MapContainer>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-[11px] text-slate-500">
            <span>
              {plan
                ? `Route begins ${plan.source.snapped.snap_distance_m} m from selected origin and ends ${plan.destination.snapped.snap_distance_m} m from selected destination.`
                : 'Select locations by search, GPS, or map click; route geometry comes from the SUMO network.'}
            </span>
            <span>Map data © OpenStreetMap contributors</span>
          </div>
        </section>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Shared ambulance telemetry">
          {[
            ['Speed', activeAmbulance?.speed_kmh == null ? '—' : `${activeAmbulance.speed_kmh.toFixed(1)} km/h`],
            ['Elapsed', elapsedSeconds == null ? '—' : formatSeconds(elapsedSeconds)],
            ['Remaining', activeAmbulance ? formatDistance(activeAmbulance.remaining_distance_m) : '—'],
            ['Current road', activeAmbulance?.edge_id || '—'],
            ['Journey status', journeyStatus],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm">
              <p className="text-xs text-slate-500">{label}</p>
              <p className="mt-1 truncate text-sm font-semibold text-slate-900" title={value}>{value}</p>
            </div>
          ))}
        </section>

        <section className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          {!simulation ? (
            <button
              type="button"
              onClick={startSimulation}
              disabled={!plan || simulating || simulationAttempted}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {simulating ? <Activity size={16} className="animate-pulse" /> : <Play size={16} />}
              {simulating ? 'Running paired SUMO experiments…' : simulationAttempted ? 'Re-plan to try again' : 'Start Simulation'}
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (visibleFrameIndex >= frames.length - 1) setFrameIndex(0)
                  setPlaying((current) => !current)
                }}
                disabled={frames.length < 2}
                aria-label={playing ? 'Pause synchronized playback' : 'Resume synchronized playback'}
                className="inline-flex items-center gap-2 rounded-lg bg-cyan-700 px-3 py-2.5 text-sm font-semibold text-white disabled:bg-slate-300"
              >
                {playing ? <Pause size={16} /> : <Play size={16} />}
                {playing ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlaying(false)
                  setFrameIndex(0)
                }}
                disabled={!frames.length}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2.5 text-sm text-slate-700 disabled:opacity-50"
              >
                <RotateCcw size={15} />
                Reset
              </button>
              <label className="ml-1 flex items-center gap-2 text-xs text-slate-600">
                <Clock3 size={15} aria-hidden="true" />
                Playback speed
                <select
                  value={playbackSpeed}
                  onChange={(event) => setPlaybackSpeed(Number(event.target.value))}
                  className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs text-slate-800"
                >
                  <option value={1}>1×</option>
                  <option value={2}>2×</option>
                  <option value={5}>5×</option>
                </select>
              </label>
              <div className="ml-auto flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Choose simulated route">
                <button
                  type="button"
                  aria-pressed={algorithm === 'baseline'}
                  onClick={() => {
                    setPlaying(false)
                    setAlgorithm('baseline')
                  }}
                  className={`rounded-md px-3 py-2 text-xs ${algorithm === 'baseline' ? 'bg-white font-semibold text-cyan-800 shadow-sm' : 'text-slate-600'}`}
                >
                  Conventional A*
                </button>
                <button
                  type="button"
                  aria-pressed={algorithm === 'enhanced'}
                  onClick={() => {
                    setPlaying(false)
                    setAlgorithm('enhanced')
                  }}
                  className={`rounded-md px-3 py-2 text-xs ${algorithm === 'enhanced' ? 'bg-white font-semibold text-cyan-800 shadow-sm' : 'text-slate-600'}`}
                >
                  VQC-enhanced A*
                </button>
              </div>
            </>
          )}
          {simulation && (
            <>
              <button
                type="button"
                aria-pressed={showAlternateRoute}
                onClick={() => setShowAlternateRoute((current) => !current)}
                className="rounded-lg border border-slate-300 px-3 py-2.5 text-xs text-slate-600 hover:border-cyan-600"
              >
                {showAlternateRoute ? 'Hide' : 'Show'} alternate route
              </button>
              <input
                type="range"
                min="0"
                max={Math.max(0, frames.length - 1)}
                value={visibleFrameIndex}
                onChange={(event) => {
                  setPlaying(false)
                  setFrameIndex(Number(event.target.value))
                }}
                aria-label="Shared simulation timestamp"
                className="min-w-32 flex-1 accent-cyan-700"
              />
              <span className="min-w-20 text-right text-xs tabular-nums text-slate-600">
                {activeFrame ? `${activeFrame.time.toFixed(0)} s` : '—'}
              </span>
            </>
          )}
        </section>

        {plan && activeFrame && (
          <p className="text-xs text-slate-500" role="status">
            Both views use session {activeFrame.session_id}, snapshot {activeFrame.sequence + 1}, at SUMO time {activeFrame.time.toFixed(0)} s.
            {' '}The displayed ambulance speed is {activeAmbulance?.speed_kmh == null ? 'not available after arrival' : `${activeAmbulance.speed_kmh.toFixed(1)} km/h`}.
          </p>
        )}

        <SumoSimulationView
          network={network}
          frame={activeFrame}
          projectedRoute={projectedRoute}
          loading={networkLoading}
          error={networkError}
        />

        {plan && (
          <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Journey comparison</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {plan.traffic} seeded demand · seed {plan.seed} · same snapped endpoints, dispatch time and ambulance configuration.
                </p>
              </div>
              {simulation && (
                <span className={`rounded-full px-3 py-1 text-xs font-medium ${activeAmbulance?.arrived ? 'bg-emerald-50 text-emerald-800' : playbackOutcome === 'Journey incomplete' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-700'}`}>
                  {playbackOutcome}
                </span>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                ['Conventional A* travel time', formatSeconds(baselineRun?.travel_time_s)],
                ['VQC-enhanced travel time', formatSeconds(enhancedRun?.travel_time_s)],
                ['Conventional distance', formatDistance(baselineRun?.actual_distance_m)],
                ['VQC-enhanced distance', formatDistance(enhancedRun?.actual_distance_m)],
                ['Time saved', formatSeconds(comparison?.time_saved_s)],
                ['Improvement', comparison?.improvement_percent == null ? '—' : `${comparison.improvement_percent.toFixed(2)}%`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-500">{label}</p>
                  <p className="mt-1 text-base font-semibold text-slate-900">{value}</p>
                </div>
              ))}
            </div>
            {simulation && comparison?.improvement_percent != null && (
              <p className="text-xs text-slate-600">
                Measured VQC-enhanced improvement: {comparison.improvement_percent.toFixed(2)}%.
                {' '}Negative results are retained and shown without adjustment.
              </p>
            )}
            <details className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
              <summary className="cursor-pointer font-medium text-slate-800">Technical details and limitations</summary>
              <div className="mt-3 space-y-2 leading-5">
                <p>{plan.traffic_note}</p>
                <p>{plan.model_limitation}</p>
                <p>
                  Origin selected at {plan.source.selected.latitude.toFixed(6)}, {plan.source.selected.longitude.toFixed(6)};
                  {' '}snapped to {plan.source.snapped.edge_id} lane {plan.source.snapped.lane_id} at {plan.source.snapped.position_m} m.
                  {' '}Destination snapped to {plan.destination.snapped.edge_id} lane {plan.destination.snapped.lane_id} at {plan.destination.snapped.position_m} m.
                </p>
                <p>
                  Planned edge count: conventional {plan.baseline.edge_ids.length}, enhanced {plan.enhanced.edge_ids.length}.
                  {' '}Exact SUMO route verified: {activeRun ? (activeRun.route_verified ? 'yes' : 'no') : 'after simulation starts'}.
                  {' '}The route plan expires after {plan.expires_in_s} seconds if unused.
                </p>
                <p>
                  VQC scored {plan.prediction_summary.vqc_scored_edges.toLocaleString()} occupied edges;
                  {' '}{plan.prediction_summary.empty_edges.toLocaleString()} roads had no vehicles observed and use free-flow costs.
                </p>
                {simulation && (
                  <p>
                    Same initial SUMO traffic state: {simulation.same_initial_traffic_state ? 'verified' : 'not verified'}.
                    {' '}Traffic state fingerprint: {simulation.initial_state_fingerprint}.
                  </p>
                )}
                <p>SUMO output is recorded TraCI playback. Playback speed changes display pacing, not the physical vehicle speed.</p>
              </div>
            </details>
          </section>
        )}

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-[11px] text-slate-500">
          <span>Exploratory simulation only. Never use as real emergency navigation.</span>
          <span>Map tiles and geocoding © OpenStreetMap contributors</span>
        </footer>
      </main>
    </div>
  )
}

export default CityNavigation
