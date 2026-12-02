import { useInstall } from '../install';

const HINT = {
  available: 'Opens in its own window or on your home screen, works offline, and starts from your dock, taskbar or launcher.',
  ios: 'In Safari, tap Share, then Add to Home Screen.',
  manual: 'In Chrome or Edge, use the install icon in the address bar, or the menu: Cast, save and share → Install page as app. On Android: menu → Add to Home screen.',
} as const;

export function InstallApp() {
  const { state, install } = useInstall();
  if (state === 'installed') return null;
  return (
    <section className="field">
      <h2 className="field-label">Install the app</h2>
      <p className="field-hint">{HINT[state]}</p>
      {state === 'available' && (
        <button className="btn" onClick={() => install()}>
          Install Morning Read
        </button>
      )}
    </section>
  );
}
