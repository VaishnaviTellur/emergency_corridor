import { memo, useMemo } from 'react'

const RoadLayer = memo(function RoadLayer({ lanes, junctions }) {
  return (
    <>
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        {lanes.map((lane) => (
          <polyline
            key={lane.id}
            points={lane.shape.map(([x, y]) => `${x},${-y}`).join(' ')}
            stroke={lane.allows_emergency ? '#64748b' : '#475569'}
            strokeWidth={Math.max(lane.width, 2)}
            markerEnd="url(#lane-direction)"
          />
        ))}
      </g>
      <g>
        {junctions.map((junction) => (
          <polygon
            key={junction.id}
            points={junction.shape.map(([x, y]) => `${x},${-y}`).join(' ')}
            fill="#334155"
            stroke="#94a3b8"
            strokeWidth="1.5"
          />
        ))}
      </g>
    </>
  )
})

function AmbulanceSprite({ x, y, heading }) {
  return (
    <g
      transform={`translate(${x} ${-y}) rotate(${heading - 90})`}
      aria-label="SUMO ambulance"
    >
      <rect x="-7" y="-3.2" width="14" height="6.4" rx="1.4" fill="#f8fafc" stroke="#dc2626" strokeWidth="1.2" />
      <rect x="-2.5" y="-2.5" width="3.2" height="5" rx="0.5" fill="#38bdf8" />
      <path d="M3 -1.5h2.5v3H3z" fill="#fecaca" />
      <path d="M4.25 -1v2M3.25 0h2" stroke="#dc2626" strokeWidth="0.7" />
      <circle cx="-4.2" cy="-3.5" r="0.8" fill="#ef4444" />
    </g>
  )
}

function BackgroundVehicle({ vehicle }) {
  return (
    <g
      transform={`translate(${vehicle.x} ${-vehicle.y}) rotate(${vehicle.heading_deg - 90})`}
      aria-label={`Traffic vehicle on ${vehicle.edge_id}`}
    >
      <rect x="-4" y="-1.8" width="8" height="3.6" rx="1" fill="#fbbf24" stroke="#78350f" strokeWidth="0.7" />
    </g>
  )
}

function SumoSimulationView({
  network,
  frame,
  projectedRoute,
  loading,
  error,
}) {
  const junctionsById = useMemo(
    () => new Map((network?.junctions || []).map((junction) => [junction.id, junction])),
    [network],
  )

  const viewBox = useMemo(() => {
    if (!network?.bounds) return '0 0 1000 600'
    const points = projectedRoute?.length
      ? projectedRoute
      : [
          [network.bounds.min_x, network.bounds.min_y],
          [network.bounds.max_x, network.bounds.max_y],
        ]
    const xs = points.map(([x]) => x)
    const ys = points.map(([, y]) => y)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)
    const spanX = Math.max(maxX - minX, 200)
    const spanY = Math.max(maxY - minY, 200)
    const padding = Math.max(Math.min(spanX, spanY) * 0.18, 60)
    return `${minX - padding} ${-maxY - padding} ${spanX + padding * 2} ${spanY + padding * 2}`
  }, [network, projectedRoute])

  const trafficLights = frame?.traffic_lights || {}
  const vehicles = frame?.background_vehicles || []
  const ambulance = frame?.ambulance

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-950 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
        <div>
          <h2 className="text-sm font-semibold text-white">SUMO Traffic Simulation — TraCI Visualization</h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Browser-rendered SUMO network · actual TraCI snapshots
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-300">
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-blue-400" />Selected route</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-amber-400" />Traffic</span>
          <span className="flex items-center gap-1.5"><i className="h-2 w-2 rounded-full bg-red-500" />Ambulance</span>
        </div>
      </div>

      {loading ? (
        <div className="grid h-[420px] place-items-center text-sm text-slate-400" role="status">
          Loading SUMO road and lane geometry…
        </div>
      ) : error ? (
        <div className="grid h-[420px] place-items-center px-6 text-center text-sm text-rose-300" role="alert">
          {error}
        </div>
      ) : network ? (
        <svg
          className="block h-[420px] w-full sm:h-[500px]"
          viewBox={viewBox}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="SUMO lane network with synchronized traffic and ambulance positions"
        >
          <defs>
            <marker
              id="lane-direction"
              markerWidth="5"
              markerHeight="5"
              refX="4"
              refY="2.5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M0 0L5 2.5L0 5Z" fill="#cbd5e1" />
            </marker>
          </defs>
          <rect x="-100000" y="-100000" width="200000" height="200000" fill="#0f172a" />
          <RoadLayer lanes={network.lanes} junctions={network.junctions} />

          {projectedRoute?.length > 1 && (
            <polyline
              points={projectedRoute.map(([x, y]) => `${x},${-y}`).join(' ')}
              fill="none"
              stroke="#3b82f6"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.9"
            />
          )}

          {Object.entries(trafficLights).map(([junctionId, state]) => {
            const junction = junctionsById.get(junctionId)
            if (!junction?.shape?.length) return null
            const x = junction.shape.reduce((total, point) => total + point[0], 0) / junction.shape.length
            const y = junction.shape.reduce((total, point) => total + point[1], 0) / junction.shape.length
            const signalColor = /G/.test(state)
              ? '#22c55e'
              : /y/i.test(state)
                ? '#facc15'
                : '#ef4444'
            return (
              <circle
                key={junctionId}
                cx={x}
                cy={-y}
                r="3.5"
                fill={signalColor}
                stroke="#f8fafc"
                strokeWidth="1"
              />
            )
          })}

          <g>
            {vehicles.map((vehicle) => (
              <BackgroundVehicle key={vehicle.vehicle_id} vehicle={vehicle} />
            ))}
          </g>
          {ambulance && (
            <AmbulanceSprite
              x={ambulance.x}
              y={ambulance.y}
              heading={ambulance.heading_deg || 0}
            />
          )}
        </svg>
      ) : (
        <div className="grid h-[420px] place-items-center text-sm text-slate-400">
          SUMO network geometry is unavailable.
        </div>
      )}
      <div className="flex flex-wrap justify-between gap-2 border-t border-slate-800 px-4 py-2 text-[11px] text-slate-400">
        <span>{frame ? `Simulation time ${frame.time.toFixed(0)} s · snapshot ${frame.sequence + 1}` : 'Waiting for simulation snapshots'}</span>
        <span>{vehicles.length} background vehicles · SUMO time is shared with the map</span>
      </div>
    </section>
  )
}

export default SumoSimulationView
