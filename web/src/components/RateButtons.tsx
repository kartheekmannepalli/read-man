import { useState } from 'react';
import { rateArticle, type Rating } from '../data';
import { useSavedState } from '../saved-context';
import { ThumbDownIcon, ThumbUpIcon } from './Icons';

/**
 * 👍 "More like this" / 👎 "Less like this". Tapping the active one again clears it.
 * Ratings feed the interest profile that ranks future editions.
 */
export function RateButtons({ article, labels = false }: { article: { id: string; title?: string; dek?: string }; labels?: boolean }) {
  const { ratings, uid } = useSavedState();
  const saved = ratings.get(article.id) ?? 0;
  const [optimistic, setOptimistic] = useState<Rating | 0 | null>(null);
  const current = optimistic ?? saved;
  const [err, setErr] = useState(false);

  async function rate(r: Rating) {
    const next = current === r ? 0 : r;
    setOptimistic(next);
    setErr(false);
    try {
      await rateArticle(uid, article, next);
    } catch {
      setErr(true);
    } finally {
      setOptimistic(null);
    }
  }

  return (
    <div className={`rate${labels ? ' labelled' : ''}`} role="group" aria-label="Rate this article">
      <button
        className="rate-btn"
        aria-pressed={current === 1}
        onClick={() => rate(1)}
        title="More like this"
        aria-label="More like this"
      >
        <ThumbUpIcon />
        {labels && <span>More like this</span>}
      </button>
      <button
        className="rate-btn"
        aria-pressed={current === -1}
        onClick={() => rate(-1)}
        title="Less like this"
        aria-label="Less like this"
      >
        <ThumbDownIcon />
        {labels && <span>Less like this</span>}
      </button>
      {err && <span className="error">Couldn’t save rating</span>}
    </div>
  );
}
