// Opening "Read on site" articles without leaving Read Man.
import { canFrame } from './data';

const PENDING_KEY = 'readman:onsite';

export const isStandalone = () =>
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;

/** The article opened in the app's browser view, to ask "finished?" on return. */
export function takePendingFinish(): string | null {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    if (!raw) return null;
    const { id, at } = JSON.parse(raw) as { id: string; at: number };
    return Date.now() - at < 6 * 3_600_000 ? id : null;
  } catch {
    return null;
  }
}

/**
 * Decide how to show an article that has to be read on its own site:
 * - "viewer": the site allows embedding, so show it in Read Man's viewer sheet.
 * - Installed app (Android/TWA, iPhone home screen, desktop app): navigate in place. The
 *   OS opens it in the app's own browser view (Custom Tab / Safari view / app window)
 *   with a close button back to Read Man, using your own sign-ins and meter.
 * - Plain browser tab: a new tab.
 */
export async function openOnSite(id: string, url: string, showViewer: () => void): Promise<void> {
  if (await canFrame(url)) return showViewer();
  if (isStandalone()) {
    try {
      localStorage.setItem(PENDING_KEY, JSON.stringify({ id, at: Date.now() }));
    } catch {}
    location.assign(url);
    return;
  }
  window.open(url, '_blank', 'noopener');
}
