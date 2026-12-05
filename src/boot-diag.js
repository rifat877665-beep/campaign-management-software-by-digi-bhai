/* CM Software — startup watchdog (v2.2.0)
   If the app's own scripts fail to boot (dead WebView, blocked script, bad
   local-server load), the user must NEVER see a dead blank screen. This file
   runs before app.js: it collects early errors and, if the app has not
   signalled ready within 10 s, shows a Bangla diagnostics overlay with the
   real device info and recovery steps. No dependencies, no network.
   v2.2.0: overlay also shows the app version + Android/WebView versions and
   has a "Copy diagnostics" button so the user can paste it to support. */
(function () {
  'use strict';
  var errors = [];
  var startedAt = Date.now();
  window.__CMSDB_ERRORS__ = errors;
  window.addEventListener('error', function (e) {
    try { errors.push((e.message || 'error') + (e.filename ? ' @ ' + e.filename + ':' + (e.lineno || '?') : '')); } catch (_) {}
  });
  window.addEventListener('unhandledrejection', function (e) {
    try { errors.push('promise: ' + (e.reason && e.reason.message ? e.reason.message : String(e.reason))); } catch (_) {}
  });

  function parseUA(ua) {
    var android = (ua.match(/Android ([\d.]+)/) || [])[1] || 'unknown';
    var chrome = (ua.match(/Chrome\/([\d.]+)/) || [])[1] || '';
    var ver = (ua.match(/Version\/([\d.]+)/) || [])[1] || chrome;
    return { android: android, webview: ver || 'unknown' };
  }

  function appVersion() {
    try {
      var el = document.getElementById('verTxt');
      if (el && el.textContent) return el.textContent.replace('Version', '').trim();
    } catch (_) {}
    return 'unknown';
  }

  function info() {
    var ua = '', href = '', on = true;
    try { ua = navigator.userAgent || ''; } catch (_) {}
    try { href = location.href || ''; } catch (_) {}
    try { on = navigator.onLine; } catch (_) {}
    var p = parseUA(ua);
    return { ua: ua, href: href, online: on, errors: errors.slice(-5), ms: Date.now() - startedAt, version: appVersion(), android: p.android, webview: p.webview };
  }

  function diagText(d) {
    return 'App version: ' + d.version + '\nAndroid: ' + d.android + '\nWebView: ' + d.webview +
      '\nURL: ' + d.href + '\nOnline: ' + (d.online ? 'yes' : 'no') + '\nWaited: ' + d.ms + ' ms\nUA: ' + d.ua +
      (d.errors.length ? '\nErrors:\n' + d.errors.join('\n') : '\nErrors: none');
  }

  function show() {
    if (document.getElementById('cmsdb-bootdiag')) return;
    if (window.__CMSDB_READY__) return;
    var d = info();
    var ov = document.createElement('div');
    ov.id = 'cmsdb-bootdiag';
    ov.setAttribute('style', 'position:fixed;inset:0;z-index:9999;background:#0B1F4E;color:#fff;font-family:sans-serif;padding:24px 20px;overflow:auto;box-sizing:border-box');
    var errHtml = d.errors.length
      ? '<p style="color:#ffb4ab;font-size:13px;word-break:break-word">' + d.errors.map(function (x) { return x.replace(/</g, '&lt;'); }).join('<br>') + '</p>'
      : '<p style="color:#9fe8b8;font-size:13px">কোনো জাভাস্ক্রিপ্ট ত্রুটি ধরা পড়েনি — অ্যাপটি লোড হতে পারছে না।</p>';
    ov.innerHTML =
      '<h1 style="font-size:20px;margin:0 0 6px">⚠️ অ্যাপটি খুলছে না / App failed to start</h1>' +
      '<p style="color:#dbe4ff;line-height:1.7;margin:0 0 12px">অ্যাপের মূল পাতাটি লোড হতে পারেনি। নিচের ধাপগুলো একে একে করে দেখুন — সাধারণত ২ নম্বর ধাপেই ঠিক হয়ে যায়।</p>' +
      '<ol style="line-height:1.9;padding-left:20px;margin:0 0 14px">' +
      '<li><b>অ্যাপের ডেটা মুছুন (শুধু হিস্ট্রি নয়):</b> ফোনের Settings → Apps → CM Software → Storage → <b>Clear storage</b> → অ্যাপটি আবার খুলুন।</li>' +
      '<li><b>Android System WebView আপডেট করুন:</b> Play Store-এ গিয়ে “Android System WebView” খুঁজে Update করুন, তারপর ফোন রিস্টার্ট করুন।</li>' +
      '<li>ফোন রিস্টার্ট করে আবার চেষ্টা করুন।</li>' +
      '<li>তাতেও না হলে APK-টি আনইনস্টল করে আবার ইনস্টল করুন (লগইন করলে আপনার ডেটা Firebase থেকে ফিরে আসবে)।</li>' +
      '</ol>' +
      '<button id="cmsdb-retry" style="background:#006CFF;color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer">🔄 আবার চেষ্টা করুন / Retry</button>' +
      ' <button id="cmsdb-copy" style="background:transparent;border:1px solid #5b7bb8;color:#dbe4ff;border-radius:10px;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer">📋 তথ্য কপি করুন</button>' +
      '<h2 style="font-size:14px;margin:18px 0 6px;color:#9fb4ff">ডায়াগনস্টিক তথ্য (সাপোর্টকে পাঠালে সাহায্য হবে)</h2>' +
      '<pre id="cmsdb-diagtext" style="background:rgba(0,0,0,.35);border-radius:10px;padding:12px;font-size:11.5px;white-space:pre-wrap;word-break:break-word">' + diagText(d).replace(/</g, '&lt;') + '</pre>' +
      errHtml;
    document.body.appendChild(ov);
    var btn = document.getElementById('cmsdb-retry');
    if (btn) btn.addEventListener('click', function () { location.reload(); });
    var copyBtn = document.getElementById('cmsdb-copy');
    if (copyBtn) copyBtn.addEventListener('click', function () {
      var t = document.getElementById('cmsdb-diagtext').textContent;
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(t).then(function () { alert('কপি হয়েছে'); }, function () { alert(t); });
      } else { alert(t); }
    });
  }

  function check() {
    try {
      if (window.__CMSDB_READY__) return;
      var view = document.getElementById('view');
      if (view && view.children.length > 0) return; // rendered — booted fine
      show();
    } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () { setTimeout(check, 10000); });
  } else {
    setTimeout(check, 10000);
  }
  // If the app boots late, the overlay (if any) is removed by app.js via __CMSDB_READY__.
})();
