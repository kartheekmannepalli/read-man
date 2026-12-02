import { useEffect, useMemo, useState } from 'react';
import { doc, serverTimestamp, setDoc, deleteField } from 'firebase/firestore';
import type { Prefs, TextSize, Theme } from '@shared';
import { imageIndex, type ArticleContent } from '../content';
import { loadContent } from '../offline';
import { savePrefs } from '../data';
import { firebase } from '../firebase';
import { useSavedState } from '../saved-context';
import { BiasChip } from '../components/BiasChip';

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
  const { db } = await firebase();
  await setDoc(doc(db, 'users', uid, 'saved', id), { readAt: done ? serverTimestamp() : deleteField() }, { merge: true });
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

  const html = useResolvedHtml(content);
  const a = content?.article;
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
        <div className="reader-tools">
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
        </div>
      </header>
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
              className="prose"
              style={{ ['--reader-size' as string]: `${SIZE_PX[prefs.textSize] ?? 19}px` }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
            <div className="reader-end">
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
