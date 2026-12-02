import type { Request } from 'firebase-functions/v2/https';
import type { Response } from 'express';
import { getAuth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import { requestSave } from './lib/save';

export interface ApiDeps {
  db: Firestore;
  ownerUid: () => string;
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
    throw new HttpError(404, 'Not found.');
  } catch (e) {
    const code = e instanceof HttpError ? e.code : 500;
    if (code === 500) console.error(e);
    res.status(code).json({ error: e instanceof HttpError ? e.message : 'Something went wrong.' });
  }
}
