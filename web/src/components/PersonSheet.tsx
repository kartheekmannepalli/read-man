// An actor's or director's page: who they are and everything they've worked on.
import { useMemo, useState } from 'react';
import { api, img } from '../api';
import { useAsync } from '../hooks';
import { titleKey, type Credit, type PersonSummary } from '../types';
import { CardSkeleton, MovieCard } from './MovieCard';
import { ExternalIcon } from './Icons';
import { SheetButtons, useSheetKeys, type SheetNav } from './MovieSheet';

type Sort = 'popular' | 'newest';
type Kind = 'all' | 'movie' | 'tv';

const dateFmt = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const fmtDate = (iso: string) => dateFmt.format(new Date(`${iso}T12:00:00`));

function age(birthday: string, until: string | null): number {
  const b = new Date(`${birthday}T12:00:00`);
  const e = until ? new Date(`${until}T12:00:00`) : new Date();
  return e.getFullYear() - b.getFullYear() - (e < new Date(e.getFullYear(), b.getMonth(), b.getDate()) ? 1 : 0);
}

const roleNote = (c: Credit) => c.roles.slice(0, 2).join(' · ') || undefined;

export function PersonSheet({ person, onBack, onClose, canGoBack }: { person: Pick<PersonSummary, 'id' | 'name' | 'profile'> } & SheetNav) {
  useSheetKeys(onBack);
  const res = useAsync(() => api.person(person.id), [person.id]);
  const p = res.status === 'ok' ? res.value : null;
  const [dept, setDept] = useState<string>('all');
  const [kind, setKind] = useState<Kind>('all');
  const [sort, setSort] = useState<Sort>('popular');
  const [bioOpen, setBioOpen] = useState(false);

  // Their main departments, most credits first, so a director's page leads with Directing.
  const departments = useMemo(() => {
    const n = new Map<string, number>();
    for (const c of p?.credits ?? []) for (const d of c.departments) n.set(d, (n.get(d) ?? 0) + 1);
    const known = p?.department;
    return [...n.entries()].sort((a, b) => Number(b[0] === known) - Number(a[0] === known) || b[1] - a[1]).map(([d]) => d).slice(0, 4);
  }, [p]);
  const kinds = useMemo(() => new Set((p?.credits ?? []).map((c) => c.media)), [p]);

  const shown = useMemo(() => {
    const list = (p?.credits ?? []).filter((c) => (dept === 'all' || c.departments.includes(dept)) && (kind === 'all' || c.media === kind));
    // Unreleased titles go last when sorting by date, newest released first.
    return sort === 'newest' ? [...list].sort((a, b) => (b.releaseDate ?? '0').localeCompare(a.releaseDate ?? '0')) : list;
  }, [p, dept, kind, sort]);

  const photo = img(p?.profile ?? person.profile, 'w342');
  const born = p?.birthday ? `Born ${fmtDate(p.birthday)}${p.deathday ? '' : ` (age ${age(p.birthday, null)})`}` : null;
  const died = p?.deathday && p.birthday ? `Died ${fmtDate(p.deathday)} (age ${age(p.birthday, p.deathday)})` : null;

  return (
    <div className="sheet-layer" onClick={onClose}>
      <div className="sheet person-sheet" role="dialog" aria-modal="true" aria-label={person.name} onClick={(e) => e.stopPropagation()}>
        <SheetButtons onBack={onBack} onClose={onClose} canGoBack={canGoBack} />
        <div className="sheet-body">
          <header className="person-head">
            <div className="person-photo">{photo ? <img src={photo} alt="" /> : <span>{person.name[0]}</span>}</div>
            <div>
              <h1>{p?.name ?? person.name}</h1>
              <p className="facts">
                {[p?.department === 'Acting' ? 'Actor' : p?.department, p ? `${p.credits.length} title${p.credits.length === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')}
              </p>
              {(born || died || p?.placeOfBirth) && (
                <p className="muted small">{[died ?? born, p?.placeOfBirth].filter(Boolean).join(' · ')}</p>
              )}
              <p className="credit">
                {p?.imdbId && (
                  <a href={`https://www.imdb.com/name/${p.imdbId}/`} target="_blank" rel="noreferrer">
                    IMDb <ExternalIcon size={12} />
                  </a>
                )}
                <a href={`https://www.themoviedb.org/person/${person.id}`} target="_blank" rel="noreferrer">
                  TMDB <ExternalIcon size={12} />
                </a>
              </p>
            </div>
          </header>

          {p?.biography && (
            <div className="person-bio-wrap">
              <p className={`person-bio${bioOpen ? ' is-open' : ''}`}>{p.biography}</p>
              {!bioOpen && p.biography.length > 280 && (
                <button className="link" onClick={() => setBioOpen(true)}>
                  Read more
                </button>
              )}
            </div>
          )}

          {res.status === 'error' && <p className="error-note">{res.error.message}</p>}

          {p && p.credits.length > 0 && (
            <div className="person-filters">
              <div className="chips">
                {['all', ...departments].map((d) => (
                  <button key={d} className={`chip${dept === d ? ' is-on' : ''}`} onClick={() => setDept(d)}>
                    {d === 'all' ? 'All roles' : d}
                  </button>
                ))}
                {kinds.size > 1 && <span className="chip-sep" />}
                {kinds.size > 1 &&
                  (['all', 'movie', 'tv'] as const).map((k) => (
                    <button key={k} className={`chip${kind === k ? ' is-on' : ''}`} onClick={() => setKind(k)}>
                      {k === 'all' ? 'Both' : k === 'movie' ? 'Movies' : 'Series'}
                    </button>
                  ))}
              </div>
              <select className="select" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
                <option value="popular">Best known</option>
                <option value="newest">Newest</option>
              </select>
            </div>
          )}

          <div className="grid person-grid">
            {res.status === 'loading'
              ? Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />)
              : shown.map((c) => <MovieCard key={titleKey(c)} movie={c} note={roleNote(c)} />)}
          </div>
          {p && shown.length === 0 && <p className="muted">Nothing here with these filters.</p>}
        </div>
      </div>
    </div>
  );
}
