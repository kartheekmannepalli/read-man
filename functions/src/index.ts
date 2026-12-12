import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { setGlobalOptions } from 'firebase-functions/v2';
import { defineSecret, defineString } from 'firebase-functions/params';
import { onRequest } from 'firebase-functions/v2/https';
import { handleApi } from './api';
import { Tmdb } from './tmdb';
import { Omdb } from './verdict';

// Must match FUNCTIONS_REGION in web/src/firebase.ts and the Hosting rewrite in firebase.json.
setGlobalOptions({ region: 'us-west1', maxInstances: 3 });

initializeApp();

/** Firebase Auth UID of the only allowed user. Set in functions/.env. */
const OWNER_UID = defineString('OWNER_UID');
/** TMDB "API Read Access Token" (v4 bearer token), in Secret Manager. */
const TMDB_READ_TOKEN = defineSecret('TMDB_READ_TOKEN');

/** OMDb API key, for IMDb / Rotten Tomatoes / Metacritic scores (Secret Manager). */
const OMDB_API_KEY = defineSecret('OMDB_API_KEY');

const tmdb = new Tmdb(() => TMDB_READ_TOKEN.value());
const omdb = new Omdb(() => OMDB_API_KEY.value());

export const api = onRequest({ timeoutSeconds: 20, memory: '256MiB', secrets: [TMDB_READ_TOKEN, OMDB_API_KEY] }, (req, res) =>
  handleApi(req, res, {
    tmdb,
    omdb,
    ownerUid: () => OWNER_UID.value(),
    verifyIdToken: async (token) => (await getAuth().verifyIdToken(token)).uid,
  }),
);
