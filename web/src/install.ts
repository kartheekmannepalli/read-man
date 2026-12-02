// Captures Chrome/Edge's install prompt early (it can fire before any screen mounts)
// so Preferences can offer an "Install app" button.
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferred = e as BeforeInstallPromptEvent;
  notify();
});
addEventListener('appinstalled', () => {
  deferred = null;
  notify();
});

export type InstallState = 'installed' | 'available' | 'ios' | 'manual';

function current(): InstallState {
  const standalone =
    matchMedia('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  if (standalone) return 'installed';
  if (deferred) return 'available';
  if (/iPhone|iPad|iPod/.test(navigator.userAgent)) return 'ios';
  return 'manual';
}

export function useInstall(): { state: InstallState; install: () => Promise<void> } {
  const [state, setState] = useState<InstallState>(current);
  useEffect(() => {
    const l = () => setState(current());
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  return {
    state,
    install: async () => {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      notify();
    },
  };
}
