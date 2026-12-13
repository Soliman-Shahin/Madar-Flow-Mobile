package com.orbitmadar.madarflow;

import android.content.Intent;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;

import java.util.HashSet;
import java.util.Set;

/** Hands shared text and consented bank notifications to the web layer. */
@CapacitorPlugin(name = "CaptureBridge")
public class CaptureBridgePlugin extends Plugin {
    private static CaptureBridgePlugin instance;

    @Override
    public void load() {
        instance = this;
    }

    @Override
    protected void handleOnDestroy() {
        if (instance == this) instance = null;
    }

    /** Tells the web layer something is waiting; harmless when the app is not running. */
    static void poke() {
        CaptureBridgePlugin p = instance;
        if (p != null) p.notifyListeners("captureAvailable", new JSObject());
    }

    @PluginMethod
    public void drain(PluginCall call) {
        JSONArray items = CaptureStore.drain(getContext());
        JSObject result = new JSObject();
        result.put("items", items);
        call.resolve(result);
    }

    @PluginMethod
    public void getSeenApps(PluginCall call) {
        JSObject result = new JSObject();
        result.put("apps", CaptureStore.seenApps(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void clearAll(PluginCall call) {
        CaptureStore.clearAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void setConsent(PluginCall call) {
        boolean granted = Boolean.TRUE.equals(call.getBoolean("granted", false));
        getContext().getSharedPreferences(CaptureStore.PREFS, 0).edit().putBoolean("consent", granted).apply();
        call.resolve();
    }

    @PluginMethod
    public void setAllowedPackages(PluginCall call) {
        Set<String> set = new HashSet<>();
        JSArray list = call.getArray("packages");
        if (list != null) {
            for (int i = 0; i < list.length(); i++) {
                String s = list.optString(i, "");
                if (!s.isEmpty() && s.length() <= 200) set.add(s);
            }
        }
        getContext().getSharedPreferences(CaptureStore.PREFS, 0).edit().putStringSet("packages", set).apply();
        call.resolve();
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        boolean consent = getContext().getSharedPreferences(CaptureStore.PREFS, 0).getBoolean("consent", false);
        boolean access = NotificationManagerCompat.getEnabledListenerPackages(getContext())
                .contains(getContext().getPackageName());
        JSObject result = new JSObject();
        result.put("consent", consent);
        result.put("accessEnabled", access);
        call.resolve(result);
    }

    @PluginMethod
    public void openAccessSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
