// Le site choisi est gardé dans l'adresse de la page (#m=…&p=…), pour la partager ou la retrouver.
import type { LngLat, Mode, Selection } from './geo'

const MODES: Mode[] = ['point', 'rectangle', 'polygon', 'parcel']

export function writeHash(s: Selection) {
  const pts = s.ring.map((p) => `${p[0].toFixed(6)},${p[1].toFixed(6)}`).join(';')
  const ref = `${s.ref[0].toFixed(6)},${s.ref[1].toFixed(6)}`
  const label = s.label ? `&l=${encodeURIComponent(s.label)}` : ''
  history.replaceState(null, '', `${location.pathname}#m=${s.mode}&p=${pts}&r=${ref}${label}`)
}

export function readHash(): Selection | null {
  const h = new URLSearchParams(location.hash.slice(1))
  const mode = h.get('m') as Mode | null
  const p = h.get('p')
  if (!mode || !MODES.includes(mode) || !p) return null
  const ring = p.split(';').map((x) => x.split(',').map(Number) as LngLat).filter((x) => x.length === 2 && x.every(Number.isFinite))
  if (!ring.length) return null
  const r = h.get('r')?.split(',').map(Number)
  const ref: LngLat = r && r.length === 2 && r.every(Number.isFinite) ? [r[0], r[1]] : ring[0]
  return { mode, ring, ref, label: h.get('l') ?? undefined }
}
