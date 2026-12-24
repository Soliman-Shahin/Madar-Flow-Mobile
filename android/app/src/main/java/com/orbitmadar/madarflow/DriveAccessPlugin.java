package com.orbitmadar.madarflow;

import android.accounts.Account;
import android.accounts.AccountManager;
import android.app.Activity;
import android.content.Intent;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationClient;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;

import java.util.Collections;

/**
 * Permission to keep backups in the app's own hidden folder of the person's Google Drive. They
 * agree once; after that Google renews the access without asking. (The Google sign-in plugin only
 * ever asks for the name and e-mail, so its access never opened Drive.)
 */
@CapacitorPlugin(name = "DriveAccess")
public class DriveAccessPlugin extends Plugin {
    private static final Scope APP_FOLDER = new Scope("https://www.googleapis.com/auth/drive.appdata");
    private static final String GOOGLE = "com.google";

    private ActivityResultLauncher<IntentSenderRequest> consent;
    private PluginCall waiting;

    @Override
    public void load() {
        consent = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            this::onConsent
        );
    }

    @PluginMethod
    public void chooseAccount(PluginCall call) {
        startActivityForResult(
            call,
            AccountManager.newChooseAccountIntent(null, null, new String[] { GOOGLE }, null, null, null, null),
            "onAccount"
        );
    }

    @ActivityCallback
    private void onAccount(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        String account = data == null ? null : data.getStringExtra(AccountManager.KEY_ACCOUNT_NAME);
        if (result.getResultCode() != Activity.RESULT_OK || account == null) {
            call.reject("No account was chosen", "CANCELLED");
            return;
        }
        call.resolve(new JSObject().put("account", account));
    }

    /**
     * account: whose Drive. interactive: may ask the person. stale: an access Drive has just refused.
     */
    @PluginMethod
    public void getToken(PluginCall call) {
        String account = call.getString("account");
        if (account == null) {
            call.reject("account is required");
            return;
        }
        AuthorizationClient client = Identity.getAuthorizationClient(getActivity());
        String stale = call.getString("stale");
        if (stale == null) {
            authorize(client, call, account);
        } else {
            client.clearToken(ClearTokenRequest.builder().setToken(stale).build())
                .addOnCompleteListener(done -> authorize(client, call, account));
        }
    }

    private void authorize(AuthorizationClient client, PluginCall call, String account) {
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(Collections.singletonList(APP_FOLDER))
            .setAccount(new Account(account, GOOGLE))
            .build();
        client.authorize(request)
            .addOnSuccessListener(result -> {
                if (!result.hasResolution()) {
                    resolve(call, result);
                } else if (Boolean.TRUE.equals(call.getBoolean("interactive", false))) {
                    if (waiting != null) waiting.reject("Replaced by a newer request", "CANCELLED");
                    waiting = call;
                    consent.launch(new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build());
                } else {
                    call.reject("The person has to agree again", "NEEDS_CONSENT");
                }
            })
            .addOnFailureListener(error -> call.reject("Google did not answer", code(error), error));
    }

    private void onConsent(ActivityResult result) {
        PluginCall call = waiting;
        waiting = null;
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("The person did not agree", "CANCELLED");
            return;
        }
        try {
            resolve(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData()));
        } catch (ApiException error) {
            call.reject("Google did not answer", code(error), error);
        }
    }

    private void resolve(PluginCall call, AuthorizationResult result) {
        // the consent screen lets a person continue with the Drive box unticked
        if (result.getAccessToken() == null || !result.getGrantedScopes().contains(APP_FOLDER.getScopeUri())) {
            call.reject("Drive access was not granted", "NEEDS_CONSENT");
            return;
        }
        call.resolve(new JSObject().put("token", result.getAccessToken()));
    }

    private static String code(Exception error) {
        return error instanceof ApiException ? "GOOGLE_" + ((ApiException) error).getStatusCode() : "GOOGLE";
    }
}
