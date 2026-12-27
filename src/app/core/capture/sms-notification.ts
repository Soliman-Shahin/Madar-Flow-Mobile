/**
 * Not in use now: the app skips the messages app (CaptureStore.isMessagesApp), because Google Play lets an app read
 * text messages only with its approval. Kept for the day the app has it.
 *
 * Notifications from the phone's own messages app are the text messages themselves,
 * and such an app puts the sender (what the phone shows as the SMS sender) in the
 * notification title. These package names belong to the system's messages apps; an
 * ordinary app cannot use them, so unlike a notification from any other app the sender
 * in the title can be believed and the bank's own rules applied.
 */
const SMS_APPS = new Set([
  'com.google.android.apps.messaging',
  'com.samsung.android.messaging',
  'com.android.mms',
  'com.android.messaging',
  'com.oneplus.mms',
]);

export function isSmsApp(pkg: string | undefined): boolean {
  return !!pkg && SMS_APPS.has(pkg.trim().toLowerCase());
}

/** Splits "sender\nmessage" as the notification listener stores it. Null when there is no sender line. */
export function splitSmsNotification(text: string, pkg: string | undefined): { sender: string; body: string } | null {
  if (!isSmsApp(pkg)) return null;
  const at = text.indexOf('\n');
  if (at <= 0) return null;
  const sender = text.slice(0, at).trim();
  const body = text.slice(at + 1).trim();
  return sender && body && sender.length <= 40 ? { sender, body } : null;
}
