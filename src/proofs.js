'use strict';
/* Campaign Management Software by Digi Bhai — পেমেন্ট প্রুফ (v2.2.0 Phase B)
   LOCAL-ONLY v1: প্রুফ (পেমেন্টের ছবি) কখনো সিঙ্ক হয় না, কখনো db-তে
   ঢোকে না, কখনো .itcb ব্যাকআপে যায় না।
   - Electron: main.js `proofs/` ফোল্ডারে (app userData) JPEG ফাইল হিসেবে।
   - Capacitor/ওয়েব: আলাদা localStorage key `cmsdb_proofs`-এ (db-র
     `cmsdb_v2` key থেকে সম্পূর্ণ আলাদা)।
   ছবি attach করার সময় max 480px JPEG (q 0.55)-এ ছোট করা হয়, যাতে
   স্টোরেজ ছোট থাকে। এই মডিউলে শুধু pure/storage লজিক — কোনো গণিত নেই,
   core.js ছোঁয়া হয়নি। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Proofs = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PROOF_LS_KEY = 'cmsdb_proofs'; // db-র key (cmsdb_v2) থেকে আলাদা — ইচ্ছাকৃত
  var MAX_DIM = 480;
  var JPEG_QUALITY = 0.55;
  var ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

  function isValidTxId(id) { return typeof id === 'string' && ID_RE.test(id); }
  function isValidProofId(id) { return typeof id === 'string' && ID_RE.test(id); }
  function newProofId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  // Electron ফোল্ডারে সংরক্ষণের ফাইলনাম — txId/proofId যাচাই করা থাকে,
  // তাই path traversal (../) অসম্ভব।
  function proofFileName(txId, proofId) {
    if (!isValidTxId(txId) || !isValidProofId(proofId)) throw new Error('invalid proof id');
    return txId + '_' + proofId + '.jpg';
  }

  /* ব্রাউজার/ফোনে ছবি ছোট করা: data URL → max 480px JPEG data URL।
     Node-এ document নেই — সেখানে এই ফাংশন ডাকা হয় না (Electron-এ
     main process-এও নয়; শুধু renderer-এ)। */
  function downscaleDataUrl(dataUrl) {
    return new Promise(function (resolve, reject) {
      if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/') !== 0) {
        reject(new Error('not an image')); return;
      }
      var img = new Image();
      img.onload = function () {
        try {
          var scale = Math.min(1, MAX_DIM / Math.max(img.naturalWidth, img.naturalHeight));
          var w = Math.max(1, Math.round(img.naturalWidth * scale));
          var h = Math.max(1, Math.round(img.naturalHeight * scale));
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(cv.toDataURL('image/jpeg', JPEG_QUALITY));
        } catch (e) { reject(e); }
      };
      img.onerror = function () { reject(new Error('could not read image')); };
      img.src = dataUrl;
    });
  }

  /* ওয়েব/Capacitor স্টোরেজ: localStorage-এ { txId: [{id, dataUrl}] }।
     storage ইনজেক্ট করা যায় (টেস্টে fake storage)। */
  function WebProofStore(storage) {
    this.storage = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
  }
  WebProofStore.prototype._readAll = function () {
    try {
      var raw = this.storage ? this.storage.getItem(PROOF_LS_KEY) : null;
      var o = raw ? JSON.parse(raw) : {};
      return o && typeof o === 'object' ? o : {};
    } catch (e) { return {}; }
  };
  WebProofStore.prototype._writeAll = function (all) {
    if (this.storage) this.storage.setItem(PROOF_LS_KEY, JSON.stringify(all));
  };
  WebProofStore.prototype.list = function (txId) {
    if (!isValidTxId(txId)) return [];
    var arr = this._readAll()[txId];
    return Array.isArray(arr) ? arr.filter(function (p) { return p && isValidProofId(p.id); }) : [];
  };
  WebProofStore.prototype.count = function (txId) { return this.list(txId).length; };
  WebProofStore.prototype.add = function (txId, dataUrl) {
    if (!isValidTxId(txId)) throw new Error('invalid tx id');
    if (typeof dataUrl !== 'string' || dataUrl.indexOf('data:image/jpeg') !== 0) throw new Error('proof must be a JPEG data URL');
    var all = this._readAll();
    var arr = Array.isArray(all[txId]) ? all[txId] : [];
    var p = { id: newProofId(), dataUrl: dataUrl };
    arr.push(p); all[txId] = arr; this._writeAll(all);
    return p;
  };
  WebProofStore.prototype.remove = function (txId, proofId) {
    if (!isValidTxId(txId) || !isValidProofId(proofId)) return false;
    var all = this._readAll();
    var arr = Array.isArray(all[txId]) ? all[txId] : [];
    var next = arr.filter(function (p) { return p.id !== proofId; });
    if (next.length === arr.length) return false;
    if (next.length) all[txId] = next; else delete all[txId];
    this._writeAll(all);
    return true;
  };
  // এক কাস্টমারের সব লেনদেন মিলিয়ে মোট প্রুফ সংখ্যা (প্রোফাইলে দেখানোর জন্য)।
  WebProofStore.prototype.countForTxIds = function (txIds) {
    var self = this, total = 0;
    (txIds || []).forEach(function (id) { total += self.count(id); });
    return total;
  };

  return {
    PROOF_LS_KEY: PROOF_LS_KEY, MAX_DIM: MAX_DIM, JPEG_QUALITY: JPEG_QUALITY,
    isValidTxId: isValidTxId, isValidProofId: isValidProofId, newProofId: newProofId,
    proofFileName: proofFileName, downscaleDataUrl: downscaleDataUrl,
    WebProofStore: WebProofStore
  };
});
