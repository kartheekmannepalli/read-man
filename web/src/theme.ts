import { useEffect } from 'react';
import type { Theme } from '@shared';

/** Applies the theme to <html data-theme> and remembers it locally to avoid a flash on next load. */
export function useApplyTheme(theme: Theme | undefined) {
  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    if (theme === 'system') delete root.dataset.theme;
    else root.dataset.theme = theme;
    try {
      localStorage.setItem('mr-theme', theme);
    } catch {
      /* private mode */
    }
  }, [theme]);
}
