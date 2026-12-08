# Smart Emergency Corridor

Research prototype for exploring ambulance routing on an OpenStreetMap-derived Tumakuru SUMO network. The single-page React application provides place search, map selection, GPS source selection, simulated traffic scenarios, congestion-aware A* routing, and playback of ambulance positions recorded directly from TraCI. The original synthetic-network experiments and saved research results remain available in the backend and are not overwritten by city navigation.

## Problem and objectives

Static routes are commonly selected from free-flow distance and speed estimates, which do not reflect current traffic. This project explores whether congestion classes predicted by a Variational Quantum Classifier (VQC) can change A* route selection in a SUMO simulation of mapped Tumakuru roads.

The implementation aims to:

- Generate repeatable seeded traffic demand on the imported OSM network.
- Extract density, average speed, queue length, and occupancy from TraCI.
- Use the trained VQC to classify road congestion as Low, Medium, or High.
- Compare free-flow A* weights with congestion-adjusted A* weights across directed SUMO connections.
- Record the dispatched ambulance's actual SUMO positions, speeds, headings, and road IDs for playback.
- Preserve the existing synthetic network, model artifacts, and saved experiment results.

## Architecture

```text
OpenStreetMap roads → separate Tumakuru SUMO network
  → seeded SUMO demand
  → TraCI traffic features
  → trained PennyLane/PyTorch VQC
  → predicted congestion classes → directed A* routes
  → TraCI-recorded ambulance trajectory
  → FastAPI → Leaflet navigation page
```

Conventional A* uses `road length / speed limit` as its free-flow edge cost. Enhanced A* applies the existing congestion penalty associated with the VQC-predicted class. Empty roads use a free-flow cost and are identified as having no vehicles observed; they are not presented as VQC predictions. Route costs are estimates, not measured travel times. The recorded playback contains only TraCI observations and is not interpolated.

## Technology

- **Frontend:** React, Vite, Tailwind CSS, Axios, Leaflet, React Leaflet, Lucide React
- **Backend:** Python, FastAPI, Uvicorn, NetworkX
- **Simulation:** Eclipse SUMO, TraCI, sumolib
- **Model:** PennyLane `default.qubit` simulator and PyTorch
- **Data:** NumPy, Pandas, scikit-learn, joblib, pyproj

## Repository layout

```text
backend/
  api/                 FastAPI endpoints
  datasets/            Existing traffic, prediction, route, and research results
  evaluation/          Paired ambulance evaluation pipeline
  models/              Existing VQC model, scaler, and evaluation artifacts
  quantum/             VQC definition, preprocessing, training, inference
  routing/             SUMO graph, edge weights, and A* search
  simulation/          SUMO traffic generation and feature extraction
  sumo/                Existing synthetic network and separate Tumakuru OSM/SUMO files
frontend/
  src/
    components/        Map navigation controls and legacy research components
    pages/             City navigation and retained research pages
    services/          Centralized backend API client
```

Existing model weights and generated data are consumed as-is. The dashboard and API do not retrain the model or regenerate saved datasets unless a new comparison is explicitly requested.

## Installation

### Prerequisites

1. Install Eclipse SUMO for Windows and make `sumo`, `netconvert`, and `duarouter` available on `PATH`.
2. Use Python with the project backend dependencies and Node.js/npm.
3. Keep the existing files under `backend/models/`, `backend/datasets/`, and `backend/sumo/`.

To create a fresh virtual environment from the repository root in PowerShell:

```powershell
py -m venv backend\venv
.\backend\venv\Scripts\python.exe -m pip install -r backend\requirements.txt
```

The requirements include `rtree`, used by SUMO's nearest-edge spatial query, and `pyproj`, required for OSM/SUMO coordinate conversion. SUMO's executables (`sumo` and `netconvert`) and `randomTrips.py` must also be available on the machine. Do not retrain the existing model as part of setup.

Install the frontend dependencies:

```powershell
Set-Location .\frontend
npm ci
```

## Run the project

Start the backend in a PowerShell terminal:

```powershell
Set-Location .\backend
.\venv\Scripts\Activate.ps1
python -m uvicorn main:app --port 8000
```

Start the frontend from the repository root in a second terminal:

```powershell
Set-Location .\frontend
npm run dev
```

Open the Vite URL (normally `http://localhost:5173`). The frontend API base defaults to `http://localhost:8000`; override it in PowerShell before starting Vite if needed:

```powershell
$env:VITE_API_BASE_URL = "http://localhost:8000"
npm run dev
```

If port 8000 is already in use, inspect its owner instead of terminating it:

```powershell
Get-NetTCPConnection -LocalPort 8000 -State Listen
Get-Process -Id <OwningProcess>
```

To use another backend port, start Uvicorn with that port and set `VITE_API_BASE_URL` to the matching origin.

## API

Interactive API documentation is available at `http://localhost:8000/docs`.

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/status` | SUMO, model-file, model-inference, and route-graph readiness |
| `GET` | `/api/network` | SUMO junctions, road edges, coordinates, geometry, and free-flow costs |
| `GET` | `/api/model/metrics` | Saved VQC metrics, architecture configuration, and training history |
| `GET` | `/api/predictions/latest` | Last saved road-level congestion predictions |
| `GET` | `/api/results/latest` | Last saved ambulance route comparison |
| `GET` | `/api/research/results` | Structured records from `research_results.csv` |
| `POST` | `/api/compare` | Run the legacy synthetic-network comparison |
| `GET` | `/api/navigation/status` | Check the imported Tumakuru network and projection |
| `GET` | `/api/navigation/network` | Return cached SUMO lane and junction geometry for the browser renderer |
| `GET` | `/api/navigation/search?query=...` | Search Tumakuru places with OpenStreetMap Nominatim |
| `POST` | `/api/navigation/route` | Plan routes from one simulated traffic observation; returns a temporary plan ID |
| `POST` | `/api/navigation/simulation` | Run fair baseline/enhanced SUMO journeys for an existing plan and return recorded snapshots |
| `DELETE` | `/api/navigation/plan/{plan_id}` | Cancel an unused route plan and release its SUMO session |

Example request:

```json
{
  "scenario": "mixed",
  "seed": 42,
  "departure_time": 240
}
```

The legacy synthetic comparison supports `low`, `medium`, `high`, `mixed`, `upper_busy`, and `lower_busy`. City navigation supports `light`, `typical`, and `busy` seeded SUMO demand. Concurrent SUMO API simulations are rejected. Normal API requests do not launch the SUMO GUI.

## Tumakuru OSM network and navigation

The separate city files are [backend/sumo/tumakuru-city.osm.xml](./backend/sumo/tumakuru-city.osm.xml) and [backend/sumo/tumakuru-city.net.xml](./backend/sumo/tumakuru-city.net.xml). The OSM extract is centered on Siddaganga Institute of Technology (13.3285139, 77.1265622), bounded by longitude 77.1145622–77.1385622 and latitude 13.3165139–13.3405139. The OSM API rejected a larger extract because it exceeded its 50,000-node limit. SUMO's OSM importer includes the full ways intersecting this extract, so the resulting road network extends beyond those bounds.

To refresh or recreate the city network:

1. Download an OSM XML road extract for the desired Tumakuru area from [OpenStreetMap](https://www.openstreetmap.org/export) or [Overpass Turbo](https://overpass-turbo.eu/). Keep the extract small enough for the selected provider and save it as `backend\sumo\tumakuru-city.osm.xml`.
2. From the repository root, run:

   ```powershell
   netconvert --osm-files backend\sumo\tumakuru-city.osm.xml --output-file backend\sumo\tumakuru-city.net.xml --proj.utm
   ```

3. Install `pyproj` in the same Python environment that runs FastAPI:

   ```powershell
   .\backend\venv\Scripts\python.exe -m pip install pyproj
   ```

4. Restart the backend and check `GET /api/navigation/status`. Routing remains disabled if SUMO, the OSM source file, the projected network, or `pyproj` is missing.

The map uses OpenStreetMap tiles and attribution. Place search is submitted explicitly to Nominatim, is limited to Tumakuru-area results, and is rate-limited/cached by the backend. Traffic is seeded SUMO random-trip demand, not live traffic or measured city traffic. The VQC and scaler were trained on the project's synthetic network, so city predictions are exploratory and not validated against real Tumakuru traffic. The application is a research demonstration, not an emergency dispatch system.

City navigation never writes `live_predictions.json`, `comparison_results.json`, or `routing_results.json`. SUMO receives the exact ordered edge list from the selected route plan, with the snapped source lane/position and destination arrival lane/position. The backend verifies `traci.vehicle.getRoute()` before reporting a run and uses SUMO's arrival event and trip information for completion, travel time, and distance. It records actual ambulance, background traffic, and signal states; an incomplete run remains incomplete, with no fabricated arrival.

Example city navigation request:

```json
{
  "source_latitude": 13.3285,
  "source_longitude": 77.1265,
  "destination_latitude": 13.332,
  "destination_longitude": 77.13,
  "source_label": "Selected origin",
  "destination_label": "Selected destination",
  "traffic": "typical",
  "seed": 42,
  "departure_time": 180
}
```

Route planning and simulation are separate requests. The planning response contains both directed routes, clipped geographic/projected geometry, selected and snapped locations, and a short-lived `plan_id`. The browser does not calculate another route. `POST /api/navigation/simulation` accepts `{"plan_id":"<id>"}` only after the user starts the journey. An unused plan expires after 10 minutes and holds the shared SUMO lock until it is started, cancelled, or expires.

The paired journeys use the same seeded demand and dispatch snapshot. The first uses the SUMO session retained for planning; the second starts a fresh SUMO session and verifies a fingerprint containing vehicle routes/positions/speeds and traffic-light phases before comparison. SUMO save/load-state was not used because it did not reproduce all vehicle positions reliably. Each journey's actual TraCI snapshots are recorded and the browser uses one shared playback index for both the Leaflet map and the SVG-based SUMO network view. Playback speed changes display pacing only; it does not change SUMO vehicle physics.

## Model and saved experimental results

The VQC consumes four features: density, average speed, queue length, and occupancy. The implemented model uses four qubits, two variational layers, angle embedding, strongly entangling layers, and a learned linear output layer. The circuit runs on PennyLane’s `default.qubit` simulator.

Saved evaluation metrics in `backend/models/metrics.json`:

- Accuracy: **78.56%**
- Precision: **78.65%**
- Recall: **81.02%**
- F1-score: **78.11%**
- Test samples: **2,304**

At the time this documentation was updated, `research_results.csv` contained 30 experiments. Five had both ambulance routes complete; their mean baseline travel time was **113.40 s**, mean enhanced travel time was **122.00 s**, and mean paired improvement was **−7.69%**. The baseline completion rate was 16.67% and enhanced completion rate was 100% in those saved records. These are descriptive values from the current file, not guarantees about new runs; negative and incomplete outcomes are deliberately retained.

## Experimental evaluation notes

- Conventional and enhanced routes use the same predicted snapshot for route-cost comparison.
- Each ambulance route is simulated independently with the same scenario, seed, and requested departure time.
- Reported measured travel time is populated only when the ambulance arrives; incomplete routes remain `null`.
- Paired statistics include only experiments where both routes completed.
- Model accuracy comes from the saved evaluation artifact, not a hardcoded dashboard constant.
- No quantum advantage or real-world performance claim is made.

## Known limitations

- The SUMO topology is a small demonstration network, not a live road map.
- The VQC and traffic data are research artifacts from the existing project; outcomes depend on their training and simulation distributions.
- The dashboard presents static prediction and experiment snapshots unless a new run is requested.
- SUMO and its network setup must be available locally; simulation requests can take longer than ordinary API calls.
- The system has not been validated for real emergency dispatch or real-world safety use.

## Troubleshooting

- **Backend reports SUMO unavailable:** verify SUMO installation and `Get-Command sumo`; reopen the terminal after changing `PATH`.
- **Model inference unavailable:** check that both `backend\models\vqc_model.pt` and `backend\models\scaler.joblib` exist and are compatible. Do not retrain without approval.
- **City navigation is unavailable:** check `GET /api/navigation/status`, install `pyproj`, keep the OSM source extract and city `.net.xml` beside the existing synthetic network, and rebuild with `netconvert --proj.utm` if needed.
- **Legacy network endpoint fails:** verify `backend\sumo\network.net.xml` and that the configured routing edges exist in the synthetic network.
- **Research page returns no data:** ensure `backend\datasets\research_results.csv` exists and is readable.
- **Frontend cannot connect:** confirm Uvicorn is running, the Vite origin is allowed by backend CORS, and `VITE_API_BASE_URL` points to the backend.
- **A comparison is rejected:** another simulation may be active, or the request may violate scenario, seed, or departure-time validation.
- **SUMO connection problems:** inspect the backend console for the simulation error; TraCI sessions are closed by the session context manager.

## Demonstration

1. Start the backend and frontend.
2. Select an origin by searching, clicking the map, or using GPS; select a destination by searching or clicking.
3. Choose a seeded simulated traffic level and select **Find Optimal Route**.
4. Review the clipped conventional and VQC-enhanced route choices, then select **Start Simulation**.
5. Use the shared play, pause, reset, speed, and algorithm controls to review the same recorded SUMO snapshots in both visualizations.
6. Review the technical details and model/data limitations shown in the page.
