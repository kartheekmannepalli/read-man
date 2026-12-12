#!/usr/bin/env node
// Locks the app to one account by writing its Firebase Auth UID into the
// Firestore rules and functions/.env.
//
//   npm run configure -- --owner <uid>
//
// Find the UID in Firebase console > Authentication > Users, or on the
// "This app is private" screen after signing in.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const owner = args.includes('--owner') ? args[args.indexOf('--owner') + 1] : undefined;
if (!owner || !/^[A-Za-z0-9]{10,128}$/.test(owner)) {
  console.error('Usage: npm run configure -- --owner <firebase-auth-uid>');
  process.exit(1);
}

const rulesPath = root + 'firestore.rules';
const rules = readFileSync(rulesPath, 'utf8');
writeFileSync(rulesPath, rules.replace(/request\.auth\.uid == '[^']*'/g, `request.auth.uid == '${owner}'`));
console.log('firestore.rules: owner set');

const envPath = root + 'functions/.env';
let env = '';
try {
  env = readFileSync(envPath, 'utf8');
} catch {}
// Drop the owner line and Read Man's old LLM budget setting; keep anything else.
env = env.replace(/^OWNER_UID=.*\n?/m, '').replace(/^LLM_MONTHLY_CAP_USD=.*\n?/m, '');
writeFileSync(envPath, `OWNER_UID=${owner}\n${env}`);
console.log('functions/.env: OWNER_UID set');
console.log('\nNext: npm run deploy');
