import { useEffect, useMemo, useRef, useState } from 'react'
import { Button, Field, Grid, GridItem, Input, Typography } from 'alpina-ui'
import { MapView, type Basemap } from './components/MapView'
import { Fiche } from './components/Fiche'
import { Downloads } from './components/Downloads'
import { buildFiche, type Group } from './lib/fiche'
import { fmt, mapGeoAdminLink, measure, search, toLV95Exact, type Mode, type Place, type Selection } from './lib/geo'
import { download, perimeterDXF } from './lib/stac'
import { readHash, writeHash } from './lib/share'

const MODES: { id: Mode; label: string; help: string }[] = [
  { id: 'point', label: 'Point', help: 'Clique sur la carte pour choisir un point.' },
  { id: 'rectangle', label: 'Rectangle', help: 'Clique deux coins opposés.' },
  { id: 'polygon', label: 'Polygone', help: 'Clique chaque sommet, puis clique sur le premier (ou double-clic, ou Entrée) pour fermer. Échap annule.' },
  { id: 'parcel', label: 'Parcelle', help: 'Clique dans une parcelle : son contour devient le périmètre.' },
]

export default function App() {
  const initial = useMemo(() => readHash(), [])
  const [mode, setMode] = useState<Mode>(initial?.mode ?? 'rectangle')
  const [selection, setSelection] = useState<Selection | null>(initial)
  const [flyTo, setFlyTo] = useState<{ lon: number; lat: number; zoom?: number; seq: number } | null>(
    initial ? { lon: initial.ref[0], lat: initial.ref[1], zoom: 16, seq: 0 } : null,
  )
  const [basemap, setBasemap] = useState<Basemap>('carte')
  const [busy, setBusy] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [places, setPlaces] = useState<Place[]>([])
  const [searching, setSearching] = useState(false)
  const [fiche, setFiche] = useState<{ groups: Group[]; raw: Record<string, unknown> } | 'loading' | null>(null)
  const seq = useRef(0)

  // Lien de relevé collé dans un onglet déjà ouvert : seule la fin de l'adresse change
  useEffect(() => {
    const onHash = () => {
      const s = readHash()
      if (!s) return
      setMode(s.mode)
      setSelection(s)
      setFlyTo({ lon: s.ref[0], lat: s.ref[1], zoom: 16, seq: Date.now() })
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [])

  // Fiche recalculée à chaque nouvelle sélection
  useEffect(() => {
    if (!selection) { setFiche(null); return }
    writeHash(selection)
    const id = ++seq.current
    setFiche('loading')
    buildFiche(selection).then((f) => { if (id === seq.current) setFiche(f) })
  }, [selection])

  async function doSearch(e?: React.FormEvent) {
    e?.preventDefault()
    if (query.trim().length < 2) return
    setSearching(true)
    try {
      const r = await search(query)
      setPlaces(r)
      if (r.length === 1) go(r[0])
    } catch {
      setPlaces([])
      setBusy('La recherche ne répond pas, réessaie.')
    } finally {
      setSearching(false)
    }
  }
  function go(p: Place) {
    setPlaces([])
    setQuery(p.label)
    setFlyTo({ lon: p.lon, lat: p.lat, zoom: p.kind === 'gg25' ? 13 : 18, seq: Date.now() })
    // Une adresse ou des coordonnées : on pose directement un point de référence
    if (p.kind === 'address' || p.kind === 'coord' || p.kind === 'parcel') {
      setSelection({ mode: 'point', ring: [[p.lon, p.lat]], ref: [p.lon, p.lat], label: p.label })
    }
  }

  const m = selection && selection.ring.length >= 3 ? measure(selection.ring) : null
  const title = selection?.label ?? (selection ? (selection.mode === 'point' ? 'Point choisi' : 'Périmètre dessiné') : 'Aucun site choisi')

  async function exportDXF() {
    if (!selection || selection.ring.length < 3) return
    const pts = await Promise.all(selection.ring.map(toLV95Exact))
    download('perimetre-lv95.dxf', perimeterDXF(pts), 'application/dxf')
  }
  function exportJSON() {
    if (!fiche || fiche === 'loading') return
    download('releve-site.json', JSON.stringify({ genereLe: new Date().toISOString(), lien: location.href, ...fiche.raw }, null, 2), 'application/json')
  }

  return (
    <>
      <Grid as="header" width="site" space="compact" align="center" className="no-print-border">
        <GridItem small={4} medium={4} large={6}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--al-space-3)' }}>
            <span aria-hidden="true" style={{ width: 26, height: 26, background: 'var(--al-accent)', display: 'inline-block' }} />
            <span style={{ fontWeight: 650, fontSize: '1.2rem' }}>Relevé de site</span>
          </div>
          <Typography variant="caption" className="muted">Les géodonnées publiques d'un site, avant de commencer un projet.</Typography>
        </GridItem>
        <GridItem small={4} medium={4} large={6}>
          <div className="actions no-print">
            <Button variant="outline" onClick={() => window.print()} disabled={!selection}>Imprimer / PDF</Button>
            <Button variant="outline" onClick={exportJSON} disabled={!fiche || fiche === 'loading'}>Données (JSON)</Button>
            <Button variant="outline" onClick={exportDXF} disabled={!m}>Périmètre (DXF)</Button>
          </div>
        </GridItem>
      </Grid>

      <main>
        <Grid width="site" space="compact" className="no-print">
          <GridItem small={4} medium={8} large={7}>
            <form onSubmit={doSearch} className="search">
              <div style={{ flex: '1 1 18rem' }}>
                <Field label="Adresse, lieu, parcelle ou coordonnées LV95" description="Ex. : Route Suisse 1 Gland · Gland 969 · 2510027 1140112">
                  {(c) => <Input {...c} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" />}
                </Field>
              </div>
              <Button type="submit" disabled={searching}>{searching ? 'Recherche…' : 'Chercher'}</Button>
            </form>
            {places.length > 1 ? (
              <ul className="places">
                {places.map((p, i) => (
                  <li key={i}><button type="button" onClick={() => go(p)}>{p.label}</button></li>
                ))}
              </ul>
            ) : null}
          </GridItem>
          <GridItem small={4} medium={8} large={5}>
            <div className="seg" role="group" aria-label="Mode de sélection">
              {MODES.map((x) => (
                <button key={x.id} type="button" aria-pressed={mode === x.id} onClick={() => setMode(x.id)}>{x.label}</button>
              ))}
            </div>
            <Typography variant="caption" className="muted" style={{ display: 'block', marginTop: 'var(--al-space-2)' }}>
              {MODES.find((x) => x.id === mode)!.help}
            </Typography>
          </GridItem>
        </Grid>

        <Grid width="site" space="compact">
          <GridItem small={4} medium={8} large={7}>
            <div className="map-wrap">
              <MapView mode={mode} selection={selection} onSelect={setSelection} flyTo={flyTo} basemap={basemap} onBusy={setBusy} />
              <div className="map-tools no-print">
                <div className="seg small" role="group" aria-label="Fond de carte">
                  <button type="button" aria-pressed={basemap === 'carte'} onClick={() => setBasemap('carte')}>Carte</button>
                  <button type="button" aria-pressed={basemap === 'photo'} onClick={() => setBasemap('photo')}>Photo</button>
                </div>
                {selection ? <button type="button" className="clear" onClick={() => { setSelection(null); history.replaceState(null, '', location.pathname) }}>Effacer</button> : null}
              </div>
            </div>
            <p className="map-note" aria-live="polite">
              {busy ?? (m ? `Périmètre : ${fmt(m.width)} × ${fmt(m.height)} m · ${m.area >= 10000 ? `${fmt(m.area / 10000, 2)} ha` : `${fmt(m.area)} m²`}` : 'Le cadastre s\'affiche en zoomant (niveau rue).')}
              {selection ? <> · <a href={mapGeoAdminLink(selection.ref)} target="_blank" rel="noreferrer">ouvrir dans map.geo.admin.ch</a></> : null}
            </p>
          </GridItem>
          <GridItem small={4} medium={8} large={5}>
            <Fiche title={title} fiche={fiche} />
          </GridItem>
        </Grid>

        {selection ? <Downloads selection={selection} /> : null}

        <Grid width="site" space="section" className="no-print">
          <GridItem small={4} medium={8} large={8} rule="hairline">
            <Typography variant="caption" className="muted">
              Sources : swisstopo, OFEV, ARE, OFSP, OFS (RegBL), OFEN, PBC, cadastres cantonaux de la mensuration officielle et des RDPPF, via geo.admin.ch.
              Toutes les requêtes partent de ton navigateur vers les services publics de la Confédération ; rien n'est enregistré. Ces informations
              ne remplacent ni l'extrait officiel du registre foncier, ni le plan d'affectation communal, ni les cartes cantonales des dangers.
            </Typography>
          </GridItem>
        </Grid>
      </main>
    </>
  )
}
