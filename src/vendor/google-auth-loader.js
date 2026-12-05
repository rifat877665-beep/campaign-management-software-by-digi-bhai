/* Campaign Management Software by Digi Bhai — native GoogleAuth loader (v2.3.3)
   ===========================================================================
   Loads the vendored GoogleAuth plugin (src/vendor/google-auth/, fork of
   @codetrix-studio/capacitor-google-auth@3.4.0-rc.4) and exposes it as
   window.GoogleAuthNative for sync-firebase.js. This is a <script
   type="module">, so it runs after parsing, before DOMContentLoaded.

   - Android/Capacitor: the Capacitor runtime already injected
     window.Capacitor into the WebView; importing the plugin registers it
     (registerPlugin binds the native Java implementation) and
     window.GoogleAuthNative becomes the plugin proxy. No Capacitor UMD
     file is vendored or loaded — the runtime supplies the bridge.
   - Electron (PC) / web: window.Capacitor is absent, so the import is
     skipped entirely — window.GoogleAuthNative stays null and nothing is
     logged as an error. The PC keeps its signInWithPopup flow and the
     platform checks (window.Capacitor) keep working.
   - window.GoogleAuthNativeReady is a promise for the plugin (or null):
     sync-firebase.js awaits it when native login is requested, so a tap
     before this module ran still works. */
window.GoogleAuthNative = null;
window.GoogleAuthNativeReady = (async function () {
  try {
    if (typeof window === 'undefined' || !window.Capacitor) return null;
    const m = await import('./google-auth/index.js');
    window.GoogleAuthNative = (m && m.GoogleAuth) || null;
    return window.GoogleAuthNative;
  } catch (e) {
    console.warn('GoogleAuth native plugin could not be loaded — web sign-in will be used.', e);
    window.GoogleAuthNative = null;
    return null;
  }
})();
