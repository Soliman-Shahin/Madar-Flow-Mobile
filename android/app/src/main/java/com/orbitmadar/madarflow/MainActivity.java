package com.orbitmadar.madarflow;

import android.content.Intent;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(DeviceLockPlugin.class);
        registerPlugin(CaptureBridgePlugin.class);
        super.onCreate(savedInstanceState);
        if (savedInstanceState == null) takeSharedText(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        takeSharedText(intent);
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
