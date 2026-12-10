// Rassemble les informations d'un site. Chaque rubrique est indépendante : si une source échoue,
// la rubrique l'indique sans bloquer les autres.
import { featureInfo, height, identify, identifyAll, toLV95Exact, type LngLat, type Selection } from './geo'

export interface Item { label: string; value: string; href?: string; note?: string }
export interface Group { id: string; title: string; items: Item[] }

type P = Record<string, unknown>
const s = (v: unknown) => (v == null || v === '' ? '' : String(v))
const settle = async <T,>(p: Promise<T>): Promise<T | Error> => p.catch((e: unknown) => (e instanceof Error ? e : new Error(String(e))))
const isErr = (x: unknown): x is Error => x instanceof Error
const ERR = 'source indisponible'

const RADON = (p: number) => `${p} % de probabilité de dépasser 300 Bq/m³`
const SOLAR: Record<number, string> = { 1: 'faible', 2: 'moyenne', 3: 'bonne', 4: 'très bonne', 5: 'excellente' }

/** Fiche : point de référence + objets du périmètre */
export async function buildFiche(sel: Selection): Promise<{ groups: Group[]; raw: Record<string, unknown> }> {
  const pt: LngLat = sel.ref
  const area = sel.ring.length >= 3 ? sel.ring : null

  const [
    lv95, alt, cad, oereb, commune, zone, radon, geol, soil, seismic, roadDay, roadNight, railDay, railNight, solar,
    parcels, buildings, pbc, bln, ivs, auen,
  ] = await Promise.all([
    settle(toLV95Exact(pt)),
    settle(height(pt)),
    settle(identify<P>('ch.kantone.cadastralwebmap-farbe', pt)),
    settle(identify<P>('ch.swisstopo-vd.stand-oerebkataster', pt, { lv95: true })),
    settle(identify<P>('ch.swisstopo.swissboundaries3d-gemeinde-flaeche.fill', pt)),
    settle(identify<P>('ch.are.bauzonen', pt)),
    settle(identify<P>('ch.bag.radonkarte', pt)),
    settle(identify<P>('ch.swisstopo.geologie-geocover', pt)),
    settle(identify<P>('ch.bafu.gefahren-baugrundklassen', pt)),
    settle(featureInfo('ch.bafu.gefahren-gefaehrdungszonen', pt)),
    settle(featureInfo('ch.bafu.laerm-strassenlaerm_tag', pt)),
    settle(featureInfo('ch.bafu.laerm-strassenlaerm_nacht', pt)),
    settle(featureInfo('ch.bafu.laerm-bahnlaerm_tag', pt)),
    settle(featureInfo('ch.bafu.laerm-bahnlaerm_nacht', pt)),
    settle(identify<P>('ch.bfe.solarenergie-eignung-daecher', pt, { tolerance: 8 })),
    area ? settle(identifyAll<P>('ch.kantone.cadastralwebmap-farbe', area, 300)) : Promise.resolve(null),
    area ? settle(identifyAll<P>('ch.bfs.gebaeude_wohnungs_register', area, 1000)) : settle(identify<P>('ch.bfs.gebaeude_wohnungs_register', pt, { tolerance: 8 })),
    settle(identify<P>('ch.babs.kulturgueter', area ?? pt, { tolerance: area ? 0 : 10 })),
    settle(identify<P>('ch.bafu.bundesinventare-bln', area ?? pt)),
    settle(identify<P>('ch.astra.ivs-nat', area ?? pt, { tolerance: area ? 0 : 10 })),
    settle(identify<P>('ch.bafu.bundesinventare-auen', area ?? pt)),
  ])

  const first = (r: unknown) => (isErr(r) || !Array.isArray(r) ? null : ((r[0] as { properties?: P } | undefined)?.properties ?? null))
  const groups: Group[] = []

  // --- Identification
  const c = first(cad)
  const o = first(oereb)
  const g = first(commune)
  const ident: Item[] = [
    { label: 'Commune', value: isErr(commune) ? ERR : g ? `${s(g.gemname)} (${s(g.kanton)}) · OFS ${s(g.gde_nr)}` : '—' },
    { label: 'Parcelle', value: isErr(cad) ? ERR : c ? `n° ${s(c.number)}` : 'aucune au point choisi' },
    { label: 'EGRID', value: c ? s(c.egris_egrid) : '—' },
    o?.oereb_extract_pdf
      ? { label: 'Cadastre RDPPF', value: 'extrait PDF officiel', href: s(o.oereb_extract_pdf), note: s(o.oereb_status_fr) }
      : { label: 'Cadastre RDPPF', value: isErr(oereb) ? ERR : o ? s(o.oereb_status_fr) : '—' },
    { label: 'Coordonnées LV95', value: isErr(lv95) ? ERR : `${Math.round(lv95[0]).toLocaleString('fr-CH')} / ${Math.round(lv95[1]).toLocaleString('fr-CH')}` },
    { label: 'Altitude du terrain', value: isErr(alt) || alt == null ? ERR : `${alt.toLocaleString('fr-CH', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m` },
  ]
  if (c?.geoportal_url) ident.push({ label: 'Géoportail cantonal', value: `ouvrir (${s(c.ak)})`, href: s(c.geoportal_url), note: 'dangers naturels, plan d\'affectation, protection des eaux' })
  groups.push({ id: 'ident', title: 'Identification', items: ident })

  // --- Sol et séisme
  const sz = isErr(seismic) ? null : seismic
  const so = first(soil)
  const ge = first(geol)
  groups.push({
    id: 'sol',
    title: 'Sol et séisme',
    items: [
      { label: 'Zone sismique SIA 261', value: isErr(seismic) ? ERR : sz?.zone ? sz.zone : '—' },
      { label: 'Classe de sol de fondation', value: isErr(soil) ? ERR : so ? `${s(so.bgk)} (${s(so.referenz) || 'SIA 261'})` : 'non cartographiée ici', note: so ? undefined : 'microzonage disponible seulement dans certaines régions' },
      { label: 'Géologie (GeoCover)', value: isErr(geol) ? ERR : ge ? s(ge.description_fr || ge.description_de) : '—', href: ge?.erl_num ? s(ge.erl_num) : undefined },
    ],
  })

  // --- Environnement
  const db = (r: Record<string, string> | null | Error) => (isErr(r) ? ERR : r?.value_0 ? `${Number(r.value_0).toLocaleString('fr-CH', { maximumFractionDigits: 1 })} dB(A)` : '< seuil cartographié')
  const ra = first(radon)
  const sol = first(solar)
  groups.push({
    id: 'env',
    title: 'Environnement',
    items: [
      { label: 'Bruit routier jour / nuit', value: `${db(roadDay)} / ${db(roadNight)}` },
      { label: 'Bruit ferroviaire jour / nuit', value: `${db(railDay)} / ${db(railNight)}` },
      { label: 'Radon', value: isErr(radon) ? ERR : ra ? RADON(Number(ra.probability_prozent)) : '—' },
      {
        label: 'Toiture la plus proche (solaire)',
        value: isErr(solar) ? ERR : sol ? `aptitude ${SOLAR[Number(sol.klasse)] ?? s(sol.klasse)}, ${Math.round(Number(sol.flaeche))} m², ${Math.round(Number(sol.stromertrag)).toLocaleString('fr-CH')} kWh/an` : 'aucun toit au point',
      },
    ],
  })

  // --- Aménagement et protection
  const z = first(zone)
  const list = (r: unknown, fmt: (p: P) => string) =>
    isErr(r) ? ERR : Array.isArray(r) && r.length ? [...new Set((r as { properties: P }[]).map((x) => fmt(x.properties)))].filter(Boolean).slice(0, 6).join(' · ') : 'aucun'
  groups.push({
    id: 'amenagement',
    title: 'Aménagement et protection',
    items: [
      { label: 'Zone à bâtir (ARE, harmonisée)', value: isErr(zone) ? ERR : z ? s(z.ch_bez_f) : 'hors zone à bâtir', note: 'le plan d\'affectation communal fait foi' },
      { label: 'Biens culturels (PBC)', value: list(pbc, (p) => `${s(p.beschreibung ?? p.label)}${String(p.kgs_kategorie ?? '').startsWith('A') ? ' (importance nationale)' : ''}`) },
      { label: 'Paysages IFP', value: list(bln, (p) => s(p.bln_name ?? p.name ?? p.label)) },
      { label: 'Voies historiques IVS', value: list(ivs, (p) => (p.ivs_nummer ? `${s(p.ivs_nummer)} ${s(p.ivs_slaname)}` : s(p.label))) },
      { label: 'Zones alluviales', value: list(auen, (p) => s(p.name ?? p.auen_name ?? p.label)) },
    ],
  })

  // --- Périmètre : parcelles et bâtiments
  const per: Item[] = []
  if (parcels && !isErr(parcels)) {
    const nums = [...new Set(parcels.map((p) => s(p.properties.number)))].sort((a, b) => a.localeCompare(b, 'fr', { numeric: true }))
    per.push({ label: 'Parcelles touchées', value: `${nums.length}${nums.length >= 300 ? '+' : ''}`, note: nums.slice(0, 40).join(', ') + (nums.length > 40 ? '…' : '') })
  } else if (parcels) per.push({ label: 'Parcelles touchées', value: ERR })
  if (!isErr(buildings)) {
    const b = buildings.map((x) => x.properties)
    const years = b.map((x) => Number(x.gbauj)).filter((y) => y > 1000)
    const periods = b.filter((x) => !x.gbauj && x.gbaup).length
    per.push({ label: area ? 'Bâtiments (RegBL)' : 'Bâtiment au point (RegBL)', value: area ? `${b.length}${b.length >= 1000 ? '+' : ''}` : b[0] ? s(b[0].strname_deinr) || 'sans adresse' : 'aucun' })
    if (years.length) {
      per.push({
        label: 'Années de construction',
        value: area ? `${Math.min(...years)} – ${Math.max(...years)}` : String(years[0]),
        note: area ? `médiane ${years.sort((a, b2) => a - b2)[Math.floor(years.length / 2)]} · ${years.length} bâtiments datés${periods ? `, ${periods} par période seulement` : ''}` : undefined,
      })
    }
    if (!area && b[0]?.gastw) per.push({ label: 'Étages', value: s(b[0].gastw) })
  } else per.push({ label: 'Bâtiments (RegBL)', value: ERR })
  groups.push({ id: 'perimetre', title: area ? 'Dans le périmètre' : 'Au point', items: per })

  return {
    groups,
    raw: {
      selection: sel,
      lv95: isErr(lv95) ? null : lv95,
      altitude: isErr(alt) ? null : alt,
      parcelle: c,
      rdppf: o,
      commune: g,
      zoneABatir: z,
      radon: ra,
      geologie: ge,
      classeSol: so,
      zoneSismique: sz,
      bruit: { routeJour: roadDay, routeNuit: roadNight, railJour: railDay, railNuit: railNight },
      parcelles: parcels && !isErr(parcels) ? parcels.map((p) => ({ numero: p.properties.number, egrid: p.properties.egris_egrid })) : null,
      batiments: !isErr(buildings) ? buildings.map((x) => ({ egid: x.properties.egid, adresse: x.properties.strname_deinr, annee: x.properties.gbauj, etages: x.properties.gastw, parcelle: x.properties.lparz })) : null,
    },
  }
}
