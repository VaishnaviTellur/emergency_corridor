# Emergency Corridor navigation UI

The React/Vite single-page map interface for the Smart Emergency Corridor research project. It uses Leaflet/OpenStreetMap for the geographical view and a browser-rendered SUMO network for the synchronized TraCI view. Route planning and paired SUMO simulations are separate actions; both views read the same recorded snapshot index.

From this directory, install the locked dependencies and start the development server:

```powershell
npm ci
npm run dev
```

The backend defaults to `http://localhost:8000`. Set `VITE_API_BASE_URL` before starting Vite to use a different backend origin:

```powershell
$env:VITE_API_BASE_URL = "http://localhost:8000"
npm run dev
```

Run the production build with `npm run build`. See the repository-root `README.md` for SUMO/OSM setup, API endpoints, data provenance, and research limitations.
