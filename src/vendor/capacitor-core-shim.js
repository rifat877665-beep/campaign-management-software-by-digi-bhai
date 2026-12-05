/* Campaign Management Software by Digi Bhai — Capacitor core ESM shim (v2.3.3)
   ===========================================================================
   The vendored GoogleAuth plugin (src/vendor/google-auth/, fork of
   @codetrix-studio/capacitor-google-auth@3.4.0-rc.4 dist/esm) imports
   '@capacitor/core'. The app has NO bundler and no importmap (an inline
   <script type="importmap"> would be blocked by the Content-Security-Policy
   in index.html), so the fork imports this shim by relative path instead.

   - On Android/Capacitor the runtime injects the real window.Capacitor
     bridge into the WebView, so registerPlugin() here just delegates to it
     (native GoogleAuth binds through the vendored Java file).
   - On Electron/web there is no window.Capacitor: this shim is never
     imported there (google-auth-loader.js skips the import), so the PC app
     is unaffected — window.Capacitor stays absent and the platform checks
     (store.js / sync-firebase.js isCapacitorEnv) keep working.
   - WebPlugin is a minimal stand-in for @capacitor/core's class: the web
     fallback (GoogleAuthWeb) is only instantiated when no native
     implementation exists, which never happens on Android. It only needs
     the listener API used by the vendored web.js. */
'use strict';

export function registerPlugin(name, jsImplementations) {
  if (typeof window === 'undefined' || !window.Capacitor || typeof window.Capacitor.registerPlugin !== 'function') {
    throw new Error('Capacitor runtime is not available (registerPlugin ' + name + ')');
  }
  return window.Capacitor.registerPlugin(name, jsImplementations);
}

export class WebPlugin {
  constructor() {
    this.listeners = {};
    this.windowListeners = {};
  }
  addListener(eventName, listenerFunc) {
    if (!this.listeners[eventName]) this.listeners[eventName] = [];
    this.listeners[eventName].push(listenerFunc);
    const self = this;
    return Promise.resolve({
      remove: async function () {
        const arr = self.listeners[eventName] || [];
        const i = arr.indexOf(listenerFunc);
        if (i >= 0) arr.splice(i, 1);
      }
    });
  }
  removeAllListeners() {
    this.listeners = {};
    this.windowListeners = {};
    return Promise.resolve();
  }
  notifyListeners(eventName, data) {
    const arr = this.listeners[eventName] || [];
    arr.forEach(fn => { try { fn(data); } catch (e) { /* ignore */ } });
  }
  hasListeners(eventName) {
    return !!((this.listeners[eventName] || []).length);
  }
  addWindowListener(handle) {
    if (handle && handle.windowEventName) this.windowListeners[handle.windowEventName] = handle;
  }
  removeWindowListener(handle) {
    if (handle && handle.windowEventName) delete this.windowListeners[handle.windowEventName];
  }
}
