import { useStore } from '../store'
import { BrandMark } from './icons'
import { isLive, providerName } from './text'

export function TopBar() {
  const company = useStore((s) => s.company)
  const health = useStore((s) => s.health)
  const ready = useStore((s) => s.ready)

  const live = isLive(health)
  const status = live ? `${providerName(health!.provider)} - live` : 'Saved runs only'
  const why = live
    ? `New proposals are predicted by ${health!.model}.`
    : health
      ? 'No model key is configured, so only saved proposals can be simulated.'
      : 'The prediction service is not running, so only saved proposals can be simulated.'

  return (
    <header className="topbar">
      <div className="brand">
        <BrandMark />
        <span className="brand-name">Aftershock</span>
      </div>

      {company && (
        <p className="topbar-co">
          <span className="co-name">{company.company.name}</span>
          <span className="co-tag">{company.company.tagline}</span>
          <span className="co-count">{company.company.headcount} people</span>
          <span className="co-note">Fictional demo data</span>
        </p>
      )}

      {ready && (
        <p className="model-status" data-live={live} title={why}>
          <span className="model-dot" aria-hidden="true" />
          {status}
          <span className="sr-only">. {why}</span>
        </p>
      )}
    </header>
  )
}
