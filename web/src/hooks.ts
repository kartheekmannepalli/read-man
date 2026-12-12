import { useEffect, useRef, useState } from 'react';

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

export type Async<T> = { status: 'loading' } | { status: 'ok'; value: T } | { status: 'error'; error: Error };

/** Runs fn whenever deps change; stale results are dropped. */
export function useAsync<T>(fn: (signal: AbortSignal) => Promise<T>, deps: unknown[]): Async<T> {
  const [state, setState] = useState<Async<T>>({ status: 'loading' });
  useEffect(() => {
    const ctl = new AbortController();
    setState({ status: 'loading' });
    fn(ctl.signal).then(
      (value) => !ctl.signal.aborted && setState({ status: 'ok', value }),
      (error: Error) => !ctl.signal.aborted && setState({ status: 'error', error }),
    );
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** Calls onVisible whenever the sentinel is on screen, including right after (re)attaching. */
export function useInfiniteScroll(onVisible: () => void, enabled: boolean, resetKey: unknown) {
  const ref = useRef<HTMLDivElement | null>(null);
  const cb = useRef(onVisible);
  cb.current = onVisible;
  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const io = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && cb.current(), { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [enabled, resetKey]);
  return ref;
}

export function useMediaQuery(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const on = () => setM(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [q]);
  return m;
}

/** Pending "drop the overlay's history entry" calls, so a quick remount (React dev double-mount) keeps it instead. */
const pendingBack = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Makes an overlay a history entry while it is open, so Android's back button (and browser back)
 * closes it. `key` names it in history.state; a reload never reopens it.
 */
export function useBackToClose(key: string, open: boolean, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!pendingBack.has(key) && history.state?.[key]) history.replaceState({ ...history.state, [key]: undefined }, '');
  }, [key]);
  useEffect(() => {
    if (!open) return;
    const pending = pendingBack.get(key);
    if (pending !== undefined) {
      clearTimeout(pending);
      pendingBack.delete(key);
    } else {
      history.pushState({ ...history.state, [key]: true }, '');
    }
    let popped = false;
    const on = (e: PopStateEvent) => {
      if (e.state?.[key]) return;
      popped = true;
      close.current();
    };
    window.addEventListener('popstate', on);
    return () => {
      window.removeEventListener('popstate', on);
      // Closed from inside (X, Escape, Done): drop our entry so Back doesn't need an extra press.
      if (popped) return;
      pendingBack.set(
        key,
        setTimeout(() => {
          pendingBack.delete(key);
          if (history.state?.[key]) history.back();
        }, 0),
      );
    };
  }, [key, open]);
}
