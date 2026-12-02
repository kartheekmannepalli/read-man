import { useState } from 'react';
import { signInWithGoogle } from '../firebase';
import { GoogleIcon } from '../components/Icons';

export function SignIn() {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <main className="app">
      <div className="center-screen">
        <p className="eyebrow">Good morning</p>
        <h1 className="wordmark">Morning Read</h1>
        <p className="muted">A short, balanced edition of the news, every morning.</p>
        <button
          className="btn primary block"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setErr(null);
            try {
              await signInWithGoogle();
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <GoogleIcon /> Continue with Google
        </button>
        {err && <p className="error">{err}</p>}
      </div>
    </main>
  );
}
