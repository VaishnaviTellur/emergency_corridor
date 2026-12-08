const scenarios = ['low', 'medium', 'high', 'mixed', 'upper_busy', 'lower_busy']

function TrafficControls({ scenario, setScenario, seed, setSeed, departureTime, setDepartureTime, running, onRun, onReset }) {
  return (
    <form
      className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/70 p-5 md:grid-cols-2 xl:grid-cols-[1.4fr_1fr_1fr_auto_auto] xl:items-end"
      onSubmit={(event) => {
        event.preventDefault()
        onRun()
      }}
    >
      <label className="block text-sm text-slate-300">
        Traffic scenario
        <select
          value={scenario}
          onChange={(event) => setScenario(event.target.value)}
          className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
        >
          {scenarios.map((value) => <option key={value} value={value}>{value.replace('_', ' ')}</option>)}
        </select>
      </label>
      <label className="block text-sm text-slate-300">
        Random seed
        <input
          type="number"
          min="0"
          max="2147483647"
          step="1"
          value={seed}
          onChange={(event) => setSeed(event.target.value)}
          required
          className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
        />
      </label>
      <label className="block text-sm text-slate-300">
        Departure request (seconds)
        <input
          type="number"
          min="120"
          max="585"
          step="1"
          value={departureTime}
          onChange={(event) => setDepartureTime(event.target.value)}
          required
          className="mt-2 block w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
        />
      </label>
      <button
        type="submit"
        disabled={running}
        className="rounded-lg bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-cyan-300 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {running ? 'Simulation running…' : 'Run simulation'}
      </button>
      <button
        type="button"
        disabled={running}
        onClick={onReset}
        className="rounded-lg border border-slate-700 px-4 py-2.5 text-sm text-slate-300 transition hover:border-slate-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
      >
        Reset visualization
      </button>
    </form>
  )
}

export default TrafficControls
