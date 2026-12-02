import { LEANINGS, TOPICS, type ChallengeCount, type Leaning, type PicksPerDay, type Prefs, type Topic } from '@shared';

type Set = <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;

export function LeaningField({ prefs, set }: { prefs: Prefs; set: Set }) {
  return (
    <section className="field">
      <h2 className="field-label" id="lean-label">Your political leaning</h2>
      <p className="field-hint">Used only to choose your “Outside your bubble” picks. It never filters your main edition.</p>
      <div className="options stack" role="radiogroup" aria-labelledby="lean-label">
        {LEANINGS.map((l: Leaning) => (
          <button key={l} role="radio" className="opt" aria-checked={prefs.leaning === l} onClick={() => set('leaning', l)}>
            {l}
          </button>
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
        <h2 className="field-label" id="ppd-label">Picks per day</h2>
        <p className="field-hint">How many articles in your main edition.</p>
        <div className="segmented" role="radiogroup" aria-labelledby="ppd-label">
          {([3, 5, 7] as PicksPerDay[]).map((n) => (
            <button key={n} role="radio" className="opt" aria-checked={prefs.picksPerDay === n} onClick={() => set('picksPerDay', n)}>
              {n}
            </button>
          ))}
        </div>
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
