#!/usr/bin/env node
// Locks the app to one account by writing its Firebase Auth UID into the
// security rules and functions/.env, and optionally sets the Web Push key.
//
//   npm run configure -- --owner <uid>
//   npm run configure -- --vapid <web-push-public-key>
//
// Find the UID by signing in to the deployed app once (the "This app is
// private" screen shows it) or in Firebase console > Authentication > Users.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const arg = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const owner = arg('--owner');
const vapid = arg('--vapid');

if ((!owner && !vapid) || (owner && !/^[A-Za-z0-9]{10,128}$/.test(owner)) || (vapid && !/^[A-Za-z0-9_-]{60,120}$/.test(vapid))) {
  console.error('Usage: npm run configure -- [--owner <firebase-auth-uid>] [--vapid <web-push-public-key>]');
  process.exit(1);
}

if (vapid) {
  // Public key, safe to commit. Vite reads web/.env at build time.
  const webEnv = root + 'web/.env';
  let cur = '';
  try {
    cur = readFileSync(webEnv, 'utf8');
  } catch {}
  writeFileSync(webEnv, `VITE_FCM_VAPID_KEY=${vapid}\n${cur.replace(/^VITE_FCM_VAPID_KEY=.*\n?/m, '')}`);
  console.log('web/.env: VITE_FCM_VAPID_KEY set');
}
if (!owner) {
  console.log('\nNext: npm --prefix web run build && firebase deploy --only hosting');
  process.exit(0);
}

for (const file of ['firestore.rules', 'storage.rules']) {
  const path = root + file;
  const before = readFileSync(path, 'utf8');
  // Replace the placeholder, or a previously configured UID.
  const after = before.replace(/request\.auth\.uid == '[^']*'/g, `request.auth.uid == '${owner}'`);
  writeFileSync(path, after);
  console.log(`${file}: owner set`);
}

const envPath = root + 'functions/.env';
let env = '';
try {
  env = readFileSync(envPath, 'utf8');
} catch {}
env = env.replace(/^OWNER_UID=.*\n?/m, '');
// Non-interactive deploys fail on any param without a value, even one with a default.
if (!/^LLM_MONTHLY_CAP_USD=/m.test(env)) env += `${env && !env.endsWith('\n') ? '\n' : ''}LLM_MONTHLY_CAP_USD=5\n`;
writeFileSync(envPath, `OWNER_UID=${owner}\n${env}`);
console.log('functions/.env: OWNER_UID set');
console.log('\nNext: npm run deploy');
