import { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { firebase } from '../firebase';

const bookmarklet = (origin: string) =>
  `javascript:(()=>{window.open('${origin}/share?url='+encodeURIComponent(location.href),'morningread','width=420,height=560')})()`;

/** Preferences section: share target, iOS Shortcut token and Mac bookmarklet. */
export function SaveFromAnywhere() {
  const [token, setToken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const endpoint = `${location.origin}/api/save`;

  async function makeToken() {
    if (token === null && !confirm('Make a new Shortcut token? Any older token stops working.')) return;
    setBusy(true);
    setErr(null);
    try {
      const { functions } = await firebase();
      const r = await httpsCallable<void, { token: string }>(functions, 'createShortcutToken')();
      setToken(r.data.token);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function copy(label: string, text: string) {
    await navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(null), 1500);
  }

  return (
    <section className="field">
      <h2 className="field-label">Save from other apps</h2>
      <p className="field-hint">
        <strong>Android:</strong> install Morning Read to your home screen, then use Share → Morning Read in any app.
      </p>

      <p className="field-hint">
        <strong>iPhone:</strong> make a token, then build the “Save to Morning Read” Shortcut (steps below). The token is
        shown once.
      </p>
      <button className="btn" onClick={makeToken} disabled={busy}>
        {busy ? 'Making token…' : token ? 'Make another token' : 'Make Shortcut token'}
      </button>
      {err && <p className="error">{err}</p>}
      {token && (
        <>
          <div className="code" style={{ marginTop: 12 }}>{token}</div>
          <button className="btn-text" onClick={() => copy('token', token)}>
            {copied === 'token' ? 'Copied' : 'Copy token'}
          </button>
        </>
      )}
      <details className="howto">
        <summary>Shortcut steps</summary>
        <ol>
          <li>Open Shortcuts, tap +, name it “Save to Morning Read”.</li>
          <li>Tap the (i) button and turn on <em>Show in Share Sheet</em>; set it to receive URLs and Safari web pages.</li>
          <li>
            Add <em>Get Contents of URL</em>. URL: <code>{endpoint}</code>. Method: POST. Headers: <code>Authorization</code> ={' '}
            <code>Bearer &lt;your token&gt;</code>. Request body: JSON, key <code>url</code> = <em>Shortcut Input</em>.
          </li>
          <li>Optionally add <em>Show Notification</em> “Saved”.</li>
        </ol>
      </details>

      <p className="field-hint" style={{ marginTop: 20 }}>
        <strong>Mac:</strong> drag this to your bookmarks bar, then click it on any article.
      </p>
      <div className="bookmarklet-row">
        {/* React blocks javascript: hrefs, so set it after mount. */}
        <a
          className="btn"
          ref={(el) => el?.setAttribute('href', bookmarklet(location.origin))}
          onClick={(e) => e.preventDefault()}
        >
          + Morning Read
        </a>
        <button className="btn-text" onClick={() => copy('bm', bookmarklet(location.origin))}>
          {copied === 'bm' ? 'Copied' : 'Copy code'}
        </button>
      </div>
    </section>
  );
}
