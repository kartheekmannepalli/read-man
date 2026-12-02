import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
const RATES = [1, 1.25, 1.5, 0.85];
const BLOCKS = 'p, h1, h2, h3, h4, li, blockquote, figcaption';

/**
 * Read the article aloud, one block (paragraph, heading, list item) at a time,
 * starting from the first block on screen. Speaking block by block avoids Chrome
 * cutting off long utterances, lets us follow along with a highlight, and makes
 * pause/resume reliable on Android (pause = stop at this block, resume = restart it).
 */
export function useSpeech(root: RefObject<HTMLElement | null>, lang = '') {
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [rate, setRate] = useState(1);
  const idx = useRef(0);
  const blocks = useRef<HTMLElement[]>([]);
  const token = useRef(0);
  const rateRef = useRef(rate);
  rateRef.current = rate;

  const clearMark = () => blocks.current.forEach((b) => b.classList.remove('speaking'));

  const speakFrom = useCallback(
    (i: number) => {
      const my = ++token.current;
      speechSynthesis.cancel();
      clearMark();
      const list = blocks.current;
      if (i >= list.length) {
        setState('idle');
        idx.current = 0;
        return;
      }
      idx.current = i;
      const el = list[i];
      el.classList.add('speaking');
      const r = el.getBoundingClientRect();
      if (r.top < 64 || r.bottom > innerHeight) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      const u = new SpeechSynthesisUtterance((el.textContent || '').replace(/\s+/g, ' ').trim());
      if (lang) u.lang = lang;
      u.rate = rateRef.current;
      u.onend = () => {
        if (my === token.current) speakFrom(i + 1);
      };
      u.onerror = (e) => {
        if (my !== token.current) return;
        if (e.error === 'interrupted' || e.error === 'canceled') return;
        speakFrom(i + 1);
      };
      setState('playing');
      speechSynthesis.speak(u);
    },
    [lang],
  );

  const play = useCallback(() => {
    const el = root.current;
    if (!el) return;
    if (state === 'paused') return speakFrom(idx.current);
    const all = [...el.querySelectorAll<HTMLElement>(BLOCKS)].filter(
      (b) => b.textContent?.trim() && !b.parentElement?.closest(BLOCKS),
    );
    blocks.current = all;
    const first = all.findIndex((b) => b.getBoundingClientRect().bottom > 80);
    speakFrom(Math.max(0, first));
  }, [root, state, speakFrom]);

  const pause = useCallback(() => {
    token.current++;
    speechSynthesis.cancel();
    setState('paused');
  }, []);

  const stop = useCallback(() => {
    token.current++;
    speechSynthesis.cancel();
    clearMark();
    idx.current = 0;
    setState('idle');
  }, []);

  const cycleRate = useCallback(() => {
    const next = RATES[(RATES.indexOf(rateRef.current) + 1) % RATES.length];
    setRate(next);
    rateRef.current = next;
    if (state === 'playing') speakFrom(idx.current);
  }, [state, speakFrom]);

  // Stop talking when the reader closes.
  useEffect(
    () => () => {
      token.current++;
      if (canSpeak) speechSynthesis.cancel();
    },
    [],
  );

  return { state, rate, play, pause, stop, cycleRate };
}
