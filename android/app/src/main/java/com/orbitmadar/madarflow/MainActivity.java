package com.orbitmadar.madarflow;

import android.content.Intent;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(DeviceLockPlugin.class);
        registerPlugin(DriveAccessPlugin.class);
        registerPlugin(CaptureBridgePlugin.class);
        super.onCreate(savedInstanceState);
        // The recent-apps list shows a blank card, not the balances (screenshots still work).
        if (android.os.Build.VERSION.SDK_INT >= 33) setRecentsScreenshotEnabled(false);
        if (savedInstanceState == null) {
            takeSharedText(getIntent());
            takeQuickAdd(getIntent());
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeSharedText(intent);
        takeQuickAdd(intent);
    }

    /** What a tap on the home-screen widget asked for (only the known kinds are kept). */
    private void takeQuickAdd(Intent intent) {
        if (intent == null || !QuickAddStore.ACTION.equals(intent.getAction())) return;
        QuickAddStore.set(intent.getStringExtra(QuickAddStore.EXTRA_KIND));
        CaptureBridgePlugin.pokeLaunch();
        // consume it so a rotation or resume does not open the form again
        setIntent(new Intent());
    }

    /** Text the person shared to the app (for example a bank message). */
    private void takeSharedText(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        if (intent.getType() == null || !intent.getType().startsWith("text/")) return;
        CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (text != null) {
            CaptureStore.add(this, "share", text.toString(), "");
            CaptureBridgePlugin.poke();
        }
        // consume it so a rotation or resume does not add it again
        setIntent(new Intent());
    }
}
