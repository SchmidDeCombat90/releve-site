import { Skeleton, Typography } from 'alpina-ui'
import type { Group } from '../lib/fiche'

export function Fiche({ title, fiche }: { title: string; fiche: { groups: Group[] } | 'loading' | null }) {
  return (
    <section aria-labelledby="fiche-title" className="fiche">
      <Typography variant="caption">Fiche du site · {new Date().toLocaleDateString('fr-CH')}</Typography>
      <Typography as="h1" variant="heading" id="fiche-title">{title}</Typography>
      {fiche === null ? (
        <Typography className="muted">Cherche une adresse, ou choisis un mode puis clique sur la carte. La fiche se remplit toute seule.</Typography>
      ) : fiche === 'loading' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--al-space-3)' }} aria-busy="true">
          {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} variant="text" />)}
        </div>
      ) : (
        fiche.groups.map((g) => (
          <div key={g.id} className="group">
            <Typography as="h2" variant="label">{g.title}</Typography>
            <dl>
              {g.items.map((it) => (
                <div key={it.label}>
                  <dt>{it.label}</dt>
                  <dd>
                    {it.href ? <a href={it.href} target="_blank" rel="noreferrer">{it.value}</a> : it.value}
                    {it.note ? <small>{it.note}</small> : null}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))
      )}
    </section>
  )
}
