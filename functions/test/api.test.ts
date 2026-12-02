import { describe, expect, it, vi } from 'vitest';

vi.mock('firebase-admin/auth', () => ({
  getAuth: () => ({
    verifyIdToken: async (t: string) => {
      if (t === 'owner-id-token') return { uid: 'owner' };
      if (t === 'other-id-token') return { uid: 'someone' };
      throw new Error('bad');
    },
  }),
}));
vi.mock('../src/lib/save', () => ({
  requestSave: vi.fn(async (_db: unknown, uid: string, url: string, source: string) => {
    if (!/^https?:/.test(url)) throw new Error('Only http and https links can be saved.');
    return { id: `id-for-${uid}`, status: 'pending', source };
  }),
}));

import { handleApi, hashToken } from '../src/api';

const token = 'mr_secret';
const db = { doc: () => ({ get: async () => ({ get: () => hashToken(token) }) }) };
const deps = { db: db as never, ownerUid: () => 'owner' };

function call(opts: { auth?: string; body?: unknown; path?: string; method?: string }) {
  const req = {
    method: opts.method ?? 'POST',
    path: opts.path ?? '/api/save',
    body: opts.body ?? {},
    query: {},
    get: (h: string) => (h.toLowerCase() === 'authorization' ? opts.auth : undefined),
  };
  const res = {
    code: 0,
    payload: undefined as unknown,
    status(c: number) {
      this.code = c;
      return this;
    },
    json(p: unknown) {
      this.payload = p;
      return this;
    },
    end() {
      return this;
    },
  };
  return handleApi(req as never, res as never, deps).then(() => res);
}

describe('POST /api/save', () => {
  it('accepts the owner’s ID token', async () => {
    const r = await call({ auth: 'Bearer owner-id-token', body: { url: 'https://example.com/a' } });
    expect(r.code).toBe(202);
    expect(r.payload).toMatchObject({ id: 'id-for-owner', status: 'pending' });
  });
  it('rejects other accounts and missing auth', async () => {
    expect((await call({ auth: 'Bearer other-id-token', body: { url: 'https://x.com' } })).code).toBe(403);
    expect((await call({ body: { url: 'https://x.com' } })).code).toBe(401);
  });
  it('accepts the shortcut token and rejects a wrong one', async () => {
    expect((await call({ auth: `Bearer ${token}`, body: { url: 'https://x.com' } })).code).toBe(202);
    expect((await call({ auth: 'Bearer mr_wrong', body: { url: 'https://x.com' } })).code).toBe(401);
  });
  it('finds a URL inside shared text', async () => {
    const r = await call({ auth: 'Bearer owner-id-token', body: { text: 'Look at this https://example.com/b great' } });
    expect(r.code).toBe(202);
  });
  it('400s without a usable url and 404s elsewhere', async () => {
    expect((await call({ auth: 'Bearer owner-id-token', body: {} })).code).toBe(400);
    expect((await call({ auth: 'Bearer owner-id-token', body: { url: 'ftp://x' } })).code).toBe(400);
    expect((await call({ path: '/api/nope' })).code).toBe(404);
  });
});

describe('GET /api/frameable', () => {
  it('needs auth and a url', async () => {
    expect((await call({ method: 'GET', path: '/api/frameable' })).code).toBe(401);
  });
});
