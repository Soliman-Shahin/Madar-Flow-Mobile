import { LocalNotifications } from '@capacitor/local-notifications';

/**
 * Takes down this app's own notifications in an id range, both the ones still waiting
 * to appear and the ones already in the tray, so a signed-out person's figures do not
 * stay on the phone. Every id in the range is cancelled outright rather than looked up
 * first, and each step runs even if the one before it failed.
 */
export async function clearLocalNotifications(from: number, count: number): Promise<void> {
  const ids = Array.from({ length: count }, (_, i) => ({ id: from + i }));
  try {
    await LocalNotifications.cancel({ notifications: ids });
  } catch {
    /* nothing was waiting */
  }
  try {
    const { notifications } = await LocalNotifications.getDeliveredNotifications();
    const shown = notifications.filter((n) => n.id >= from && n.id < from + count);
    if (shown.length) await LocalNotifications.removeDeliveredNotifications({ notifications: shown });
  } catch {
    /* nothing was shown */
  }
}
