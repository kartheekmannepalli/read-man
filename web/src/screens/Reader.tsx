import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import type { Highlight, Prefs, TextSize, Theme } from '@shared';
import { imageIndex, type ArticleContent } from '../content';
import { loadContent } from '../offline';
import { markRead, saveHighlights, savePrefs, saveProgress } from '../data';
import { useSavedState } from '../saved-context';
import { BiasChip } from '../components/BiasChip';
import { markHtml, newHighlight } from '../highlights';
import { canSpeak, useSpeech } from '../speech';
import { highlightsMarkdown } from '../export';
import { HighlightSheet, type SheetState } from '../components/HighlightSheet';
import { RateButtons } from '../components/RateButtons';

interface Props {
  uid: string;
  articleId: string;
  prefs: Prefs;
  onBack: () => void;
}

const SIZES: TextSize[] = ['sm', 'md', 'lg', 'xl'];
const SIZE_PX: Record<TextSize, number> = { sm: 17, md: 19, lg: 21, xl: 24 };

/** Resolved light/dark right now, so the toggle flips what the reader actually sees. */
function effectiveTheme(t: Theme): 'light' | 'dark' {
  if (t !== 'system') return t;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

async function setFinished(uid: string, id: string, done: boolean) {
  await markRead(uid, id, done, { saved: true });
}

/** Replace mr-img:<n> tokens with object URLs for the downloaded blobs. */
function useResolvedHtml(content: ArticleContent | null): string {
  const [html, setHtml] = useState('');
  useEffect(() => {
    if (!content) return;
    const urls = new Map<number, string>();
    (content.article.imagePaths ?? []).forEach((p, i) => {
      const blob = content.images[i];
      if (blob) urls.set(imageIndex(p), URL.createObjectURL(blob));
    });
    const doc = new DOMParser().parseFromString(`<body>${content.html}</body>`, 'text/html');
    doc.querySelectorAll('img').forEach((img) => {
      const n = Number(/^mr-img:(\d+)$/.exec(img.getAttribute('src') || '')?.[1] ?? -1);
      const url = urls.get(n);
      if (url) {
        img.setAttribute('src', url);
        img.setAttribute('loading', 'lazy');
      } else img.remove();
    });
    setHtml(doc.body.innerHTML);
    return () => urls.forEach((u) => URL.revokeObjectURL(u));
  }, [content]);
  return html;
}

export function Reader({ uid, articleId, prefs, onBack }: Props) {
  const { saved } = useSavedState();
  const entry = saved.status === 'ready' ? saved.data.find((x) => x.id === articleId) : undefined;
  const finished = !!entry?.readAt;
  const [marking, setMarking] = useState(false);
  const [content, setContent] = useState<ArticleContent | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setContent(null);
    setErr(null);
    loadContent(articleId)
      .then((c) => live && setContent(c))
      .catch((e: Error) => live && setErr(e.message));
    return () => {
      live = false;
    };
  }, [articleId]);

  const baseHtml = useResolvedHtml(content);
  const highlights = entry?.highlights;
  const html = useMemo(() => markHtml(baseHtml, highlights), [baseHtml, highlights]);
  const a = content?.article;
  const proseRef = useRef<HTMLDivElement>(null);
  const progress = useReadingProgress(uid, articleId, proseRef, !!html && !!entry, finished ? undefined : entry?.progress);
  const minutesLeft = a?.minutes && !finished && progress > 0.02 ? Math.max(1, Math.round(a.minutes * (1 - progress))) : null;
  const speech = useSpeech(proseRef);
  const selection = useProseSelection(proseRef);
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const [copied, setCopied] = useState(false);

  async function writeHighlights(next: Highlight[]) {
    try {
      await saveHighlights(uid, articleId, next);
    } catch (e) {
      setErr((e as Error).message);
    }
  }
  function onProseClick(e: MouseEvent) {
    const id = (e.target as HTMLElement).closest<HTMLElement>('mark[data-h]')?.dataset.h;
    const h = id && highlights?.find((x) => x.id === id);
    if (h) setSheet({ mode: 'edit', highlight: h });
  }
  async function share() {
    if (!a) return;
    if (navigator.share) await navigator.share({ title: a.title, url: a.url }).catch(() => {});
    else {
      await navigator.clipboard?.writeText(a.url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }
  }
  const published = useMemo(
    () => (a?.publishedAt ? new Date(a.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : ''),
    [a?.publishedAt],
  );

  return (
    <div className="reader">
      <header className="reader-bar">
        <button className="btn-text" onClick={onBack} aria-label="Back to reading list">
          ‹ Back
        </button>
        {minutesLeft && <span className="reader-left">{minutesLeft} min left</span>}
        <div className="reader-tools">
          {canSpeak && a && (
            <button
              className="tool"
              aria-label={speech.state === 'playing' ? 'Pause reading aloud' : 'Read aloud'}
              aria-pressed={speech.state !== 'idle'}
              onClick={speech.state === 'playing' ? speech.pause : speech.play}
            >
              {speech.state === 'playing' ? <PauseIcon /> : <SpeakerIcon />}
            </button>
          )}
          <button
            className="tool"
            aria-label="Smaller text"
            disabled={prefs.textSize === SIZES[0]}
            onClick={() => savePrefs(uid, { textSize: SIZES[SIZES.indexOf(prefs.textSize) - 1] })}
          >
            A−
          </button>
          <button
            className="tool"
            aria-label="Larger text"
            disabled={prefs.textSize === SIZES[SIZES.length - 1]}
            onClick={() => savePrefs(uid, { textSize: SIZES[SIZES.indexOf(prefs.textSize) + 1] })}
          >
            A+
          </button>
          <button
            className="tool"
            aria-label={effectiveTheme(prefs.theme) === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            onClick={() => savePrefs(uid, { theme: effectiveTheme(prefs.theme) === 'dark' ? 'light' : 'dark' })}
          >
            {effectiveTheme(prefs.theme) === 'dark' ? '☀︎' : '☾'}
          </button>
          {a && (
            <button className="tool" aria-label={copied ? 'Link copied' : 'Share article'} onClick={share}>
              {copied ? '✓' : <ShareIcon />}
            </button>
          )}
        </div>
        <div className="reader-progress" aria-hidden="true">
          <span style={{ transform: `scaleX(${finished ? 1 : progress})` }} />
        </div>
      </header>
      {speech.state !== 'idle' && (
        <div className="speech-bar" role="region" aria-label="Reading aloud">
          <button className="btn-text" onClick={speech.state === 'playing' ? speech.pause : speech.play}>
            {speech.state === 'playing' ? 'Pause' : 'Resume'}
          </button>
          <button className="btn-text" onClick={speech.cycleRate} aria-label="Reading speed">
            {speech.rate}×
          </button>
          <button className="btn-text muted-btn" onClick={speech.stop}>
            Stop
          </button>
        </div>
      )}
      {entry && selection && !sheet && (
        <div className="selection-bar" role="toolbar" aria-label="Selected text">
          <button
            className="btn primary"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const h = newHighlight(selection);
              if (!highlights?.some((x) => x.text === h.text)) writeHighlights([...(highlights ?? []), h]);
              getSelection()?.removeAllRanges();
            }}
          >
            Highlight
          </button>
          <button
            className="btn"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              setSheet({ mode: 'new', text: selection });
              getSelection()?.removeAllRanges();
            }}
          >
            Add note
          </button>
        </div>
      )}
      {sheet && (
        <HighlightSheet
          state={sheet}
          onClose={() => setSheet(null)}
          onSave={(note) => {
            if (sheet.mode === 'new') writeHighlights([...(highlights ?? []), newHighlight(sheet.text, note)]);
            else
              writeHighlights(
                (highlights ?? []).map((h) => {
                  if (h.id !== sheet.highlight.id) return h;
                  const { note: _old, ...rest } = h;
                  return note.trim() ? { ...rest, note: note.trim() } : rest;
                }),
              );
            setSheet(null);
          }}
          onRemove={
            sheet.mode === 'edit'
              ? () => {
                  writeHighlights((highlights ?? []).filter((h) => h.id !== sheet.highlight.id));
                  setSheet(null);
                }
              : undefined
          }
        />
      )}
      <main className="app reader-body">
        {err && <p className="error">{err}</p>}
        {!a && !err && <div className="skeleton" style={{ height: 320 }} aria-busy="true" />}
        {a && (
          <article>
            <div className="card-meta">
              <span>{a.outlet}</span>
              <BiasChip bias={a.bias} />
            </div>
            <h1 className="reader-title">{a.title}</h1>
            <p className="reader-byline">
              {[a.byline, published, a.minutes ? `${a.minutes} min read` : null].filter(Boolean).join(' · ')}
            </p>
            <div
              ref={proseRef}
              onClick={onProseClick}
              className="prose"
              style={{ ['--reader-size' as string]: `${SIZE_PX[prefs.textSize] ?? 19}px` }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
            {highlights && highlights.length > 0 && (
              <section className="highlights">
                <div className="section-label">
                  <span>Your highlights</span>
                  <button
                    className="btn-text"
                    onClick={async () => {
                      await navigator.clipboard?.writeText(highlightsMarkdown({ ...entry!, title: a.title, outlet: a.outlet }));
                      setCopied(true);
                      setTimeout(() => setCopied(false), 1500);
                    }}
                  >
                    {copied ? 'Copied' : 'Copy as Markdown'}
                  </button>
                </div>
                {highlights.map((h) => (
                  <button key={h.id} className="highlight-item" onClick={() => setSheet({ mode: 'edit', highlight: h })}>
                    <blockquote>{h.text}</blockquote>
                    {h.note && <p>{h.note}</p>}
                  </button>
                ))}
              </section>
            )}
            <div className="reader-end">
              <div className="reader-rate">
                <p>How was this one? It shapes tomorrow’s picks.</p>
                <RateButtons article={{ id: articleId, title: a.title, dek: a.dek }} labels />
              </div>
              {entry && (
                <button
                  className={`btn block${finished ? '' : ' primary'}`}
                  disabled={marking}
                  onClick={async () => {
                    setMarking(true);
                    try {
                      await setFinished(uid, articleId, !finished);
                      if (!finished) onBack();
                    } finally {
                      setMarking(false);
                    }
                  }}
                >
                  {finished ? 'Finished ✓  ·  Mark as unread' : 'Mark as finished'}
                </button>
              )}
              <a className="btn-text" href={a.url} target="_blank" rel="noopener noreferrer">
                Read on {a.outlet}
              </a>
            </div>
          </article>
        )}
      </main>
    </div>
  );
}

/**
 * Track how far through the article the reader is (0–1), save it a moment after
 * scrolling stops and when the page is hidden, and jump back there on open.
 */
function useReadingProgress(
  uid: string,
  articleId: string,
  ref: React.RefObject<HTMLElement | null>,
  ready: boolean,
  resumeAt: number | undefined,
): number {
  const [p, setP] = useState(0);
  const saved = useRef(resumeAt ?? 0);
  const latest = useRef(0);
  const restored = useRef(false);

  useEffect(() => {
    if (!ready || !ref.current) return;
    const el = ref.current;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const total = r.height - innerHeight * 0.6;
      return total > 0 ? Math.min(1, Math.max(0, (innerHeight * 0.4 - r.top) / total)) : 1;
    };
    if (!restored.current) {
      restored.current = true;
      const at = resumeAt ?? 0;
      if (at > 0.03 && at < 0.97) {
        const r = el.getBoundingClientRect();
        scrollTo({ top: scrollY + r.top - innerHeight * 0.4 + at * (r.height - innerHeight * 0.6) });
      }
    }
    const flush = () => {
      if (Math.abs(latest.current - saved.current) < 0.01) return;
      saved.current = latest.current;
      saveProgress(uid, articleId, latest.current).catch(() => {});
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const onScroll = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        latest.current = measure();
        setP(latest.current);
      });
      clearTimeout(timer);
      timer = setTimeout(flush, 1500);
    };
    const onHide = () => document.visibilityState === 'hidden' && flush();
    latest.current = measure();
    setP(latest.current);
    addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onHide);
    return () => {
      removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onHide);
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      flush();
    };
    // resumeAt is only read on the first run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, uid, articleId, ref]);
  return p;
}

/** The current text selection, if it sits inside the article body. */
function useProseSelection(ref: React.RefObject<HTMLElement | null>): string | null {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let clear: ReturnType<typeof setTimeout> | undefined;
    const on = () => {
      const sel = getSelection();
      const t = sel && !sel.isCollapsed ? sel.toString().trim() : '';
      const inside = !!(t && ref.current && sel!.rangeCount && ref.current.contains(sel!.getRangeAt(0).commonAncestorContainer));
      clearTimeout(clear);
      if (inside && t.length >= 3) setText(t);
      // On touch screens, tapping the toolbar collapses the selection before the tap lands,
      // so keep the toolbar (and the text) around for a moment.
      else clear = setTimeout(() => setText(null), 500);
    };
    document.addEventListener('selectionchange', on);
    return () => {
      clearTimeout(clear);
      document.removeEventListener('selectionchange', on);
    };
  }, [ref]);
  return text;
}

const iconProps = { width: 20, height: 20, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true };
function SpeakerIcon() {
  return (
    <svg {...iconProps}>
      <path d="M11 5 6 9H3v6h3l5 4V5Z" />
      <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
    </svg>
  );
}
function PauseIcon() {
  return (
    <svg {...iconProps}>
      <path d="M9 5v14M15 5v14" />
    </svg>
  );
}
function ShareIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 3v12M7 8l5-5 5 5" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </svg>
  );
}
