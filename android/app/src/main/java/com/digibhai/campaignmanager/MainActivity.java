package com.digibhai.campaignmanager;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.codetrixstudio.capacitor.GoogleAuth.GoogleAuth;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * CM Software — MainActivity (v2.2.0)
 *
 * Fallback for the "app won't open" failure: if the Capacitor page
 * (https://localhost/) never finishes loading — dead/outdated System
 * WebView, corrupted WebView data — the user used to get a dead screen.
 * Now, a few seconds after a load error, we load the bundled diagnostics
 * page straight from the APK assets
 * (file:///android_asset/public/error.html), which does NOT need the local
 * server at all. The page shows the real error info and Bangla recovery
 * steps (clear app storage, update Android System WebView, restart).
 * The delayed progress check avoids false positives from sub-resource
 * errors (a failed font/image must never nuke a healthy page).
 * v2.2.0: pass the app version + the failing URL to error.html (?v&url)
 * so the diagnostics page can show them.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        /* v2.3.3 (A) — vendored GoogleAuth plugin, registered BEFORE
           super.onCreate (which builds the bridge): `cap sync` only
           discovers plugins from node_modules, so capacitor.plugins.json
           stays [] and PluginManager would never load this class. Without
           this line the JS plugin proxy has no native implementation and
           native sign-in fails. The class is the vendored fork at
           android/app/src/main/java/com/codetrixstudio/.../GoogleAuth.java. */
        registerPlugin(GoogleAuth.class);
        super.onCreate(savedInstanceState);
        getBridge().addWebViewListener(new WebViewListener() {
            private long loadStartMs = 0;
            private boolean pageLoaded = false;

            @Override
            public void onPageStarted(WebView webView) {
                loadStartMs = System.currentTimeMillis();
                pageLoaded = false;
            }

            @Override
            public void onPageLoaded(WebView webView) {
                pageLoaded = true;
            }

            @Override
            public void onReceivedError(WebView webView) {
                final WebView wv = webView;
                final long errAt = System.currentTimeMillis();
                new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        try {
                            // Only fall back if the main page genuinely never
                            // loaded: the page is still unfinished 4 s after
                            // the error, and the error is from a recent load.
                            if (pageLoaded) return;
                            if (wv.getProgress() >= 100) return;
                            if (errAt - loadStartMs > 30000) return;
                            String url = wv.getUrl();
                            if (url == null) return;
                            if (url.startsWith("http://localhost") || url.startsWith("https://localhost")) {
                                String fallback = "file:///android_asset/public/error.html?v=2.7.5-phase2-gate3prep&url="
                                        + java.net.URLEncoder.encode(url, "UTF-8");
                                wv.loadUrl(fallback);
                            }
                        } catch (Exception ignored) {
                            // Diagnostics must never crash the app.
                        }
                    }
                }, 4000);
            }
        });
    }
}
