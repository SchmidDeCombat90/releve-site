// Géométrie et services géographiques de la Confédération (api3.geo.admin.ch, wms.geo.admin.ch, REFRAME).
// Toutes les requêtes partent du navigateur ; aucune donnée n'est envoyée ailleurs.
import type { Geometry } from 'geojson'

export type LngLat = [number, number] // [lon, lat] WGS84
export type Mode = 'point' | 'rectangle' | 'polygon' | 'parcel'

export interface Selection {
  mode: Mode
  /** contour du périmètre en WGS84 (fermé implicitement) ; un seul sommet pour un point */
  ring: LngLat[]
  /** point de référence pour la fiche : le clic, ou le centre du périmètre */
  ref: LngLat
  label?: string
}

export async function getJSON<T>(url: string, timeoutMs = 20000): Promise<T> {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const r = await fetch(url, { signal: ctrl.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return (await r.json()) as T
  } finally {
    clearTimeout(t)
  }
}

// ---------- conversions ----------

/** WGS84 → LV95, formules approchées de swisstopo (précision ~1 m) */
export function toLV95([lon, lat]: LngLat): [number, number] {
  const p = (lat * 3600 - 169028.66) / 10000
  const l = (lon * 3600 - 26782.5) / 10000
  const E = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3
  const N = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3
  return [E, N]
}

/** LV95 → WGS84, formules approchées de swisstopo */
export function fromLV95(E: number, N: number): LngLat {
  const y = (E - 2600000) / 1e6
  const x = (N - 1200000) / 1e6
  const l = 2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3
  const p = 16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.014 * x ** 3
  return [(l * 100) / 36, (p * 100) / 36]
}

/** WGS84 → LV95 exact, par le service REFRAME de swisstopo (repli sur la formule approchée) */
export async function toLV95Exact(pt: LngLat): Promise<[number, number]> {
  try {
    const j = await getJSON<{ easting: string; northing: string }>(
      `https://geodesy.geo.admin.ch/reframe/wgs84tolv95?easting=${pt[0]}&northing=${pt[1]}&format=json`,
      8000,
    )
    return [Number(j.easting), Number(j.northing)]
  } catch {
    return toLV95(pt)
  }
}

export function bbox(ring: LngLat[]): [number, number, number, number] {
  const xs = ring.map((p) => p[0])
  const ys = ring.map((p) => p[1])
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
}

export function centroid(ring: LngLat[]): LngLat {
  if (ring.length < 3) return ring[0]
  const [a, b, c, d] = bbox(ring)
  return [(a + c) / 2, (b + d) / 2]
}

/** Surface en m² et dimensions en m (calculées en LV95) */
export function measure(ring: LngLat[]) {
  const pts = ring.map(toLV95)
  let area = 0
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i]
    const [x2, y2] = pts[(i + 1) % pts.length]
    area += x1 * y2 - x2 * y1
  }
  const xs = pts.map((p) => p[0])
  const ys = pts.map((p) => p[1])
  return { area: Math.abs(area) / 2, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
}

export const rectangle = (a: LngLat, b: LngLat): LngLat[] => [
  [a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]],
]

// ---------- recherche ----------

export interface Place { label: string; lon: number; lat: number; kind: string }

/** Adresses, lieux, parcelles (« Gland 969 ») et coordonnées LV95 (« 2510027 1140112 ») */
export async function search(text: string): Promise<Place[]> {
  const m = text.trim().match(/^(2\d{6}(?:\.\d+)?)[\s,;/]+(1\d{6}(?:\.\d+)?)$/)
  if (m) {
    const [lon, lat] = fromLV95(Number(m[1]), Number(m[2]))
    return [{ label: `Coordonnées LV95 ${m[1]} / ${m[2]}`, lon, lat, kind: 'coord' }]
  }
  const j = await getJSON<{ results: { attrs: { label: string; lat: number; lon: number; origin: string } }[] }>(
    `https://api3.geo.admin.ch/rest/services/api/SearchServer?searchText=${encodeURIComponent(text)}&type=locations&origins=address,parcel,gg25,zipcode,gazetteer&limit=8&sr=4326&lang=fr`,
  )
  return j.results.map((r) => ({ label: r.attrs.label.replace(/<[^>]+>/g, ''), lat: r.attrs.lat, lon: r.attrs.lon, kind: r.attrs.origin }))
}

// ---------- interrogation des couches ----------

interface IdentifyResult<P> { layerBodId: string; properties: P; geometry?: Geometry }

/** Couches vectorielles de api3 : point (avec tolérance en pixels) ou polygone. */
export async function identify<P = Record<string, unknown>>(
  layer: string,
  geom: LngLat | LngLat[],
  opts: { tolerance?: number; geometry?: boolean; limit?: number; offset?: number; lv95?: boolean } = {},
): Promise<IdentifyResult<P>[]> {
  const isPoint = !Array.isArray(geom[0])
  // Certaines couches (cadastre RDPPF) ne répondent qu'aux requêtes en LV95
  if (opts.lv95 && isPoint) {
    const [E, N] = toLV95(geom as LngLat)
    const url =
      `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=${E},${N}&geometryType=esriGeometryPoint` +
      `&layers=all:${layer}&tolerance=${opts.tolerance ?? 0}&mapExtent=${E - 200},${N - 200},${E + 200},${N + 200}` +
      `&imageDisplay=400,400,96&returnGeometry=false&geometryFormat=geojson&sr=2056&lang=fr&limit=${opts.limit ?? 50}`
    return normalize((await getJSON<{ results: IdentifyResult<P>[] }>(url)).results)
  }
  const ring = isPoint ? null : (geom as LngLat[])
  const [x, y] = isPoint ? (geom as LngLat) : centroid(ring!)
  const geometry = isPoint
    ? `${x},${y}`
    : encodeURIComponent(JSON.stringify({ rings: [[...ring!, ring![0]]], spatialReference: { wkid: 4326 } }))
  const ext = ring ? bbox(ring) : [x - 0.002, y - 0.002, x + 0.002, y + 0.002]
  const url =
    `https://api3.geo.admin.ch/rest/services/api/MapServer/identify?geometry=${geometry}` +
    `&geometryType=${isPoint ? 'esriGeometryPoint' : 'esriGeometryPolygon'}&layers=all:${layer}` +
    `&tolerance=${opts.tolerance ?? 0}&mapExtent=${ext.join(',')}&imageDisplay=1000,1000,96` +
    `&returnGeometry=${opts.geometry ? 'true' : 'false'}&geometryFormat=geojson&sr=4326&lang=fr` +
    `&limit=${opts.limit ?? 50}${opts.offset ? `&offset=${opts.offset}` : ''}`
  const j = await getJSON<{ results: IdentifyResult<P>[] }>(url)
  return normalize(j.results)
}

/** Le service renvoie les champs sous « properties » (GeoJSON) ou « attributes » (Esri) selon les paramètres */
function normalize<P>(rs: (IdentifyResult<P> & { attributes?: P })[]): IdentifyResult<P>[] {
  return rs.map((r) => (r.properties ? r : { ...r, properties: r.attributes as P }))
}

/** Tous les objets d'une couche dans un polygone (pagination par 50) */
export async function identifyAll<P = Record<string, unknown>>(layer: string, ring: LngLat[], max = 500): Promise<IdentifyResult<P>[]> {
  const out: IdentifyResult<P>[] = []
  for (let offset = 0; offset < max; offset += 50) {
    const page = await identify<P>(layer, ring, { offset })
    out.push(...page)
    if (page.length < 50) break
  }
  return out
}

/** Couches matricielles (bruit, zones sismiques…) : GetFeatureInfo du WMS fédéral */
export async function featureInfo(layer: string, pt: LngLat): Promise<Record<string, string> | null> {
  const [E, N] = toLV95(pt)
  const url =
    `https://wms.geo.admin.ch/?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo&LAYERS=${layer}&QUERY_LAYERS=${layer}` +
    `&CRS=EPSG:2056&BBOX=${E - 25},${N - 25},${E + 25},${N + 25}&WIDTH=51&HEIGHT=51&I=25&J=25` +
    `&INFO_FORMAT=application/json&FEATURE_COUNT=1&LANG=fr`
  const r = await fetch(url)
  const txt = await r.text()
  if (!r.ok || txt.startsWith('<')) throw new Error('réponse invalide')
  const j = JSON.parse(txt) as { features: { properties: Record<string, string> }[] }
  return j.features[0]?.properties ?? null
}

export async function height(pt: LngLat): Promise<number | null> {
  const [E, N] = toLV95(pt)
  const j = await getJSON<{ height: string }>(`https://api3.geo.admin.ch/rest/services/height?easting=${E}&northing=${N}&sr=2056`)
  const h = Number(j.height)
  return Number.isFinite(h) ? h : null
}

/** Lien vers map.geo.admin.ch centré sur le site, avec quelques couches utiles */
export function mapGeoAdminLink(pt: LngLat, layers: string[] = ['ch.kantone.cadastralwebmap-farbe']) {
  const [E, N] = toLV95(pt)
  return `https://map.geo.admin.ch/#/map?lang=fr&center=${Math.round(E)},${Math.round(N)}&z=11&layers=${layers.join(';')}&bgLayer=ch.swisstopo.pixelkarte-grau`
}

const nf = (d: number) => new Intl.NumberFormat('fr-CH', { maximumFractionDigits: d, minimumFractionDigits: d })
export const fmt = (n: number, d = 0) => nf(d).format(n)
