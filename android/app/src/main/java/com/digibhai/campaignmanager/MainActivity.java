package com.digibhai.campaignmanager;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

/**
 * CM Software — MainActivity (v2.1.2)
 *
 * Fallback for the "app won't open" failure (v2.1.1): if the Capacitor local
 * server page (http://localhost/) never finishes loading — dead/outdated
 * System WebView, corrupted WebView data — the user used to get a dead
 * error screen. Now, a few seconds after a load error, we load the bundled
 * diagnostics page straight from the APK assets
 * (file:///android_asset/public/error.html), which does NOT need the local
 * server at all. The page shows the real error info and Bangla recovery
 * steps (clear app storage, update Android System WebView, restart).
 * The delayed progress check avoids false positives from sub-resource
 * errors (a failed font/image must never nuke a healthy page).
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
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
                                wv.loadUrl("file:///android_asset/public/error.html");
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
