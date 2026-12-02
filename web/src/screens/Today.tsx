import { useState } from 'react';
import { editionDate, type Article } from '@shared';
import { buildEditionNow } from '../firebase';
import { markRead, saveArticle, unsaveArticle } from '../data';
import { useLatestEdition, useReadIds, useStreak } from '../hooks';
import { FlameIcon } from '../components/Icons';

const DAILY_GOAL = 3;
import { useSavedState } from '../saved-context';
import { ArticleCard } from '../components/ArticleCard';

const dateFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

function greeting(d = new Date()): string {
  const h = d.getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export function Today({ uid, onOpen }: { uid: string; onOpen: (id: string) => void }) {
  const edition = useLatestEdition(uid);
  const { saved } = useSavedState();
  const savedList = saved.status === 'ready' ? saved.data : [];
  const savedIds = new Set(savedList.map((s) => s.id));
  const readyIds = new Set(savedList.filter((s) => s.status === 'ready').map((s) => s.id));
  const streak = useStreak(uid, editionDate());
  const readIds = useReadIds(uid);
  const [building, setBuilding] = useState(false);
  const [buildMsg, setBuildMsg] = useState<string | null>(null);

  async function toggleSave(a: Article, save: boolean) {
    if (save) await saveArticle(uid, a);
    else await unsaveArticle(uid, a.id);
  }

  async function toggleRead(a: Article, read: boolean) {
    await markRead(uid, a.id, read, { saved: savedIds.has(a.id) });
  }

  async function build() {
    setBuilding(true);
    setBuildMsg(null);
    try {
      const r = await buildEditionNow();
      if (!r.picks) setBuildMsg(`Checked ${r.feeds} sources but found nothing fresh. Try again later.`);
    } catch (e) {
      setBuildMsg((e as Error).message || 'Something went wrong.');
    } finally {
      setBuilding(false);
    }
  }

  const ed = edition.status === 'ready' ? edition.data : null;
  const editionDay = ed ? new Date(`${ed.edition.date}T12:00:00`) : new Date();

  return (
    <main className="app wide">
      <header className="screen-header">
        <p className="eyebrow">{dateFmt.format(editionDay)}</p>
        <h1 className="screen-title">{greeting()}</h1>
        <div className="habit" aria-label={`${streak.todayCount} of ${DAILY_GOAL} reads today, ${streak.current}-day streak`}>
          <div className="goal">
            <div className="goal-dots" aria-hidden="true">
              {Array.from({ length: DAILY_GOAL }, (_, i) => (
                <span key={i} className={i < streak.todayCount ? 'on' : ''} />
              ))}
            </div>
            <span>
              {streak.todayCount >= DAILY_GOAL ? 'Daily goal done' : `${streak.todayCount} of ${DAILY_GOAL} read today`}
            </span>
          </div>
          {streak.current > 0 && (
            <span className="streak">
              <FlameIcon /> {streak.current}-day streak
            </span>
          )}
        </div>
        {ed && ed.picks.length > 0 && (
          <p className="lede">
            {ed.picks.length} picks for today{ed.challenge.length ? `, plus ${ed.challenge.length} from outside your bubble` : ''}.
          </p>
        )}
      </header>

      {edition.status === 'loading' && (
        <div className="cards" aria-busy="true" aria-label="Loading today’s edition">
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      )}

      {edition.status === 'error' && <p className="error">Couldn’t load your edition: {edition.error.message}</p>}

      {edition.status === 'ready' && !ed && (
        <div className="empty">
          <h2>Your first edition is on its way</h2>
          <p>A fresh edition is built every morning at 5:30 AM Pacific. Want one right now?</p>
          <button className="btn primary" onClick={build} disabled={building}>
            {building ? 'Reading the news…' : 'Build today’s edition'}
          </button>
          {buildMsg && <p className="error" style={{ marginTop: 12 }}>{buildMsg}</p>}
        </div>
      )}

      {ed && (
        <>
          <div className="region-grid">
          {groupByRegion(ed.picks).map((g) => (
            <section key={g.label}>
              <div className="section-label">
                <span>{g.label}</span>
              </div>
              <div className="cards">
                {g.items.map((a) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    why={ed.edition.why?.[a.id]}
                    saved={savedIds.has(a.id)}
                    onOpen={readyIds.has(a.id) ? () => onOpen(a.id) : undefined}
                    onToggleSave={toggleSave}
                    read={readIds.has(a.id)}
                    onToggleRead={toggleRead}
                  />
                ))}
              </div>
            </section>
          ))}
          </div>

          {ed.challenge.length > 0 && (
            <>
              <div className="section-label">
                <span>Outside your bubble</span>
                <small>From the other side</small>
              </div>
              <div className="cards">
                {ed.challenge.map((a) => (
                  <ArticleCard
                    key={a.id}
                    article={a}
                    challenge
                    why={ed.edition.why?.[a.id]}
                    saved={savedIds.has(a.id)}
                    onOpen={readyIds.has(a.id) ? () => onOpen(a.id) : undefined}
                    onToggleSave={toggleSave}
                    read={readIds.has(a.id)}
                    onToggleRead={toggleRead}
                  />
                ))}
              </div>
            </>
          )}

          <div style={{ textAlign: 'center', marginTop: 24 }}>
            <button className="btn-text" onClick={build} disabled={building}>
              {building ? 'Rebuilding…' : 'Rebuild today’s edition'}
            </button>
            {buildMsg && <p className="error">{buildMsg}</p>}
          </div>
        </>
      )}
    </main>
  );
}

const REGION_LABEL: Record<string, string> = { US: 'US', India: 'India', World: 'World' };

/** Older editions (no region on articles) stay one "Today's picks" list. */
function groupByRegion<T extends { region?: string }>(picks: T[]): { label: string; items: T[] }[] {
  if (!picks.some((a) => a.region)) return [{ label: 'Today’s picks', items: picks }];
  const order = ['US', 'India', 'World'];
  const groups = new Map<string, T[]>();
  for (const a of picks) {
    const k = a.region && order.includes(a.region) ? a.region : 'World';
    groups.set(k, [...(groups.get(k) ?? []), a]);
  }
  return order.filter((k) => groups.has(k)).map((k) => ({ label: REGION_LABEL[k], items: groups.get(k)! }));
}
