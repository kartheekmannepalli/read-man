import { useState } from 'react';
import { DEFAULT_PREFS, type Prefs } from '@shared';
import { savePrefs } from '../data';
import { DeliveryFields, LeaningField, RegionsField, TopicsField } from '../components/PrefsFields';

const STEPS = ['Leaning', 'Topics', 'Your edition'] as const;

export function Onboarding({ uid, initial }: { uid: string; initial: Prefs }) {
  const [step, setStep] = useState(0);
  const [prefs, setPrefs] = useState<Prefs>({ ...DEFAULT_PREFS, ...initial });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => setPrefs((p) => ({ ...p, [k]: v }));
  const last = step === STEPS.length - 1;

  async function next() {
    if (!last) return setStep(step + 1);
    setBusy(true);
    setErr(null);
    try {
      await savePrefs(uid, prefs, { onboard: true });
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="app form">
      <header className="screen-header">
        <p className="eyebrow">
          Step {step + 1} of {STEPS.length}
        </p>
        <h1 className="screen-title">
          {step === 0 && 'Set up your morning read'}
          {step === 1 && 'What do you like to read about?'}
          {step === 2 && 'Shape your edition'}
        </h1>
        <div className="steps" aria-hidden="true">
          {STEPS.map((s, i) => (
            <span key={s} className={i <= step ? 'on' : ''} />
          ))}
        </div>
      </header>

      {step === 0 && <LeaningField prefs={prefs} set={set} />}
      {step === 1 && (
        <>
          <RegionsField prefs={prefs} set={set} />
          <TopicsField prefs={prefs} set={set} />
        </>
      )}
      {step === 2 && <DeliveryFields prefs={prefs} set={set} />}

      {err && <p className="error">{err}</p>}
      <div className="footer-actions">
        {step > 0 && (
          <button className="btn" onClick={() => setStep(step - 1)}>
            Back
          </button>
        )}
        <button className="btn primary" onClick={next} disabled={busy}>
          {last ? 'Start reading' : 'Continue'}
        </button>
      </div>
    </main>
  );
}
