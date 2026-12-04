'use strict';
/* Campaign Management Software by Digi Bhai — GitHub sync adapter (v2.1.0)
   sync.js-এর ইন্টারফেস বাস্তবায়ন করে: { isConfigured, push, pull, pushSettings, subscribe }
   নীতি:
   - একটি PRIVATE GitHub repo-তে একটাই ফাইল (cmsdb-data.json) পুরো ডাটাবেজ ধরে
     (customers / tx / fund + ব্যবসায়িক সেটিংস + syncMeta tombstones)।
   - GitHub REST Contents API (https://api.github.com) — fetch দিয়ে, কোনো SDK নয়।
   - push: GET ফাইল (content + sha) → Sync.mergeDb দিয়ে রিমোট মার্জ → PUT
     (sha সহ); 409 হলে একবার pull-merge-retry।
   - pull: GET ফাইল → পুরো রিমোট db ফেরায়; sync.js-এর syncNow সেটা mergeDb
     দিয়ে মার্জ করে। ফাইল না থাকলে (404) খালি রিমোট ফেরায় — প্রথম সিঙ্কে
     ফাইল তৈরি হয়।
   - subscribe: ৬০ সেকেন্ডে একবার poll + online/focus-এ poll; ফাইলের sha
     বদলালে onChange-এ রেকর্ড-সারি পাঠায় (Firebase subscribe-এর মতো আকৃতি)।
   - টোকেন নিরাপত্তা (কঠোর নিয়ম): টোকেন শুধু এই ডিভাইসে থাকে — কখনো সিঙ্ক
     হয় না, কখনো .itcb ব্যাকআপে যায় না, কখনো লগ হয় না। এই ফাইল টোকেনকে
     শুধু Authorization হেডারে ব্যবহার করে, আর কোথাও লেখে না।
   - এই ফাইলে কোনো টোকেন/কনফিগ হার্ডকোড নেই; কনফিগ বাইরে থেকে আসে
     (Electron-এ main.js/preload.js-এর IPC, ফোন/ওয়েবে আলাদা localStorage key)। */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.GithubSync = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const FILE_PATH = 'cmsdb-data.json';
  const API_BASE = 'https://api.github.com';
  const POLL_MS = 60000;

  /* UTF-8 নিরাপদ base64 (ব্রাউজার + Node দুটোতেই চলে)। */
  function utf8ToB64(str) {
    const bytes = new TextEncoder().encode(str);
    let bin = '';
    const CHUNK = 8192;
    for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    return btoa(bin);
  }
  function b64ToUtf8(b64) {
    const bin = atob(String(b64).replace(/\s/g, ''));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
  }

  function isConfigured(cfg) {
    return !!(cfg && typeof cfg.owner === 'string' && cfg.owner.trim() &&
      typeof cfg.repo === 'string' && cfg.repo.trim() &&
      typeof cfg.token === 'string' && cfg.token.trim());
  }

  /* সিঙ্কের পেলোড থেকে গোপন কিছু থাকলে ছেঁটে ফেলা (বেল্ট-আর-ব্রেসেস:
     ডিজাইন অনুযায়ী টোকেন db.settings-এ থাকেই না, তবুও এখানে আবার যাচাই)। */
  const SECRET_SETTING_KEYS = ['github', 'githubToken', 'githubConfig', 'githubOwner', 'githubRepo', 'token'];
  function stripForSync(db) {
    const copy = JSON.parse(JSON.stringify(db));
    if (copy && copy.settings && typeof copy.settings === 'object') {
      for (const k of SECRET_SETTING_KEYS) delete copy.settings[k];
    }
    return copy;
  }

  function headers(cfg) {
    return {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + cfg.token,
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json'
    };
  }

  function httpError(status, where) {
    if (status === 401) return new Error('GitHub auth failed — token is wrong or expired (401). Check the token in Settings → Sync.');
    if (status === 403) return new Error('GitHub refused (403) — the token may lack Contents read/write permission on this repo, or the rate limit was hit.');
    if (status === 404) return new Error('GitHub repo not found (404) — check owner/repo spelling, and that the repo is private and the token can see it. (' + where + ')');
    if (status === 422) return new Error('GitHub rejected the request (422) — ' + where + '.');
    return new Error('GitHub request failed (' + status + ') — ' + where + '.');
  }

  /* Test connection: repo আছে কিনা + ফাইল আছে কিনা, আলাদা করে জানায়। */
  async function testConnection(cfg, fetchImpl) {
    const f = fetchImpl || fetch;
    if (!isConfigured(cfg)) return { ok: false, stage: 'config', message: 'Owner, repo name and token — all three are needed.' };
    const repoUrl = API_BASE + '/repos/' + encodeURIComponent(cfg.owner.trim()) + '/' + encodeURIComponent(cfg.repo.trim());
    let r;
    try {
      r = await f(repoUrl, { headers: headers(cfg) });
    } catch (e) { return { ok: false, stage: 'network', message: 'Could not reach GitHub — check the internet. (' + e.message + ')' }; }
    if (r.status === 401) return { ok: false, stage: 'auth', message: 'Token is wrong or expired (401). Make a new token and paste it again.' };
    if (r.status === 403) return { ok: false, stage: 'auth', message: 'Token cannot see this repo (403). The token needs Contents read/write on this repo only.' };
    if (r.status === 404) return { ok: false, stage: 'repo', message: 'Repo not found (404). Check owner/repo spelling — it must be a PRIVATE repo you own or can access.' };
    if (!r.ok) return { ok: false, stage: 'repo', message: 'GitHub error (' + r.status + ') while checking the repo.' };
    const fileUrl = repoUrl + '/contents/' + FILE_PATH;
    let fr;
    try {
      fr = await f(fileUrl, { headers: headers(cfg) });
    } catch (e) { return { ok: false, stage: 'network', message: 'Could not reach GitHub — check the internet. (' + e.message + ')' }; }
    if (fr.status === 404) return { ok: true, stage: 'file-missing', message: 'Repo OK. No sync file yet — it will be created on the first Sync now.' };
    if (!fr.ok) return { ok: false, stage: 'file', message: 'GitHub error (' + fr.status + ') while checking the sync file.' };
    return { ok: true, stage: 'file-exists', message: 'Repo OK and a sync file already exists — press Sync now.' };
  }

  function createAdapter(getDb, cfg, opts) {
    opts = opts || {};
    const fetchImpl = opts.fetch || (typeof fetch !== 'undefined' ? fetch : null);
    const mergeDb = opts.mergeDb ||
      (typeof root !== 'undefined' && root.Sync ? root.Sync.mergeDb : null);
    if (!fetchImpl) throw new Error('No fetch available for GitHub sync.');
    if (!mergeDb) throw new Error('No mergeDb available for GitHub sync.');

    function contentsUrl() {
      return API_BASE + '/repos/' + encodeURIComponent(cfg.owner.trim()) + '/' +
        encodeURIComponent(cfg.repo.trim()) + '/contents/' + FILE_PATH;
    }
    async function ghFetch(url, init) {
      let r;
      try {
        r = await fetchImpl(url, init);
      } catch (e) { throw new Error('Could not reach GitHub — check the internet. (' + e.message + ')'); }
      return r;
    }

    /* ফাইল পড়া: { db, sha } বা { db: null, sha: null } (ফাইল নেই)। */
    async function fetchFile() {
      const r = await ghFetch(contentsUrl(), { headers: headers(cfg) });
      if (r.status === 404) return { db: null, sha: null };
      if (!r.ok) throw httpError(r.status, 'reading the sync file');
      const body = await r.json();
      let db = null;
      try { db = JSON.parse(b64ToUtf8(body.content || '')); } catch (e) { throw new Error('The sync file on GitHub is not valid JSON — it may have been edited by hand.'); }
      return { db, sha: body.sha || null };
    }

    async function putFile(db, sha) {
      const clean = stripForSync(db);
      const payload = {
        message: 'Campaign Management Software by Digi Bhai — sync ' + new Date().toISOString(),
        content: utf8ToB64(JSON.stringify(clean))
      };
      if (sha) payload.sha = sha;
      const r = await ghFetch(contentsUrl(), {
        method: 'PUT', headers: headers(cfg), body: JSON.stringify(payload)
      });
      if (r.status === 409) return { conflict: true };
      if (!r.ok) throw httpError(r.status, 'writing the sync file');
      const body = await r.json().catch(() => ({}));
      return { conflict: false, sha: (body.content && body.content.sha) || null };
    }

    /* sync.js-এর syncNow থেকে ডাকা হয়: outbox-এর পরিবর্তন + tombstone
       পাঠানো হয়, কিন্তু একটাই ফাইলে পুরো db-ই লিখতে হয় — তাই GET করে
       রিমোট মার্জ করে তারপর PUT করি (না হলে অন্য ডিভাইসের নতুন বদল
       মুছে যেত)। */
    async function push(changes, tombstones) {
      if (!isConfigured(cfg)) throw new Error('GitHub sync is not configured.');
      const local = getDb();
      const remote = await fetchFile();
      if (remote.db) mergeDb(local, remote.db);
      let res = await putFile(local, remote.sha);
      if (res.conflict) {
        // অন্য ডিভাইস ঠিক তখনই লিখেছে — আবার পড়ে মার্জ করে আরেকবার চেষ্টা।
        const again = await fetchFile();
        if (again.db) mergeDb(local, again.db);
        res = await putFile(local, again.sha);
        if (res.conflict) throw new Error('Sync conflict (409) — another device wrote at the same moment. Press Sync now again.');
      }
      return { ok: true, pushed: (changes || []).length };
    }

    async function pull(since) {
      if (!isConfigured(cfg)) throw new Error('GitHub sync is not configured.');
      const remote = await fetchFile();
      if (!remote.db) return { customers: [], tx: [], fund: [], settings: null, syncMeta: { tombstones: [] } };
      return remote.db;
    }

    /* সেটিংস ফাইলের ভেতরেই যায় (push-এর সময়), তাই আলাদা করে কিছু
       পাঠানোর নেই — কিন্তু ইন্টারফেসের জন্য রাখা হলো। টোকেন কখনো এখানে
       আসে না (টোকেন db.settings-এ থাকেই না)। */
    async function pushSettings(settings) { return true; }

    /* Poll-ভিত্তিক subscribe: ফাইলের sha বদলালেই onChange-এ সারি পাঠায়।
       Firebase subscribe-এর মতোই আকৃতি: [{type, record}] + tombstone-এ
       [{type, id, deleted:true}] — app.js-এর একই হ্যান্ডলার চলে। */
    function subscribe(onChange) {
      let stopped = false;
      let lastSha = null;
      let timer = null;
      const listeners = [];
      async function poll() {
        if (stopped) return;
        try {
          const remote = await fetchFile();
          if (stopped) return;
          if (!remote.db) { lastSha = remote.sha; return; }
          if (remote.sha && remote.sha === lastSha) return;
          lastSha = remote.sha;
          const rows = [];
          for (const type of ['customers', 'tx', 'fund']) {
            for (const rec of (remote.db[type] || [])) rows.push({ type, record: rec });
          }
          for (const t of ((remote.db.syncMeta && remote.db.syncMeta.tombstones) || [])) {
            rows.push({ type: t.type, id: t.id, deleted: true });
          }
          if (rows.length) onChange(rows);
        } catch (e) { /* poll ব্যর্থ হলে চুপচাপ — পরের poll-এ আবার চেষ্টা হবে */ }
      }
      function onOnline() { poll(); }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('online', onOnline);
        window.addEventListener('focus', onOnline);
        listeners.push(['online', onOnline], ['focus', onOnline]);
      }
      timer = setInterval(poll, opts.pollMs || POLL_MS);
      poll();
      return () => {
        stopped = true;
        if (timer) clearInterval(timer);
        if (typeof window !== 'undefined' && window.removeEventListener) {
          for (const [ev, fn] of listeners) window.removeEventListener(ev, fn);
        }
      };
    }

    return {
      kind: 'github',
      isConfigured: () => isConfigured(cfg),
      push, pull, pushSettings, subscribe,
      testConnection: () => testConnection(cfg, fetchImpl),
      _fetchFile: fetchFile, _putFile: putFile
    };
  }

  return {
    FILE_PATH, API_BASE, POLL_MS, utf8ToB64, b64ToUtf8, isConfigured,
    stripForSync, testConnection, createAdapter
  };
});
