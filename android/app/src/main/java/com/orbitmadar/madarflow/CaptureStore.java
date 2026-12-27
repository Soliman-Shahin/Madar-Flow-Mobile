package com.orbitmadar.madarflow;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Telephony;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Arrays;
import java.util.List;

/**
 * Holds shared text and bank notifications until the web layer collects them.
 * Items live only briefly (at most 50, none older than a day) and are removed
 * as soon as they are collected.
 */
final class CaptureStore {
    static final String PREFS = "capture_bridge";
    private static final String KEY_PENDING = "pending";
    private static final int MAX_ITEMS = 50;
    private static final int MAX_TEXT = 2000;
    private static final long MAX_AGE_MS = 24L * 60 * 60 * 1000;

    /** The usual messages apps, for when the phone's own choice is not known. Same list as sms-notification.ts. */
    private static final List<String> MESSAGES_APPS = Arrays.asList(
        "com.google.android.apps.messaging",
        "com.samsung.android.messaging",
        "com.android.mms",
        "com.android.messaging",
        "com.oneplus.mms");

    private CaptureStore() {}

    /** Google Play does not allow getting text messages by another way than the SMS permissions, which this app does not have. */
    static boolean isMessagesApp(Context context, String pkg) {
        return MESSAGES_APPS.contains(pkg) || pkg.equals(Telephony.Sms.getDefaultSmsPackage(context));
    }

    static void add(Context context, String kind, String text, String pkg) {
        add(context, kind, text, pkg, "");
    }

    static synchronized void add(Context context, String kind, String text, String pkg, String label) {
        if (text == null || text.trim().isEmpty()) return;
        if (text.length() > MAX_TEXT) text = text.substring(0, MAX_TEXT);
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray list = fresh(new JSONArray(prefs.getString(KEY_PENDING, "[]")));
            JSONObject item = new JSONObject();
            item.put("kind", kind);
            item.put("text", text);
            item.put("package", pkg == null ? "" : pkg);
            item.put("label", label == null ? "" : label);
            item.put("at", System.currentTimeMillis());
            list.put(item);
            while (list.length() > MAX_ITEMS) list.remove(0);
            prefs.edit().putString(KEY_PENDING, list.toString()).apply();
        } catch (Exception ignored) {
            // never break the notification or share flow
        }
    }

    static synchronized JSONArray drain(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        try {
            JSONArray list = fresh(new JSONArray(prefs.getString(KEY_PENDING, "[]")));
            prefs.edit().remove(KEY_PENDING).apply();
            return list;
        } catch (Exception e) {
            prefs.edit().remove(KEY_PENDING).apply();
            return new JSONArray();
        }
    }

    /** Remembers that an app posted a notification: its name only, never the content. */
    static synchronized void noteSeen(Context context, String pkg, String label) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONObject seen = new JSONObject(prefs.getString("seen", "{}"));
            JSONObject entry = new JSONObject();
            entry.put("label", label == null || label.isEmpty() ? pkg : label);
            entry.put("at", System.currentTimeMillis());
            seen.put(pkg, entry);
            while (seen.length() > 100) {
                String oldest = null;
                long oldestAt = Long.MAX_VALUE;
                java.util.Iterator<String> it = seen.keys();
                while (it.hasNext()) {
                    String k = it.next();
                    long at = seen.getJSONObject(k).optLong("at", 0);
                    if (at < oldestAt) { oldestAt = at; oldest = k; }
                }
                if (oldest == null) break;
                seen.remove(oldest);
            }
            prefs.edit().putString("seen", seen.toString()).apply();
        } catch (Exception ignored) {
            // never break the notification flow
        }
    }

    static synchronized JSONArray seenApps(Context context) {
        JSONArray out = new JSONArray();
        try {
            JSONObject seen = new JSONObject(context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString("seen", "{}"));
            java.util.Iterator<String> it = seen.keys();
            while (it.hasNext()) {
                String k = it.next();
                if (isMessagesApp(context, k)) continue; // noted by an older version
                JSONObject e = seen.getJSONObject(k);
                JSONObject o = new JSONObject();
                o.put("package", k);
                o.put("label", e.optString("label", k));
                o.put("at", e.optLong("at", 0));
                out.put(o);
            }
        } catch (Exception ignored) {
        }
        return out;
    }

    /** Forgets everything held for the capture feature: waiting items, seen apps, consent and the chosen apps. */
    static synchronized void clearAll(Context context) {
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply();
    }

    private static JSONArray fresh(JSONArray list) throws Exception {
        JSONArray out = new JSONArray();
        long now = System.currentTimeMillis();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.getJSONObject(i);
            if (now - o.optLong("at", 0) <= MAX_AGE_MS) out.put(o);
        }
        return out;
    }
}
