import { useEffect, useRef } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl'
import type { FeatureCollection } from 'geojson'
// Le calcul des tuiles tourne dans un worker : Vite doit l'empaqueter avec ses dépendances
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'

maplibregl.setWorkerUrl(workerUrl)
import { identify, rectangle, type LngLat, type Mode, type Selection } from '../lib/geo'

const WMTS = (layer: string, ext = 'jpeg') => `https://wmts.geo.admin.ch/1.0.0/${layer}/default/current/3857/{z}/{x}/{y}.${ext}`
const WMS = (layer: string) =>
  `https://wms.geo.admin.ch/?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&FORMAT=image/png&TRANSPARENT=true&LAYERS=${layer}&CRS=EPSG:3857&STYLES=&WIDTH=512&HEIGHT=512&BBOX={bbox-epsg-3857}`

export type Basemap = 'carte' | 'photo'

interface Props {
  mode: Mode
  selection: Selection | null
  onSelect: (s: Selection | null) => void
  flyTo: { lon: number; lat: number; zoom?: number; seq: number } | null
  basemap: Basemap
  onBusy?: (msg: string | null) => void
}

const emptyFC: FeatureCollection = { type: 'FeatureCollection', features: [] }
const polygonFC = (ring: LngLat[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: ring.length >= 3
    ? [{ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [[...ring, ring[0]]] } }]
    : ring.length === 2
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ring } }]
      : [],
})
const pointFC = (pts: LngLat[]): FeatureCollection => ({
  type: 'FeatureCollection',
  features: pts.map((p) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } })),
})

/** Exécute fn dès que les sources de la carte existent (le style est chargé une seule fois au départ). */
function whenReady(m: maplibregl.Map, fn: () => void) {
  if (m.getSource('sel')) fn()
  else m.once('styledata', () => whenReady(m, fn))
}

export function MapView({ mode, selection, onSelect, flyTo, basemap, onBusy }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibregl.Map | null>(null)
  const draft = useRef<LngLat[]>([])
  const modeRef = useRef(mode)
  const selectRef = useRef(onSelect)
  const busyRef = useRef(onBusy)
  modeRef.current = mode
  selectRef.current = onSelect
  busyRef.current = onBusy

  // --- création de la carte
  useEffect(() => {
    if (!box.current) return
    const m = new maplibregl.Map({
      container: box.current,
      style: {
        version: 8,
        sources: {
          carte: { type: 'raster', tiles: [WMTS('ch.swisstopo.pixelkarte-grau')], tileSize: 256, maxzoom: 18, attribution: '© swisstopo' },
          photo: { type: 'raster', tiles: [WMTS('ch.swisstopo.swissimage')], tileSize: 256, maxzoom: 19, attribution: '© swisstopo' },
          cadastre: { type: 'raster', tiles: [WMS('ch.kantone.cadastralwebmap-farbe')], tileSize: 512, minzoom: 15, attribution: 'Mensuration officielle © cantons' },
          sel: { type: 'geojson', data: emptyFC },
          selPt: { type: 'geojson', data: emptyFC },
          draft: { type: 'geojson', data: emptyFC },
          draftPt: { type: 'geojson', data: emptyFC },
        },
        layers: [
          { id: 'carte', type: 'raster', source: 'carte' },
          { id: 'photo', type: 'raster', source: 'photo', layout: { visibility: 'none' } },
          { id: 'cadastre', type: 'raster', source: 'cadastre', minzoom: 15, paint: { 'raster-opacity': 0.85 } },
          { id: 'sel-fill', type: 'fill', source: 'sel', paint: { 'fill-color': '#eb0000', 'fill-opacity': 0.1 } },
          { id: 'sel-line', type: 'line', source: 'sel', paint: { 'line-color': '#eb0000', 'line-width': 3 } },
          { id: 'sel-pt', type: 'circle', source: 'selPt', paint: { 'circle-radius': 7, 'circle-color': '#eb0000', 'circle-stroke-color': '#fff', 'circle-stroke-width': 2 } },
          { id: 'draft-fill', type: 'fill', source: 'draft', paint: { 'fill-color': '#000', 'fill-opacity': 0.08 } },
          { id: 'draft-line', type: 'line', source: 'draft', paint: { 'line-color': '#000', 'line-width': 2, 'line-dasharray': [2, 2] } },
          { id: 'draft-pt', type: 'circle', source: 'draftPt', paint: { 'circle-radius': 5, 'circle-color': '#fff', 'circle-stroke-color': '#000', 'circle-stroke-width': 2 } },
        ],
      },
      center: [8.23, 46.82],
      zoom: 7,
      maxBounds: [[5.0, 45.3], [11.5, 48.3]],
      doubleClickZoom: false,
      canvasContextAttributes: { preserveDrawingBuffer: true }, // pour l'impression de la carte
      attributionControl: { compact: true },
    })
    m.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    m.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left')
    map.current = m

    const setDraft = (pts: LngLat[], hover?: LngLat) => {
      const md = modeRef.current
      const shown = hover ? (md === 'rectangle' && pts.length === 1 ? rectangle(pts[0], hover) : [...pts, hover]) : pts
      ;(m.getSource('draft') as GeoJSONSource | undefined)?.setData(polygonFC(shown))
      ;(m.getSource('draftPt') as GeoJSONSource | undefined)?.setData(pointFC(pts))
    }
    const finish = (ring: LngLat[], md: Mode, ref?: LngLat, label?: string) => {
      draft.current = []
      setDraft([])
      const cx = ref ?? centroidOf(ring)
      selectRef.current({ mode: md, ring, ref: cx, label })
    }

    const onClick = async (e: MapMouseEvent) => {
      const p: LngLat = [e.lngLat.lng, e.lngLat.lat]
      const md = modeRef.current
      if (md === 'point') return finish([p], 'point', p)
      if (md === 'rectangle') {
        if (draft.current.length === 0) { draft.current = [p]; setDraft(draft.current) }
        else finish(rectangle(draft.current[0], p), 'rectangle')
        return
      }
      if (md === 'polygon') {
        const pts = draft.current
        // clic sur le premier sommet : on ferme le polygone
        if (pts.length >= 3) {
          const a = m.project(pts[0] as [number, number])
          if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 12) return finish(pts, 'polygon')
        }
        draft.current = [...pts, p]
        setDraft(draft.current)
        return
      }
      if (md === 'parcel') {
        busyRef.current?.('Recherche de la parcelle…')
        try {
          const r = await identify<{ number?: string; ak?: string }>('ch.kantone.cadastralwebmap-farbe', p, { geometry: true })
          const g = r[0]?.geometry
          const ring = g?.type === 'Polygon' ? (g.coordinates[0] as LngLat[]) : g?.type === 'MultiPolygon' ? (g.coordinates[0][0] as LngLat[]) : null
          if (ring) finish(ring.slice(0, -1), 'parcel', p, `Parcelle ${r[0].properties.number ?? ''} (${r[0].properties.ak ?? ''})`)
          else busyRef.current?.('Aucune parcelle à cet endroit.')
        } catch {
          busyRef.current?.('Le cadastre ne répond pas, réessaie.')
          return
        }
        busyRef.current?.(null)
      }
    }
    const onMove = (e: MapMouseEvent) => {
      if (draft.current.length) setDraft(draft.current, [e.lngLat.lng, e.lngLat.lat])
    }
    const onDbl = (e: MapMouseEvent) => {
      if (modeRef.current === 'polygon' && draft.current.length >= 3) {
        e.preventDefault()
        finish(draft.current, 'polygon')
      }
    }
    m.on('click', onClick)
    m.on('mousemove', onMove)
    m.on('dblclick', onDbl)
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') { draft.current = []; setDraft([]) }
      if (ev.key === 'Enter' && modeRef.current === 'polygon' && draft.current.length >= 3) finish(draft.current, 'polygon')
    }
    box.current.addEventListener('keydown', onKey)
    const el = box.current
    return () => { el.removeEventListener('keydown', onKey); m.remove(); map.current = null }
  }, [])

  // --- changement de mode : on abandonne le tracé en cours
  useEffect(() => {
    draft.current = []
    const m = map.current
    if (!m) return
    whenReady(m, () => {
      ;(m.getSource('draft') as GeoJSONSource | undefined)?.setData(emptyFC)
      ;(m.getSource('draftPt') as GeoJSONSource | undefined)?.setData(emptyFC)
      m.getCanvas().style.cursor = 'crosshair'
    })
  }, [mode])

  // --- affichage de la sélection
  useEffect(() => {
    const m = map.current
    if (!m) return
    const apply = () => {
      ;(m.getSource('sel') as GeoJSONSource | undefined)?.setData(selection ? polygonFC(selection.ring) : emptyFC)
      ;(m.getSource('selPt') as GeoJSONSource | undefined)?.setData(selection ? pointFC([selection.ref]) : emptyFC)
    }
    whenReady(m, apply)
  }, [selection])

  // --- fond de carte
  useEffect(() => {
    const m = map.current
    if (!m) return
    const apply = () => {
      m.setLayoutProperty('carte', 'visibility', basemap === 'carte' ? 'visible' : 'none')
      m.setLayoutProperty('photo', 'visibility', basemap === 'photo' ? 'visible' : 'none')
    }
    whenReady(m, apply)
  }, [basemap])

  // --- déplacement demandé (recherche, lien partagé)
  useEffect(() => {
    if (flyTo && map.current) map.current.flyTo({ center: [flyTo.lon, flyTo.lat], zoom: flyTo.zoom ?? 17, duration: 900 })
  }, [flyTo])

  return (
    <div
      ref={box}
      tabIndex={0}
      role="application"
      aria-label="Carte de sélection du site. Échap annule le tracé, Entrée ferme un polygone."
      className="map-box"
    />
  )
}

function centroidOf(ring: LngLat[]): LngLat {
  if (ring.length === 1) return ring[0]
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2]
}
