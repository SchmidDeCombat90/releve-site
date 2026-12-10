import { useEffect, useMemo, useState } from 'react'
import { Button, Grid, GridItem, Typography } from 'alpina-ui'
import { rectangle, type LngLat, type Selection } from '../lib/geo'
import { batScript, download, findTiles, PRODUCTS, urlList, type ProductResult } from '../lib/stac'

type Choice = Record<string, { on: boolean; format: string }>

/** Pour un point, on prend un carré de 100 m autour */
function areaOf(sel: Selection): LngLat[] {
  if (sel.ring.length >= 3) return sel.ring
  const [x, y] = sel.ref
  const d = 0.0007
  return rectangle([x - d, y - d * 0.68], [x + d, y + d * 0.68])
}

export function Downloads({ selection }: { selection: Selection }) {
  const [choice, setChoice] = useState<Choice>(() => Object.fromEntries(PRODUCTS.map((p) => [p.id, { on: p.defaultOn, format: p.defaultFormat }])))
  const [results, setResults] = useState<Record<string, ProductResult | 'loading' | 'error'>>({})
  const [copied, setCopied] = useState(false)
  const ring = useMemo(() => areaOf(selection), [selection])

  // Recherche des tuiles pour chaque produit, à chaque changement de périmètre ou de format
  useEffect(() => {
    let alive = true
    setCopied(false)
    for (const p of PRODUCTS) {
      setResults((r) => ({ ...r, [p.id]: 'loading' }))
      findTiles(ring, p, choice[p.id].format)
        .then((res) => alive && setResults((r) => ({ ...r, [p.id]: res })))
        .catch(() => alive && setResults((r) => ({ ...r, [p.id]: 'error' })))
    }
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ring, ...PRODUCTS.map((p) => choice[p.id].format)])

  const chosen = PRODUCTS.filter((p) => choice[p.id].on).map((p) => results[p.id]).filter((r): r is ProductResult => typeof r === 'object')
  const nFiles = chosen.reduce((n, r) => n + r.tiles.length, 0)
  const name = selection.label ?? 'périmètre'
  const set = (id: string, patch: Partial<Choice[string]>) => setChoice((c) => ({ ...c, [id]: { ...c[id], ...patch } }))

  return (
    <Grid as="section" width="site" space="section" aria-labelledby="dl-title" className="downloads">
      <GridItem small={4} medium={8} large={12} rule="section">
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 'var(--al-space-3)', alignItems: 'baseline' }}>
          <Typography as="h2" variant="display" id="dl-title">Téléchargements</Typography>
          <Typography variant="caption" className="muted">Dernier millésime de chaque tuile de 1 km · liens directs swisstopo</Typography>
        </div>
      </GridItem>
      <GridItem small={4} medium={8} large={12}>
        <div style={{ overflowX: 'auto' }}>
          <table className="t">
            <thead>
              <tr>
                <th scope="col" style={{ width: '7%' }}>Inclure</th>
                <th scope="col" style={{ width: '22%' }}>Donnée</th>
                <th scope="col" style={{ width: '28%' }}>Contenu</th>
                <th scope="col" style={{ width: '19%' }}>Format</th>
                <th scope="col" style={{ width: '10%' }}>Fichiers</th>
                <th scope="col" style={{ width: '14%' }}>Millésime</th>
              </tr>
            </thead>
            <tbody>
              {PRODUCTS.map((p) => {
                const r = results[p.id]
                return (
                  <tr key={p.id}>
                    <td><input type="checkbox" checked={choice[p.id].on} onChange={(e) => set(p.id, { on: e.target.checked })} aria-label={`Inclure ${p.title}`} /></td>
                    <th scope="row">{p.title}</th>
                    <td>{p.content}{p.note ? <small className="muted" style={{ display: 'block' }}>{p.note}</small> : null}</td>
                    <td>
                      {p.formats.length > 1 ? (
                        <select className="pick" value={choice[p.id].format} onChange={(e) => set(p.id, { format: e.target.value })} aria-label={`Format ${p.title}`}>
                          {p.formats.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}
                        </select>
                      ) : p.formats[0].label}
                    </td>
                    <td>{r === 'loading' || !r ? '…' : r === 'error' ? 'erreur' : r.tiles.length}</td>
                    <td>{typeof r === 'object' ? (r.years.join(', ') || '—') : ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </GridItem>
      <GridItem small={4} medium={8} large={12}>
        <div className="actions" style={{ justifyContent: 'flex-start' }}>
          <Button onClick={() => download('telecharger-tuiles.bat', batScript(chosen, name))} disabled={!nFiles}>
            Script de téléchargement Windows ({nFiles} fichier{nFiles > 1 ? 's' : ''})
          </Button>
          <Button variant="outline" disabled={!nFiles} onClick={async () => { await navigator.clipboard.writeText(urlList(chosen)); setCopied(true) }}>
            {copied ? 'Liens copiés' : 'Copier les liens'}
          </Button>
          <Button variant="outline" disabled={!nFiles} onClick={() => download('liens-tuiles.txt', urlList(chosen))}>Liste .txt</Button>
        </div>
        <Typography variant="caption" className="muted" style={{ display: 'block', marginTop: 'var(--al-space-3)' }}>
          Le script .bat se lance d'un double-clic sous Windows 10 ou 11 : il range chaque produit dans son dossier, à côté du script.
          Le tableau complet de swissTLM3D et des millésimes nationaux reste sur <a href="https://data.geo.admin.ch/browser/index.html" target="_blank" rel="noreferrer">data.geo.admin.ch</a>.
        </Typography>
      </GridItem>
    </Grid>
  )
}
