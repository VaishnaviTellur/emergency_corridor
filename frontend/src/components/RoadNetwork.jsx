import { useMemo } from 'react'

const congestionColors = {
  Low: '#34d399',
  Medium: '#fbbf24',
  High: '#f87171',
  Unknown: '#64748b',
}

function RoadNetwork({ network, predictions, comparison, selectedRoad, setSelectedRoad, showBaseline, showEnhanced }) {
  const layout = useMemo(() => {
    if (!network?.nodes?.length) return null
    const nodeById = Object.fromEntries(network.nodes.map((node) => [node.id, node]))
    const paths = network.edges.map((edge) => {
      const points = edge.geometry?.length > 1
        ? edge.geometry
        : [nodeById[edge.source], nodeById[edge.target]]
      return { ...edge, points: points.filter(Boolean) }
    })
    const allPoints = paths.flatMap((edge) => edge.points)
    if (!allPoints.length) return null
    const minX = Math.min(...allPoints.map((point) => point[0] ?? point.x))
    const maxX = Math.max(...allPoints.map((point) => point[0] ?? point.x))
    const minY = Math.min(...allPoints.map((point) => point[1] ?? point.y))
    const maxY = Math.max(...allPoints.map((point) => point[1] ?? point.y))
    const width = 720
    const height = 370
    const padding = 44
    const xSpan = maxX - minX || 1
    const ySpan = maxY - minY || 1
    const scale = Math.min((width - padding * 2) / xSpan, (height - padding * 2) / ySpan)
    const xOffset = (width - xSpan * scale) / 2
    const yOffset = (height - ySpan * scale) / 2
    const point = (raw) => {
      const x = raw[0] ?? raw.x
      const y = raw[1] ?? raw.y
      return [xOffset + (x - minX) * scale, height - yOffset - (y - minY) * scale]
    }
    return {
      width,
      height,
      paths: paths.map((edge) => ({ ...edge, screenPoints: edge.points.map(point) })),
      nodes: network.nodes.map((node) => ({ ...node, screenPoint: point(node) })),
    }
  }, [network])

  const predictionByEdge = Object.fromEntries((predictions || []).map((item) => [item.edge_id, item]))
  const edgeById = Object.fromEntries((layout?.paths || []).map((edge) => [edge.edge_id, edge]))
  const routeEdges = {
    baseline: comparison?.baseline?.edges || [],
    enhanced: comparison?.enhanced?.edges || [],
  }
  const routePath = (edgeIds) => edgeIds.map((id) => {
    const edge = edgeById[id]
    if (!edge?.screenPoints.length) return ''
    return edge.screenPoints
      .map(([x, y], index) => `${index ? 'L' : 'M'} ${x} ${y}`)
      .join(' ')
  }).filter(Boolean)

  if (!layout) {
    return <p className="rounded-xl border border-slate-800 p-5 text-sm text-slate-500">The backend has not returned a road network.</p>
  }

  return (
    <div className="space-y-4">
      <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
        <svg
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          className="h-auto min-h-64 w-full"
          role="img"
          aria-label="SUMO road network with predicted congestion and selected routes"
        >
          <defs>
            <marker id="road-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L0,6 L7,3 z" fill="#94a3b8" />
            </marker>
            <marker id="baseline-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L0,6 L7,3 z" fill="#38bdf8" />
            </marker>
            <marker id="enhanced-arrow" markerWidth="8" markerHeight="8" refX="6" refY="3" orient="auto">
              <path d="M0,0 L0,6 L7,3 z" fill="#c084fc" />
            </marker>
          </defs>
          {layout.paths.map((edge) => {
            const prediction = predictionByEdge[edge.edge_id]
            const color = congestionColors[prediction?.congestion || edge.congestion] || congestionColors.Unknown
            const [labelX, labelY] = edge.screenPoints[Math.floor(edge.screenPoints.length / 2)] || [0, 0]
            const points = edge.screenPoints.map(([x, y]) => `${x},${y}`).join(' ')
            return (
              <g key={edge.edge_id}>
                <polyline
                  points={points}
                  fill="none"
                  stroke={color}
                  strokeWidth={selectedRoad === edge.edge_id ? 9 : 6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  markerEnd="url(#road-arrow)"
                  className="cursor-pointer"
                  role="button"
                  tabIndex={0}
                  aria-label={`Select road ${edge.edge_id}`}
                  onClick={() => setSelectedRoad(edge.edge_id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') setSelectedRoad(edge.edge_id)
                  }}
                >
                  <title>{`${edge.edge_id}: ${prediction?.congestion || 'No prediction'}`}</title>
                </polyline>
                <text x={labelX} y={labelY - 9} textAnchor="middle" className="fill-slate-200 text-[10px] font-semibold">
                  {edge.edge_id}
                </text>
              </g>
            )
          })}
          {showBaseline && routePath(routeEdges.baseline).map((path, index) => (
            <path key={`baseline-${index}`} d={path} fill="none" stroke="#38bdf8" strokeWidth="4" strokeDasharray="9 6" strokeLinecap="round" markerEnd="url(#baseline-arrow)" pointerEvents="none" />
          ))}
          {showEnhanced && routePath(routeEdges.enhanced).map((path, index) => (
            <path key={`enhanced-${index}`} d={path} fill="none" stroke="#c084fc" strokeWidth="3" strokeDasharray="3 5" strokeLinecap="round" markerEnd="url(#enhanced-arrow)" pointerEvents="none" />
          ))}
          {layout.nodes.map((node) => (
            <g key={node.id}>
              <circle cx={node.screenPoint[0]} cy={node.screenPoint[1]} r={node.id === 'S' || node.id === 'H' ? 8 : 5} fill={node.id === 'S' ? '#22d3ee' : node.id === 'H' ? '#f472b6' : '#cbd5e1'} stroke="#020617" strokeWidth="3">
                <title>{node.id === 'S' ? 'Ambulance start' : node.id === 'H' ? 'Hospital destination' : `Junction ${node.id}`}</title>
              </circle>
              <text x={node.screenPoint[0]} y={node.screenPoint[1] - 13} textAnchor="middle" className="fill-white text-xs font-bold">{node.id}</text>
            </g>
          ))}
        </svg>
      </div>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-400" aria-label="Map legend">
        {Object.entries(congestionColors).filter(([name]) => name !== 'Unknown').map(([name, color]) => (
          <span key={name} className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />{name} congestion</span>
        ))}
        <span className="inline-flex items-center gap-2"><i className="h-0.5 w-5 bg-sky-400" />Conventional A*</span>
        <span className="inline-flex items-center gap-2"><i className="h-0.5 w-5 bg-purple-400" />VQC-enhanced A*</span>
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-cyan-400" />Start</span>
        <span className="inline-flex items-center gap-2"><i className="h-2.5 w-2.5 rounded-full bg-pink-400" />Hospital</span>
      </div>
    </div>
  )
}

export default RoadNetwork
