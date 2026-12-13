package com.orbitmadar.madarflow;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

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

    private CaptureStore() {}

    static synchronized void add(Context context, String kind, String text, String pkg) {
        if (text == null || text.trim().isEmpty()) return;
        if (text.length() > MAX_TEXT) text = text.substring(0, MAX_TEXT);
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            JSONArray list = fresh(new JSONArray(prefs.getString(KEY_PENDING, "[]")));
            JSONObject item = new JSONObject();
            item.put("kind", kind);
            item.put("text", text);
            item.put("package", pkg == null ? "" : pkg);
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
