import { useState } from 'react';
import type { User } from 'firebase/auth';
import { signOut } from '../firebase';

/** Shown when the signed-in account isn't the owner (rules deny reads). */
export function Locked({ user }: { user: User }) {
  const [copied, setCopied] = useState(false);
  return (
    <main className="app">
      <div className="center-screen">
        <h1 className="wordmark">This app is private</h1>
        <p className="muted">
          {user.email ?? 'This account'} isn’t the owner. If this is your account and you’re setting up the app, this is
          your user ID:
        </p>
        <div className="code">{user.uid}</div>
        <button
          className="btn block"
          onClick={async () => {
            await navigator.clipboard.writeText(user.uid);
            setCopied(true);
          }}
        >
          {copied ? 'Copied' : 'Copy user ID'}
        </button>
        <p className="muted">
          Then run <code>npm run configure -- --owner {'<id>'}</code> and deploy rules and functions (see README).
        </p>
        <button className="btn-text" onClick={() => signOut()}>
          Sign out
        </button>
      </div>
    </main>
  );
}
