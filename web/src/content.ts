import { doc, getDoc } from 'firebase/firestore';
import { getBlob, getBytes, ref } from 'firebase/storage';
import type { Article } from '@shared';
import { firebase } from './firebase';

export interface ArticleContent {
  article: Article;
  /** Sanitized HTML with `mr-img:<n>` image tokens. */
  html: string;
  /** Image blobs by index, aligned with article.imagePaths. */
  images: (Blob | null)[];
}

/** Download a saved article's body and images from Cloud Storage. */
export async function downloadContent(articleId: string): Promise<ArticleContent> {
  const { db, storage } = await firebase();
  const snap = await getDoc(doc(db, 'articles', articleId));
  if (!snap.exists()) throw new Error('Article not found.');
  const article = { ...(snap.data() as Article), id: articleId };
  if (!article.storagePath) throw new Error('This article hasn’t been saved yet.');
  const bytes = await getBytes(ref(storage, article.storagePath));
  const html = new TextDecoder().decode(bytes);
  const images = await Promise.all(
    (article.imagePaths ?? []).map((p) => getBlob(ref(storage, p)).catch(() => null)),
  );
  return { article, html, images };
}

/** Index of an image path, e.g. articles/x/img-3.jpg -> 3. Paths are sparse when some downloads failed. */
export function imageIndex(path: string): number {
  return Number(/img-(\d+)\./.exec(path)?.[1] ?? -1);
}
