package com.codetrixstudio.capacitor.GoogleAuth;

/*
 * VENDORED FORK — Campaign Management Software by Digi Bhai (v2.3.3)
 * Source: @codetrix-studio/capacitor-google-auth@3.4.0-rc.4
 * (verified byte-identical to the published npm tarball before patching).
 * The plugin is vendored as a single file because the app has no npm
 * Android plugin install step in its manual aapt2 build pipeline.
 * FORK PATCHES (v2.3.3):
 *  (1) getAuthToken() scope "oauth2:profile email" gains the Drive scopes
 *      https://www.googleapis.com/auth/drive.appdata and
 *      https://www.googleapis.com/auth/drive.file, so the native sign-in
 *      also yields an access token the Drive backup/bridge can use.
 *      v2.3.4: the scopes stay, but a token failure NO LONGER fails the
 *      sign-in (see patch 5) — the token is fetched later, with consent UI.
 *  (2) verifyToken()'s Log.d that printed the raw access token is REMOVED
 *      — a raw token must never go to logcat.
 *  (3) The R import originally pointed at the APP module's R
 *      (com.digibhai.campaignmanager.R) instead of the plugin library's
 *      generated R, because this file now compiles inside the app module.
 *      SUPERSEDED by (4) — the import is gone.
 *  (4) server_client_id is resolved by NAME at runtime
 *      (Resources.getIdentifier), NOT via R.string.server_client_id:
 *      the APK reuses the frozen v2.1.4 dex, whose R class predates that
 *      string (added in v2.3.3) — the R constant does not exist at
 *      runtime and initialize() would fail with NoSuchFieldError.
 *      The value still comes from res/values/strings.xml either way.
 * FORK PATCHES (v2.3.4):
 *  (5) signInResult() NO LONGER rejects when the Drive access token
 *      cannot be fetched: getAuthToken() is silent (4th arg false — NO
 *      consent UI can ever appear), so when the user never consented to
 *      the Drive scopes the bundle carries KEY_INTENT instead of
 *      KEY_AUTHTOKEN and the whole sign-in used to reject with the
 *      generic "Something went wrong while retrieving access token" —
 *      even though the idToken (all Firebase needs) was already in hand.
 *      This was the live v2.3.3 failure (picker appears, account tapped,
 *      generic red error). Now the sign-in resolves with the idToken and
 *      an empty accessToken + driveTokenMissing=true; the Drive token is
 *      fetched later by requestDriveToken() (patch 6), which CAN show the
 *      consent UI. getAuthToken() now also throws the sentinel
 *      "drive-consent-required" when the bundle has no token, so
 *      refresh() can reject with that code instead of a bare message.
 *  (6) NEW @PluginMethod requestDriveToken(): calls
 *      AccountManager.getAuthToken() WITH the Activity, so the KEY_INTENT
 *      consent screen appears when the user has not granted the Drive
 *      scopes yet. The token is verified off the main thread (network
 *      I/O must never run on it) and resolved as
 *      { accessToken, expires, expiresIn }. JS calls it from the Drive
 *      backup/bridge flow only — never during sign-in.
 * FORK PATCH (v2.4.4):
 *  (7) DRIVE_AUTH_TOKEN_TYPE gains the full Drive scope
 *      https://www.googleapis.com/auth/drive: the bridge must read
 *      command files written by Mumax (a DIFFERENT OAuth client), and
 *      drive.file only sees files this app created or opened — with
 *      drive.file alone the bridge cycle always listed 0 files and
 *      "succeeded" with nothing done. drive.readonly + drive.file is
 *      not enough either: the bridge must also write result files and
 *      delete command files it did not create. Existing tokens do NOT
 *      gain the new scope automatically — the user must re-link Google
 *      once (the app detects the missing scope and says so).
 * If the upstream plugin is ever updated, re-apply (1), (2), (4), (5), (6), (7) to the new file.
 */

import android.accounts.Account;
import android.accounts.AccountManager;
import android.accounts.AccountManagerCallback;
import android.accounts.AccountManagerFuture;
import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.util.Log;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.signin.GoogleSignIn;
import com.google.android.gms.auth.api.signin.GoogleSignInAccount;
import com.google.android.gms.auth.api.signin.GoogleSignInClient;
import com.google.android.gms.auth.api.signin.GoogleSignInOptions;
import com.google.android.gms.common.api.ApiException;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import com.google.android.gms.tasks.OnSuccessListener;
import com.google.android.gms.tasks.OnFailureListener;

@CapacitorPlugin()
public class GoogleAuth extends Plugin {
  private final static String VERIFY_TOKEN_URL = "https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=";
  private final static String FIELD_TOKEN_EXPIRES_IN = "expires_in";
  private final static String FIELD_ACCESS_TOKEN = "accessToken";
  private final static String FIELD_TOKEN_EXPIRES = "expires";
  // FORK (v2.3.4, patches 5-6): Drive scopes, shared by getAuthToken()
  // (silent, sign-in path) and requestDriveToken() (with consent UI).
  // FORK (v2.4.4, patch 7): full Drive scope added — the bridge must
  // read command files written by Mumax (a different OAuth client);
  // drive.file alone never lists those files.
  private final static String DRIVE_AUTH_TOKEN_TYPE = "oauth2:profile email https://www.googleapis.com/auth/drive.appdata https://www.googleapis.com/auth/drive.file https://www.googleapis.com/auth/drive";
  // Sentinel thrown by getAuthToken() when AccountManager has no token to
  // give silently (user never consented — bundle carries KEY_INTENT).
  private final static String DRIVE_CONSENT_REQUIRED = "drive-consent-required";

  // see https://developers.google.com/android/reference/com/google/android/gms/auth/api/signin/GoogleSignInStatusCodes#SIGN_IN_CANCELLED
  private final static int SIGN_IN_CANCELLED = 12501;

  public static final int KAssumeStaleTokenSec = 60;

  private GoogleSignInClient googleSignInClient;

  public void loadSignInClient (String clientId, boolean forceCodeForRefreshToken, String[] scopeArray) {
    GoogleSignInOptions.Builder googleSignInBuilder = new GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
      .requestIdToken(clientId)
      .requestEmail();

    if (forceCodeForRefreshToken) {
      googleSignInBuilder.requestServerAuthCode(clientId, true);
    }

    Scope[] scopes = new Scope[scopeArray.length - 1];
    Scope firstScope = new Scope(scopeArray[0]);
    for (int i = 1; i < scopeArray.length; i++) {
      scopes[i - 1] = new Scope(scopeArray[i]);
    }
    googleSignInBuilder.requestScopes(firstScope, scopes);

    GoogleSignInOptions googleSignInOptions = googleSignInBuilder.build();
    googleSignInClient = GoogleSignIn.getClient(this.getContext(), googleSignInOptions);
  }

  @Override
  public void load() {}

  @PluginMethod()
  public void signIn(PluginCall call) {
    Intent signInIntent = googleSignInClient.getSignInIntent();
    startActivityForResult(call, signInIntent, "signInResult");
  }

  @ActivityCallback
  protected void signInResult(PluginCall call, ActivityResult result) {
    if (call == null) return;

    Task<GoogleSignInAccount> completedTask = GoogleSignIn.getSignedInAccountFromIntent(result.getData());

    try {
      GoogleSignInAccount account = completedTask.getResult(ApiException.class);

      // The accessToken is retrieved by executing a network request against the Google API, so it needs to run in a thread
      ExecutorService executor = Executors.newSingleThreadExecutor();
      executor.execute(() -> {
        // FORK (v2.3.4, patch 5): the Drive access token is OPTIONAL for
        // sign-in — Firebase only needs the idToken, which is already in
        // hand. getAuthToken() is silent (no consent UI can ever appear),
        // so when the user never consented to the Drive scopes it fails
        // (KEY_INTENT instead of KEY_AUTHTOKEN) and used to reject the
        // WHOLE sign-in. Now resolve with the idToken and an empty
        // accessToken + driveTokenMissing=true; JS fetches the Drive token
        // later via requestDriveToken(), which CAN show the consent UI.
        String accessToken = "";
        long expires = 0;
        int expiresIn = 0;
        boolean driveTokenMissing = false;
        try {
          JSONObject accessTokenObject = getAuthToken(account.getAccount(), true);
          accessToken = accessTokenObject.getString(FIELD_ACCESS_TOKEN);
          expires = accessTokenObject.getLong(FIELD_TOKEN_EXPIRES);
          expiresIn = accessTokenObject.getInt(FIELD_TOKEN_EXPIRES_IN);
        } catch (Exception e) {
          // No raw token is ever logged (fork patch 2).
          Log.w("GoogleAuth", "Drive access token not available at sign-in (sign-in continues with idToken only): " + e.getMessage());
          driveTokenMissing = true;
        }

        try {
          JSObject authentication = new JSObject();
          authentication.put("idToken", account.getIdToken());
          authentication.put(FIELD_ACCESS_TOKEN, accessToken);
          authentication.put(FIELD_TOKEN_EXPIRES, expires);
          authentication.put(FIELD_TOKEN_EXPIRES_IN, expiresIn);
          authentication.put("driveTokenMissing", driveTokenMissing);

          JSObject user = new JSObject();
          user.put("serverAuthCode", account.getServerAuthCode());
          user.put("idToken", account.getIdToken());
          user.put("authentication", authentication);

          user.put("name", account.getDisplayName());
          // Deprecated: Use `user` instead of `displayName`
          user.put("displayName", account.getDisplayName());
          user.put("email", account.getEmail());
          user.put("familyName", account.getFamilyName());
          user.put("givenName", account.getGivenName());
          user.put("id", account.getId());
          user.put("imageUrl", account.getPhotoUrl());

          call.resolve(user);
        } catch (Exception e) {
          e.printStackTrace();
          call.reject("Something went wrong while building the sign-in result", e);
        }
      });
    } catch (ApiException e) {
      if (SIGN_IN_CANCELLED == e.getStatusCode()) {
        call.reject("The user canceled the sign-in flow.", "" + e.getStatusCode());
      } else {
        call.reject("Something went wrong", "" + e.getStatusCode());
      }
    }
  }

  @PluginMethod()
  public void refresh(final PluginCall call) {
    GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
    if (account == null) {
      call.reject("User not logged in.");
    } else {
      try {
        JSONObject accessTokenObject = getAuthToken(account.getAccount(), true);

        JSObject authentication = new JSObject();
        authentication.put("idToken", account.getIdToken());
        authentication.put(FIELD_ACCESS_TOKEN, accessTokenObject.get(FIELD_ACCESS_TOKEN));
        authentication.put("refreshToken", "");
        call.resolve(authentication);
      } catch(Exception e){
        e.printStackTrace();
        // FORK (v2.3.4, patch 5): surface the consent case distinctly —
        // JS can then offer requestDriveToken() (consent UI) instead of
        // showing the same generic message again.
        if (DRIVE_CONSENT_REQUIRED.equals(e.getMessage())) {
          call.reject("Something went wrong while retrieving access token", DRIVE_CONSENT_REQUIRED, e);
        } else {
          call.reject("Something went wrong while retrieving access token", e);
        }
      }
    }
  }

  // FORK (v2.3.4, patch 6): Drive access token WITH a consent UI.
  // Unlike getAuthToken() (silent), this passes the Activity, so when the
  // user has not granted the Drive scopes yet AccountManager shows
  // Google's consent screen (the KEY_INTENT in the silent bundle) instead
  // of failing. Called from the Drive backup/bridge flow only — never
  // during sign-in. The token is verified off the main thread: verifyToken()
  // does network I/O, which must never run on the main thread.
  @PluginMethod()
  public void requestDriveToken(final PluginCall call) {
    GoogleSignInAccount account = GoogleSignIn.getLastSignedInAccount(getContext());
    if (account == null) {
      call.reject("User not logged in.");
      return;
    }
    Activity activity = getActivity();
    if (activity == null) {
      call.reject("Something went wrong while retrieving access token", DRIVE_CONSENT_REQUIRED, (Exception) null);
      return;
    }
    AccountManager manager = AccountManager.get(getContext());
    manager.getAuthToken(account.getAccount(), DRIVE_AUTH_TOKEN_TYPE, null, activity,
      new AccountManagerCallback<Bundle>() {
        @Override
        public void run(AccountManagerFuture<Bundle> future) {
          ExecutorService executor = Executors.newSingleThreadExecutor();
          executor.execute(() -> {
            try {
              Bundle bundle = future.getResult();
              String authToken = bundle.getString(AccountManager.KEY_AUTHTOKEN);
              if (authToken == null) {
                call.reject("Something went wrong while retrieving access token", DRIVE_CONSENT_REQUIRED, (Exception) null);
                return;
              }
              JSONObject verified = verifyToken(authToken);
              JSObject authentication = new JSObject();
              authentication.put(FIELD_ACCESS_TOKEN, verified.get(FIELD_ACCESS_TOKEN));
              authentication.put(FIELD_TOKEN_EXPIRES, verified.get(FIELD_TOKEN_EXPIRES));
              authentication.put(FIELD_TOKEN_EXPIRES_IN, verified.get(FIELD_TOKEN_EXPIRES_IN));
              call.resolve(authentication);
            } catch (Exception e) {
              e.printStackTrace();
              if (DRIVE_CONSENT_REQUIRED.equals(e.getMessage())) {
                call.reject("Something went wrong while retrieving access token", DRIVE_CONSENT_REQUIRED, e);
              } else {
                call.reject("Something went wrong while retrieving access token", e);
              }
            }
          });
        }
      }, null);
  }

  @PluginMethod()
  public void signOut(final PluginCall call) {
    googleSignInClient.signOut()
      .addOnSuccessListener(getActivity(), new OnSuccessListener<Void>() {
        @Override
          public void onSuccess(Void aVoid) {
            call.resolve();
          }
      })
      .addOnFailureListener(getActivity(), new OnFailureListener() {
        @Override
          public void onFailure(Exception e) {
            call.reject("Sign out failed", e);
          }
      });
  }

  // FORK (v2.3.3, patch 4): resolve server_client_id by name, not via the
  // R constant — the frozen v2.1.4 dex's R class has no such field (see
  // header note (4)). Returns "" when the string is absent; initialize()
  // then falls back to the clientId passed from JS/config.
  private String getServerClientIdString() {
    try {
      int id = this.getContext().getResources().getIdentifier(
          "server_client_id", "string", this.getContext().getPackageName());
      if (id != 0) return this.getContext().getString(id);
    } catch (Exception ignored) {}
    return "";
  }

  @PluginMethod()
  public void initialize(final PluginCall call) {
    // get data from config
    String configClientId = getConfig().getString("androidClientId",
      getConfig().getString("clientId", getServerClientIdString()));
    boolean configForceCodeForRefreshToken = getConfig().getBoolean("forceCodeForRefreshToken", false);
    // need to get this as string so as to standardize with data from plugin call
    String configScopeArray = getConfig().getString("scopes", new String());

    // get client id from plugin call, fallback to be client id from config
    String clientId = call.getData().getString("clientId", configClientId);
    // get forceCodeForRefreshToken from call, fallback to be from config
    boolean forceCodeForRefreshToken = call.getData().getBoolean("grantOfflineAccess", configForceCodeForRefreshToken);
    // get scopes from call, fallback to be from config
    String scopesStr = call.getData().getString("scopes", configScopeArray);
    // replace all the symbols from parsing array as string
    // leaving only scopes delimited by commas
    String replacedScopesStr = scopesStr
      .replaceAll("[\"\\[\\] ]", "")
      // this is for scopes that are in the form of a url
      .replace("\\", "");

    // scope to be in the form of an array
    String[] scopeArray = replacedScopesStr.split(",");

    loadSignInClient(clientId, forceCodeForRefreshToken, scopeArray);
    call.resolve();
  }

  // Logic to retrieve accessToken, see https://github.com/EddyVerbruggen/cordova-plugin-googleplus/blob/master/src/android/GooglePlus.java
  private JSONObject getAuthToken(Account account, boolean retry) throws Exception {
    AccountManager manager = AccountManager.get(getContext());
    AccountManagerFuture<Bundle> future = manager.getAuthToken(account, DRIVE_AUTH_TOKEN_TYPE, null, false, null, null); // FORK (v2.3.3): Drive scopes added — see header note (1)
    Bundle bundle = future.getResult();
    String authToken = bundle.getString(AccountManager.KEY_AUTHTOKEN);
    // FORK (v2.3.4, patch 5): no token in the bundle means AccountManager
    // wants to show a consent UI (KEY_INTENT) — silent fetch can never
    // satisfy that. Throw the sentinel instead of letting verifyToken(null)
    // fail obscurely on a "...?access_token=null" request.
    if (authToken == null) {
      throw new IOException(DRIVE_CONSENT_REQUIRED);
    }
    try {
      return verifyToken(authToken);
    } catch (IOException e) {
      if (retry) {
        manager.invalidateAuthToken("com.google", authToken);
        return getAuthToken(account, false);
      } else {
        throw e;
      }
    }
  }

  private JSONObject verifyToken(String authToken) throws IOException, JSONException {
    URL url = new URL(VERIFY_TOKEN_URL + authToken);
    HttpURLConnection urlConnection = (HttpURLConnection) url.openConnection();
    urlConnection.setInstanceFollowRedirects(true);
    String stringResponse = fromStream(new BufferedInputStream(urlConnection.getInputStream()));
    /* expecting:
    {
      "issued_to": "xxxxxx-xxxxxxxxxxxxxxx.apps.googleusercontent.com",
      "audience": "xxxxxx-xxxxxxxxxxxxxxxx.apps.googleusercontent.com",
      "user_id": "xxxxxxxxxxxxxxxxxxxx",
      "scope": "https://www.googleapis.com/auth/userinfo.email openid https://www.googleapis.com/auth/userinfo.profile",
      "expires_in": 3220,
      "email": "xxxxxxx@xxxxx.com",
      "verified_email": true,
      "access_type": "online"
     }
    */

    // FORK (v2.3.3): raw access token must never be logged — Log.d removed, see header note (2).
    JSONObject jsonResponse = new JSONObject(stringResponse);
    int expires_in = jsonResponse.getInt(FIELD_TOKEN_EXPIRES_IN);
    if (expires_in < KAssumeStaleTokenSec) {
      throw new IOException("Auth token soon expiring.");
    }
    jsonResponse.put(FIELD_ACCESS_TOKEN, authToken);
    jsonResponse.put(FIELD_TOKEN_EXPIRES, expires_in + (System.currentTimeMillis() / 1000));
    return jsonResponse;
  }

  private static String fromStream(InputStream is) throws IOException {
    BufferedReader reader = new BufferedReader(new InputStreamReader(is));
    StringBuilder sb = new StringBuilder();
    String line;
    while ((line = reader.readLine()) != null) {
      sb.append(line).append("\n");
    }
    reader.close();
    return sb.toString();
  }
}
