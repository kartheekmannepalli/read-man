import { useEffect, useMemo, useState } from 'react';
import { downloadContent, imageIndex, type ArticleContent } from '../content';
import { BiasChip } from '../components/BiasChip';

interface Props {
  articleId: string;
  onBack: () => void;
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

export function Reader({ articleId, onBack }: Props) {
  const [content, setContent] = useState<ArticleContent | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setContent(null);
    setErr(null);
    downloadContent(articleId)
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
        {a && (
          <a className="btn-text" href={a.url} target="_blank" rel="noopener noreferrer">
            Original
          </a>
        )}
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
            <div className="prose" dangerouslySetInnerHTML={{ __html: html }} />
          </article>
        )}
      </main>
    </div>
  );
}
