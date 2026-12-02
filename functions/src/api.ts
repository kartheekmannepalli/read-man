import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { getAuth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { createHash, timingSafeEqual } from 'node:crypto';
import { requestSave } from './lib/save';
import { checkFrameable } from './lib/frame';

export interface ApiDeps {
  db: Firestore;
  ownerUid: () => string;
}

/** Where the app is served; a page may allow framing only from these. */
const APP_ORIGINS = ['https://read-man.web.app', 'https://read-man.firebaseapp.com'];

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

class HttpError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

/** Resolve the caller to the owner's uid, or throw 401/403. */
async function authenticate(req: Request, deps: ApiDeps): Promise<string> {
  const header = req.get('authorization') || '';
  const m = /^Bearer\s+(.+)$/i.exec(header);
  if (!m) throw new HttpError(401, 'Sign in required.');
  const token = m[1].trim();
  // iOS Shortcut / scripts: a long-lived personal token, stored only as a hash.
  if (token.startsWith('mr_')) {
    const owner = deps.ownerUid();
    const doc = await deps.db.doc(`users/${owner}/private/shortcut`).get();
    const want = doc.get('hash') as string | undefined;
    const got = hashToken(token);
    if (want && want.length === got.length && timingSafeEqual(Buffer.from(want), Buffer.from(got))) return owner;
    throw new HttpError(401, 'That token isn’t valid. Make a new one in Preferences.');
  }
  let uid: string;
  try {
    uid = (await getAuth().verifyIdToken(token)).uid;
  } catch {
    throw new HttpError(401, 'Sign in required.');
  }
  if (uid !== deps.ownerUid()) throw new HttpError(403, 'This app is private.');
  return uid;
}

function bodyUrl(req: Request): string {
  const b = req.body;
  let url: unknown = typeof b === 'object' && b ? (b as Record<string, unknown>).url : undefined;
  if (!url && typeof b === 'string') url = b;
  if (!url) url = req.query.url;
  // Share targets often put the link inside "text".
  if (!url && typeof b === 'object' && b) {
    const text = String((b as Record<string, unknown>).text ?? '');
    url = /https?:\/\/\S+/.exec(text)?.[0];
  }
  if (typeof url !== 'string' || !url.trim()) throw new HttpError(400, 'Send a "url".');
  return url;
}

export async function handleApi(req: Request, res: Response, deps: ApiDeps) {
  try {
    const path = req.path.replace(/^\/api/, '') || '/';
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    if (path === '/save' && req.method === 'POST') {
      const uid = await authenticate(req, deps);
      const url = bodyUrl(req);
      const source = req.body?.source === 'share' ? 'share' : 'link';
      let result;
      try {
        result = await requestSave(deps.db, uid, url, source);
      } catch (e) {
        throw new HttpError(400, (e as Error).message || 'Invalid URL.');
      }
      res.status(202).json(result);
      return;
    }
    // GET /api/frameable?url=…: can the in-app viewer show this page, or must it open outside?
    if (path === '/frameable' && req.method === 'GET') {
      await authenticate(req, deps);
      const url = String(req.query.url || '');
      if (!url) throw new HttpError(400, 'Send a "url".');
      const origins = [`https://${req.get('x-forwarded-host') || req.get('host') || ''}`, ...APP_ORIGINS].filter((o) => o !== 'https://');
      res.set('Cache-Control', 'private, max-age=86400');
      res.status(200).json({ frameable: await checkFrameable(url, origins) });
      return;
    }
    throw new HttpError(404, 'Not found.');
  } catch (e) {
    const code = e instanceof HttpError ? e.code : 500;
    if (code === 500) console.error(e);
    res.status(code).json({ error: e instanceof HttpError ? e.message : 'Something went wrong.' });
  }
}
