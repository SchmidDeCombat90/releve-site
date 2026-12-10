// Tuiles swisstopo couvrant le périmètre, via l'API STAC de data.geo.admin.ch.
// On garde le dernier millésime de chaque tuile et les fichiers au format choisi.
import { bbox, getJSON, type LngLat } from './geo'

export interface Product {
  id: string
  title: string
  content: string
  collection: string
  /** formats proposés : suffixe de fichier → libellé */
  formats: { key: string; label: string; match: (href: string) => boolean }[]
  defaultFormat: string
  defaultOn: boolean
  note?: string
}

export const PRODUCTS: Product[] = [
  {
    id: 'alti', title: 'swissALTI3D', content: 'Modèle numérique de terrain', collection: 'ch.swisstopo.swissalti3d', defaultOn: true, defaultFormat: 'tif05',
    formats: [
      { key: 'tif05', label: 'GeoTIFF 0,5 m', match: (h) => h.includes('_0.5_') && h.endsWith('.tif') },
      { key: 'xyz05', label: 'XYZ 0,5 m', match: (h) => h.includes('_0.5_') && h.endsWith('.xyz.zip') },
      { key: 'tif2', label: 'GeoTIFF 2 m', match: (h) => h.includes('_2_') && h.endsWith('.tif') },
      { key: 'xyz2', label: 'XYZ 2 m', match: (h) => h.includes('_2_') && h.endsWith('.xyz.zip') },
    ],
  },
  {
    id: 'surface', title: 'swissSURFACE3D', content: 'Nuage de points LiDAR (classé)', collection: 'ch.swisstopo.swisssurface3d', defaultOn: false, defaultFormat: 'auto',
    formats: [
      { key: 'auto', label: 'Le plus récent (LAZ ou LAS)', match: (h) => h.endsWith('.copc.laz') || h.endsWith('.las.zip') },
      { key: 'laz', label: 'LAZ (COPC) seulement', match: (h) => h.endsWith('.copc.laz') },
      { key: 'las', label: 'LAS (zip) seulement', match: (h) => h.endsWith('.las.zip') },
    ],
    note: 'fichiers lourds : plusieurs centaines de Mo par tuile. Le LAZ s\'ouvre dans Recap, CloudCompare ou QGIS',
  },
  {
    id: 'surfaceRaster', title: 'swissSURFACE3D Raster', content: 'Modèle numérique de surface (bâtiments, arbres)', collection: 'ch.swisstopo.swisssurface3d-raster', defaultOn: false, defaultFormat: 'tif',
    formats: [
      { key: 'tif', label: 'GeoTIFF 0,5 m', match: (h) => h.endsWith('.tif') },
      { key: 'xyz', label: 'XYZ 0,5 m', match: (h) => h.endsWith('.xyz.zip') },
    ],
  },
  {
    id: 'image', title: 'SWISSIMAGE', content: 'Orthophoto', collection: 'ch.swisstopo.swissimage-dop10', defaultOn: true, defaultFormat: 'tif01',
    formats: [
      { key: 'tif01', label: 'GeoTIFF 10 cm', match: (h) => h.includes('_0.1_') && h.endsWith('.tif') },
      { key: 'tif2', label: 'GeoTIFF 2 m', match: (h) => h.includes('_2_') && h.endsWith('.tif') },
    ],
  },
  {
    id: 'buildings', title: 'swissBUILDINGS3D 3.0', content: 'Bâtiments 3D (par feuille)', collection: 'ch.swisstopo.swissbuildings3d_3_0', defaultOn: true, defaultFormat: 'dwg',
    formats: [
      { key: 'dwg', label: 'DWG (AutoCAD)', match: (h) => h.endsWith('.dwg.zip') },
      { key: 'gdb', label: 'File GDB', match: (h) => h.endsWith('.gdb.zip') },
      { key: 'citygml', label: 'CityGML', match: (h) => h.endsWith('.citygml.zip') },
    ],
    note: 'les feuilles existent en DWG jusqu\'au millésime 2021 ; les millésimes suivants ne sont publiés que pour toute la Suisse',
  },
]

export interface Tile { key: string; year: string; url: string }
export interface ProductResult { product: Product; tiles: Tile[]; years: string[] }

type StacItem = { id: string; properties: { datetime?: string; start_datetime?: string }; assets: Record<string, { href: string }> }

/** Clé de tuile : l'identifiant sans le millésime (« swissalti3d_2019_2509-1139 » → « 2509-1139 ») ; null pour un produit national */
function tileKey(id: string): string | null {
  const m = id.match(/_(\d{4})(?:-\d{2})?_(.+)$/)
  return m ? m[2] : null
}
function itemYear(it: StacItem): string {
  return (it.properties.datetime ?? it.properties.start_datetime ?? '').slice(0, 4) || (it.id.match(/_(\d{4})/)?.[1] ?? '')
}

export async function findTiles(ring: LngLat[], product: Product, format: string): Promise<ProductResult> {
  const [w, s, e, n] = bbox(ring)
  const items: StacItem[] = []
  let url: string | null = `https://data.geo.admin.ch/api/stac/v1/collections/${product.collection}/items?bbox=${w},${s},${e},${n}&limit=100`
  for (let page = 0; url && page < 20; page++) {
    const j: { features: StacItem[]; links?: { rel: string; href: string }[] } = await getJSON(url)
    items.push(...j.features)
    url = j.links?.find((l) => l.rel === 'next')?.href ?? null
  }
  const fmt = product.formats.find((f) => f.key === format) ?? product.formats[0]
  // Pour chaque tuile : le millésime le plus récent qui propose le format choisi
  const best = new Map<string, Tile>()
  for (const it of items) {
    const key = tileKey(it.id)
    if (!key) continue
    const href = Object.values(it.assets).map((a) => a.href).find(fmt.match)
    if (!href) continue
    const year = itemYear(it)
    const cur = best.get(key)
    if (!cur || year > cur.year) best.set(key, { key, year, url: href })
  }
  const tiles = [...best.values()].sort((a, b) => a.key.localeCompare(b.key))
  return { product, tiles, years: [...new Set(tiles.map((t) => t.year))].sort() }
}

// ---------- fichiers à télécharger ----------

export function urlList(results: ProductResult[]): string {
  return results.flatMap((r) => r.tiles.map((t) => t.url)).join('\r\n') + '\r\n'
}

/** Script Windows (double-clic) : télécharge chaque fichier avec curl, inclus dans Windows 10 et 11 */
export function batScript(results: ProductResult[], name: string): string {
  const lines = [
    '@echo off',
    'chcp 65001 >nul',
    `rem Relevé de site — ${name}`,
    'rem Téléchargement des tuiles swisstopo dans le dossier de ce script.',
    'cd /d "%~dp0"',
  ]
  for (const r of results) {
    if (!r.tiles.length) continue
    const dir = r.product.title.replace(/[^A-Za-z0-9.]+/g, '_')
    lines.push('', `echo === ${r.product.title} (${r.tiles.length} fichier${r.tiles.length > 1 ? 's' : ''}) ===`, `if not exist "${dir}" mkdir "${dir}"`)
    for (const t of r.tiles) lines.push(`curl -L --fail --retry 3 -o "${dir}\\${t.url.split('/').pop()}" "${t.url}"`)
  }
  lines.push('', 'echo.', 'echo Terminé.', 'pause', '')
  return lines.join('\r\n')
}

/**
 * Périmètre en DXF R12 (polyligne fermée en coordonnées LV95, calque PERIMETRE, en mètres).
 * Le format R12 minimal s'ouvre dans AutoCAD, BricsCAD et Revit sans table de styles.
 */
export function perimeterDXF(lv95: [number, number][]): string {
  const vertices = lv95.flatMap(([x, y]) => ['0', 'VERTEX', '8', 'PERIMETRE', '10', x.toFixed(3), '20', y.toFixed(3), '30', '0.0'])
  return [
    '0', 'SECTION', '2', 'HEADER', '9', '$ACADVER', '1', 'AC1009', '0', 'ENDSEC',
    '0', 'SECTION', '2', 'ENTITIES',
    '0', 'POLYLINE', '8', 'PERIMETRE', '62', '1', '66', '1', '70', '1', '10', '0.0', '20', '0.0', '30', '0.0',
    ...vertices,
    '0', 'SEQEND', '8', 'PERIMETRE',
    '0', 'ENDSEC', '0', 'EOF', '',
  ].join('\r\n')
}

export function download(name: string, content: string, type = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
