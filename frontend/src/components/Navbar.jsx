import { useState } from 'react'
import { Ambulance, Menu, X } from 'lucide-react'
import { NavLink } from 'react-router-dom'

const links = [
  { to: '/', label: 'Overview', end: true },
  { to: '/simulation', label: 'Simulation' },
  { to: '/results', label: 'Research results' },
  { to: '/model', label: 'Quantum model' },
  { to: '/about', label: 'Methodology' },
]

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false)

  const linkClass = ({ isActive }) =>
    `rounded-lg px-3 py-2 text-sm transition-colors ${
      isActive
        ? 'bg-cyan-400/10 font-medium text-cyan-300'
        : 'text-slate-400 hover:bg-slate-800 hover:text-white'
    }`

  return (
    <header className="sticky top-0 z-20 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
      <div className="mx-auto flex max-w-screen-2xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <NavLink to="/" className="flex min-w-0 items-center gap-3" onClick={() => setMenuOpen(false)}>
          <span className="rounded-xl bg-cyan-400/10 p-2 text-cyan-300">
            <Ambulance size={25} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold tracking-wide text-white sm:text-base">
              Smart Emergency Corridor
            </span>
            <span className="hidden text-xs text-slate-500 sm:block">
              Traffic intelligence &amp; route evaluation
            </span>
          </span>
        </NavLink>

        <button
          type="button"
          className="rounded-lg border border-slate-700 p-2 text-slate-300 md:hidden"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <nav
          aria-label="Main navigation"
          className={`${menuOpen ? 'absolute left-0 right-0 top-full flex border-b border-slate-800 bg-slate-950 p-3' : 'hidden'} flex-col gap-1 md:static md:flex md:flex-row md:border-0 md:bg-transparent md:p-0`}
        >
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.end}
              className={linkClass}
              onClick={() => setMenuOpen(false)}
            >
              {link.label}
            </NavLink>
          ))}
        </nav>
      </div>
    </header>
  )
}

export default Navbar
