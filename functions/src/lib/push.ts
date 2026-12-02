import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import type { Edition, Prefs } from '@shared';

/** "HH:mm" for an instant in Pacific time. */
export function pacificTime(at: Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'America/Los_Angeles',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at);
}

export function isDue(deliverAt: string, now: Date): boolean {
  return pacificTime(now) >= deliverAt;
}

/**
 * Send "your edition is ready" once per edition, at or after the reader's delivery time.
 * Tokens live at users/{uid}/devices/{id}; dead tokens are removed.
 */
export async function notifyIfDue(db: Firestore, uid: string, date: string, prefs: Prefs, now = new Date()) {
  if (!isDue(prefs.deliverAt, now)) return 'not-due';
  // No device registered yet: leave the edition unmarked so a later check can still notify.
  const devices = await db.collection(`users/${uid}/devices`).get();
  if (devices.empty) return 'no-devices';
  const edRef = db.doc(`users/${uid}/editions/${date}`);
  const claimed = await db.runTransaction(async (tx) => {
    const ed = await tx.get(edRef);
    if (!ed.exists || ed.get('notifiedAt')) return null;
    tx.update(edRef, { notifiedAt: FieldValue.serverTimestamp() });
    return ed.data() as Edition;
  });
  if (!claimed) return 'nothing-to-send';
  const n = claimed.picks.length;
  const first = claimed.picks[0] ? ((await db.doc(`articles/${claimed.picks[0]}`).get()).get('title') as string | undefined) : undefined;
  const res = await getMessaging().sendEachForMulticast({
    tokens: devices.docs.map((d) => d.get('token') as string),
    // Data-only: the app's service worker shows the notification (works the same on iOS, Android and desktop).
    data: {
      title: 'Your Read Man edition is ready',
      body: first ? `${n} picks today, starting with “${first}”` : `${n} picks today`,
      url: '/',
    },
    webpush: { headers: { Urgency: 'normal', TTL: String(6 * 3600) } },
  });
  const dead = res.responses
    .map((r, i) => (!r.success && /registration-token-not-registered|invalid-registration-token|invalid-argument/.test(r.error?.code ?? '') ? devices.docs[i].ref : null))
    .filter(Boolean);
  await Promise.all(dead.map((ref) => ref!.delete()));
  // Nobody got it: un-mark so the next delivery check tries again.
  if (res.successCount === 0) await edRef.update({ notifiedAt: FieldValue.delete() }).catch(() => {});
  return `sent:${res.successCount}`;
}
