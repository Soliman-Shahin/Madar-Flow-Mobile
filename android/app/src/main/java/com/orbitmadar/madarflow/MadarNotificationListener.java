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
 * ignored without being looked at.
 */
public class MadarNotificationListener extends NotificationListenerService {
    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        SharedPreferences prefs = getSharedPreferences(CaptureStore.PREFS, MODE_PRIVATE);
        if (!prefs.getBoolean("consent", false)) return;
        Set<String> allowed = prefs.getStringSet("packages", Collections.<String>emptySet());
        if (allowed == null || !allowed.contains(sbn.getPackageName())) return;

        Notification n = sbn.getNotification();
        if (n == null || n.extras == null) return;
        if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

        Bundle extras = n.extras;
        CharSequence body = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        if (body == null) body = extras.getCharSequence(Notification.EXTRA_TEXT);
        if (body == null) return;
        CharSequence title = extras.getCharSequence(Notification.EXTRA_TITLE);
        String text = (title != null ? title + "\n" : "") + body;

        CaptureStore.add(this, "notification", text, sbn.getPackageName());
        CaptureBridgePlugin.poke();
    }
}
