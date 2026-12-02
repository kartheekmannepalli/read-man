import { DEFAULT_PREFS, LEANINGS, REGIONS, TOPICS, totalPicks, type ChallengeCount, type Leaning, type Prefs, type Region, type Topic } from '@shared';

type Set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;

function LeaningGroup({ id, label, value, onPick }: { id: string; label: string; value: Leaning; onPick: (l: Leaning) => void }) {
  return (
    <>
      <h3 className="field-sub" id={id}>{label}</h3>
      <div className="options stack" role="radiogroup" aria-labelledby={id}>
        {LEANINGS.map((l: Leaning) => (
          <button key={l} role="radio" className="opt" aria-checked={value === l} onClick={() => onPick(l)}>
            {l}
          </button>
        ))}
      </div>
    </>
  );
}

export function LeaningField({ prefs, set }: { prefs: Prefs; set: Set }) {
  const india = (prefs.regions ?? DEFAULT_PREFS.regions!).India > 0;
  return (
    <section className="field">
      <h2 className="field-label">Your political leaning</h2>
      <p className="field-hint">Used only to choose your “Outside your bubble” picks. It never filters your main edition.</p>
      <LeaningGroup id="lean-us" label={india ? 'US politics' : 'Politics'} value={prefs.leaning} onPick={(l) => set('leaning', l)} />
      {india && (
        <LeaningGroup
          id="lean-in"
          label="Indian politics"
          value={prefs.leaningIndia ?? 'Center'}
          onPick={(l) => set('leaningIndia', l)}
        />
      )}
    </section>
  );
}

const REGION_LABEL: Record<Region, string> = { US: 'US', India: 'India', World: 'World' };
const MAX_PER_REGION = 5;

/** Picks per day, split by region. Replaces the single picks-per-day choice. */
export function RegionsField({ prefs, set }: { prefs: Prefs; set: Set }) {
  const mix = prefs.regions ?? DEFAULT_PREFS.regions!;
  const total = totalPicks(mix);
  const change = (r: Region, d: number) => {
    const next = { ...mix, [r]: Math.max(0, Math.min(MAX_PER_REGION, mix[r] + d)) };
    if (totalPicks(next) < 1) return;
    set('regions', next);
    set('picksPerDay', totalPicks(next));
  };
  return (
    <section className="field">
      <h2 className="field-label">Your daily mix</h2>
      <p className="field-hint">
        {total} {total === 1 ? 'pick' : 'picks'} a day. If a region is quiet, the edition tops up from the others.
      </p>
      <div className="stepper-list">
        {REGIONS.map((r) => (
          <div className="stepper" key={r}>
            <span className="stepper-label" id={`reg-${r}`}>{REGION_LABEL[r]}</span>
            <div className="stepper-ctrl" role="group" aria-labelledby={`reg-${r}`}>
              <button className="tool" aria-label={`Fewer ${r} picks`} disabled={mix[r] === 0 || total === 1} onClick={() => change(r, -1)}>
                −
              </button>
              <span className="stepper-value" aria-live="polite">{mix[r]}</span>
              <button className="tool" aria-label={`More ${r} picks`} disabled={mix[r] === MAX_PER_REGION} onClick={() => change(r, 1)}>
                +
              </button>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export function TopicsField({ prefs, set }: { prefs: Prefs; set: Set }) {
  const toggle = (t: Topic) => {
    const has = prefs.topics.includes(t);
    if (has && prefs.topics.length === 1) return; // keep at least one
    set('topics', has ? prefs.topics.filter((x) => x !== t) : [...prefs.topics, t]);
  };
  return (
    <section className="field">
      <h2 className="field-label">Topics</h2>
      <p className="field-hint">Pick as many as you like. Your edition leans toward these.</p>
      <div className="options">
        {TOPICS.map((t) => (
          <button key={t} className="opt" aria-pressed={prefs.topics.includes(t)} onClick={() => toggle(t)}>
            {t}
          </button>
        ))}
      </div>
    </section>
  );
}

export function DeliveryFields({ prefs, set }: { prefs: Prefs; set: Set }) {
  return (
    <>
      <section className="field">
        <h2 className="field-label">
          <label htmlFor="deliver">Delivery time</label>
        </h2>
        <p className="field-hint">Pacific time. Your edition is ready by 5:45 AM; the reminder comes at this time.</p>
        <input
          id="deliver"
          className="time-input"
          type="time"
          value={prefs.deliverAt}
          onChange={(e) => e.target.value && set('deliverAt', e.target.value)}
        />
      </section>
      <section className="field">
        <h2 className="field-label" id="ch-label">Challenge my view</h2>
        <p className="field-hint">Extra well-argued pieces from the other side, marked “Outside your bubble”.</p>
        <div className="segmented" role="radiogroup" aria-labelledby="ch-label">
          {([0, 1, 2] as ChallengeCount[]).map((n) => (
            <button key={n} role="radio" className="opt" aria-checked={prefs.challenge === n} onClick={() => set('challenge', n)}>
              {n === 0 ? 'Off' : `${n} a day`}
            </button>
          ))}
        </div>
      </section>
    </>
  );
}
