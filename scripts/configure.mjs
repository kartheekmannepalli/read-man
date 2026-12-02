#!/usr/bin/env node
// Locks the app to one account by writing its Firebase Auth UID into the
// security rules and functions/.env.
//
//   npm run configure -- --owner <uid>
//
// Find the UID by signing in to the deployed app once (the "This app is
// private" screen shows it) or in Firebase console > Authentication > Users.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const owner = args[args.indexOf('--owner') + 1];

if (!args.includes('--owner') || !owner || !/^[A-Za-z0-9]{10,128}$/.test(owner)) {
  console.error('Usage: npm run configure -- --owner <firebase-auth-uid>');
  process.exit(1);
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
writeFileSync(envPath, `OWNER_UID=${owner}\n${env}`);
console.log('functions/.env: OWNER_UID set');
console.log('\nNext: npm run deploy');
