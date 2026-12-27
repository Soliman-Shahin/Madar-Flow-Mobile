package com.orbitmadar.madarflow;

import android.app.Notification;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.util.Collections;
import java.util.Set;

/**
 * Reads notifications only from the apps the person's bank messages come from,
 * and only after they agreed in the app's disclosure screen. Everything else is
 * ignored without being looked at, and the phone's messages app always is.
 */
public class MadarNotificationListener extends NotificationListenerService {
    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        SharedPreferences prefs = getSharedPreferences(CaptureStore.PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean("consent", false)) return;
        String pkg = sbn.getPackageName();
        if (pkg == null || pkg.equals(getPackageName()) || CaptureStore.isMessagesApp(this, pkg)) return;
        Notification first = sbn.getNotification();
        if (first == null || (first.flags & (Notification.FLAG_ONGOING_EVENT | Notification.FLAG_GROUP_SUMMARY)) != 0) return;

        // Note which app this came from (its name only) so the person can choose it later.
        String label = pkg;
        try {
            android.content.pm.PackageManager pm = getPackageManager();
            label = String.valueOf(pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)));
        } catch (Exception ignored) {
            // not visible to us: the package id is shown instead
        }
        CaptureStore.noteSeen(this, pkg, label);

        // Everything below runs only for the apps the person picked.
        Set<String> allowed = prefs.getStringSet("packages", Collections.<String>emptySet());
        if (allowed == null || !allowed.contains(sbn.getPackageName())) return;

        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

        Bundle extras = n.extras;
        // A bank never writes in a group chat; anyone in a group can put any sender name on a message.
        if (extras.getBoolean("android.isGroupConversation", false)) return;
        CharSequence body = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (body == null) body = extras.getCharSequence(Notification.EXTRA_TEXT);
        if (body == null) return;
        CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE);
        String text = (title != null ? title + "\n" : "") + body;

        CaptureStore.add(this, "notification", text, sbn.getPackageName(), label);
        CaptureBridgePlugin.poke();
    }
}
