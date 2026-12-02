import { useEffect, useState } from 'react';
import { disablePush, enablePush, pushState, type PushState } from '../push';

const HINT: Record<PushState, string> = {
  unsupported: 'This browser can’t show notifications.',
  'not-configured': 'Notifications aren’t set up for this app yet (needs the Web Push key; see README).',
  'needs-install': 'On iPhone, add Morning Read to your Home Screen first (Share → Add to Home Screen), then turn this on there.',
  blocked: 'Notifications are blocked for this site. Allow them in your browser or system settings.',
  off: 'Get a notification on this device when your edition is ready, at your delivery time.',
  on: 'You’ll get a notification on this device when your edition is ready.',
};

export function PushToggle({ uid, deliverAt }: { uid: string; deliverAt: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    pushState().then(setState);
  }, []);
  if (!state) return null;
  const canToggle = state === 'on' || state === 'off';

  async function toggle() {
    setBusy(true);
    setErr(null);
    try {
      if (state === 'on') await disablePush(uid);
      else await enablePush(uid);
      setState(await pushState());
    } catch (e) {
      setErr((e as Error).message);
      setState(await pushState());
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="field">
      <h2 className="field-label">Morning notification</h2>
      <p className="field-hint">
        {HINT[state]} {state === 'on' && `Set for ${deliverAt} PT.`}
      </p>
      {canToggle && (
        <button className={`btn${state === 'on' ? '' : ' primary'}`} onClick={toggle} disabled={busy}>
          {busy ? 'One moment…' : state === 'on' ? 'Turn off on this device' : 'Turn on notifications'}
        </button>
      )}
      {err && <p className="error">{err}</p>}
    </section>
  );
}
