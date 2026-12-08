import { Activity, Ambulance, Atom, CircleAlert, Route, Waypoints } from 'lucide-react'

const stages = [
  { icon: Activity, title: 'Traffic generation', text: 'SUMO simulates seeded flows over alternative road corridors.' },
  { icon: Waypoints, title: 'Feature extraction', text: 'TraCI measurements provide density, average speed, queue, and occupancy per road.' },
  { icon: Atom, title: 'VQC classification', text: 'A PennyLane variational circuit predicts low, medium, or high congestion.' },
  { icon: Route, title: 'Route selection', text: 'A* compares free-flow edge weights with weights adjusted by predicted classes.' },
  { icon: Ambulance, title: 'Evaluation', text: 'Independent seeded SUMO runs measure completion and actual ambulance travel.' },
]

function About() {
  return (
    <div className="space-y-8">
      <header className="border-b border-slate-800 pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-cyan-300">Project context</p>
        <h1 className="mt-2 text-3xl font-semibold text-white">About &amp; methodology</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          A research prototype for evaluating whether predicted road congestion can improve emergency route selection in a simulated network.
        </p>
      </header>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-white">Problem statement</h2>
          <p className="mt-3 text-sm leading-6 text-slate-400">
            Static routing often assigns costs from free-flow distance and speed. These costs do not reflect current traffic conditions, which may delay emergency vehicles. This project tests a simulation-based approach that uses measured traffic features to inform road costs.
          </p>
        </article>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-white">Project objectives</h2>
          <ul className="mt-3 list-inside list-disc space-y-2 text-sm leading-6 text-slate-400">
            <li>Train and evaluate a VQC congestion classifier using generated traffic data.</li>
            <li>Compare conventional A* and prediction-informed A* route choices.</li>
            <li>Measure outcomes using seeded SUMO ambulance simulations.</li>
            <li>Retain incomplete runs and unfavorable as well as favorable results.</li>
          </ul>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-white">System architecture</h2>
        <p className="mt-2 text-sm text-slate-500">The backend coordinates the research workflow; the frontend displays saved and live API results.</p>
        <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {stages.map(({ icon: Icon, title, text }, index) => (
            <article key={title} className="relative rounded-xl border border-slate-800 bg-slate-950/70 p-4">
              <span className="text-xs font-semibold text-cyan-300">STEP 0{index + 1}</span>
              <Icon size={20} className="mt-3 text-cyan-300" aria-hidden="true" />
              <h3 className="mt-3 text-sm font-semibold text-white">{title}</h3>
              <p className="mt-2 text-xs leading-5 text-slate-500">{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-white">Routing and experimental comparison</h2>
          <div className="mt-4 space-y-4 text-sm leading-6 text-slate-400">
            <p><span className="font-medium text-slate-200">Conventional A*:</span> edge weight uses the free-flow travel estimate, road length divided by speed limit.</p>
            <p><span className="font-medium text-slate-200">VQC-enhanced A*:</span> applies the existing congestion penalty to each free-flow edge estimate based on the VQC-predicted class.</p>
            <p className="rounded-lg border border-slate-800 bg-slate-950 p-3 font-mono text-xs text-cyan-100">
              w(e) = (road length ÷ speed limit) × penalty(predicted congestion)
            </p>
            <p>Each selected route is then simulated independently under the same scenario, random seed, and requested departure time. The estimated route weight is not presented as measured ambulance travel time.</p>
          </div>
        </article>
        <article className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
          <h2 className="text-lg font-semibold text-white">Technology</h2>
          <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
            {['React + Vite', 'Tailwind CSS', 'FastAPI', 'NetworkX A*', 'Eclipse SUMO', 'TraCI / sumolib', 'PennyLane', 'PyTorch'].map((name) => (
              <span key={name} className="rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-slate-300">{name}</span>
            ))}
          </div>
          <div className="mt-5 flex items-start gap-3 rounded-xl border border-amber-900/60 bg-amber-950/20 p-4">
            <CircleAlert className="mt-0.5 shrink-0 text-amber-300" size={17} aria-hidden="true" />
            <div className="text-xs leading-5 text-amber-100">
              <p className="font-semibold">Limitations</p>
              <p className="mt-1">This is a small demonstration network and a simulator-based study. Prediction quality is limited by the generated training data and model metrics. Results do not establish real-world safety, generalization, or quantum advantage.</p>
            </div>
          </div>
        </article>
      </section>

      <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-white">Methodology safeguards</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Predictions drive routing', 'Only measured traffic features are inputs to VQC route selection.'],
            ['Future labels evaluate only', 'Future congestion labels are for prediction evaluation, not route costs.'],
            ['Matched route trials', 'Both route simulations receive matching demand scenario, seed, and departure request.'],
            ['Incomplete trials retained', 'A route that does not arrive has no invented travel-time value.'],
          ].map(([title, detail]) => (
            <div key={title} className="rounded-xl border border-slate-800 bg-slate-950/60 p-4">
              <h3 className="text-sm font-medium text-slate-200">{title}</h3>
              <p className="mt-2 text-xs leading-5 text-slate-500">{detail}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

export default About
