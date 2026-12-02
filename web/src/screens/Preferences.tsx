import type { User } from 'firebase/auth';
import type { Prefs, Theme } from '@shared';
import { savePrefs } from '../data';
import { signOut } from '../firebase';
import { SaveFromAnywhere } from '../components/SaveFromAnywhere';
import { PushToggle } from '../components/PushToggle';
import { InstallApp } from '../components/InstallApp';
import { DeliveryFields, LeaningField, RegionsField, TopicsField } from '../components/PrefsFields';

export function Preferences({ user, prefs }: { user: User; prefs: Prefs }) {
  // Changes save immediately; the Firestore listener feeds them back in.
  const set = <K extends keyof Prefs>(k: K, v: Prefs[K]) => {
    savePrefs(user.uid, { [k]: v } as Partial<Prefs>).catch((e) => alert(`Couldn’t save: ${(e as Error).message}`));
  };
  return (
    <main className="app form">
      <header className="screen-header">
        <p className="eyebrow">Settings</p>
        <h1 className="screen-title">Preferences</h1>
        <p className="lede">Changes apply from tomorrow’s edition, or rebuild today’s from the Today tab.</p>
      </header>

      <section className="field">
        <h2 className="field-label" id="theme-label">Appearance</h2>
        <p className="field-hint">System follows your device’s light or dark setting.</p>
        <div className="segmented" role="radiogroup" aria-labelledby="theme-label">
          {(['system', 'light', 'dark'] as Theme[]).map((t) => (
            <button key={t} role="radio" className="opt" aria-checked={prefs.theme === t} onClick={() => set('theme', t)}>
              {t[0].toUpperCase() + t.slice(1)}
            </button>
          ))}
        </div>
      </section>

      <PushToggle uid={user.uid} deliverAt={prefs.deliverAt} />

      <RegionsField prefs={prefs} set={set} />
      <TopicsField prefs={prefs} set={set} />
      <DeliveryFields prefs={prefs} set={set} />
      <LeaningField prefs={prefs} set={set} />

      <InstallApp />
      <SaveFromAnywhere />

      <section className="field">
        <h2 className="field-label">Account</h2>
        <p className="field-hint">Signed in as {user.email}</p>
        <button className="btn" onClick={() => signOut()}>
          Sign out
        </button>
      </section>
    </main>
  );
}
