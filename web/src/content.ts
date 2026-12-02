import type { Article } from '@shared';
import { firebase } from './firebase';

export interface ArticleContent {
  article: Article;
  /** Sanitized HTML with `mr-img:<n>` image tokens. */
  html: string;
  /** Image blobs by index, aligned with article.imagePaths. */
  images: (Blob | null)[];
}

async function authed(path: string): Promise<Response> {
  const { auth } = await firebase();
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in first.');
  const res = await fetch(path, { headers: { Authorization: `Bearer ${await user.getIdToken()}` } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Couldn’t download (${res.status}).`);
  }
  return res;
}

/**
 * Download a saved article's body and images through /api/content (same origin, so it
 * works in the browser, the installed app and the Android APK with no Storage CORS setup).
 */
export async function downloadContent(articleId: string): Promise<ArticleContent> {
  const { article, html } = (await (await authed(`/api/content/${articleId}`)).json()) as { article: Article; html: string };
  const images = await Promise.all(
    (article.imagePaths ?? []).map((p) =>
      authed(`/api/content/${articleId}/img/${imageIndex(p)}`)
        .then((r) => r.blob())
        .catch(() => null),
    ),
  );
  return { article: { ...article, id: articleId }, html, images };
}

/** Index of an image path, e.g. articles/x/img-3.jpg -> 3. Paths are sparse when some downloads failed. */
export function imageIndex(path: string): number {
  return Number(/img-(\d+)\./.exec(path)?.[1] ?? -1);
}
