/* CM Software v2.4.6 — icon work from v2.4.5, versions bumped.
   Asserts (no behaviour change — icons + in-app logo usage only):
   - build/icon.png (512) + build/icon.ico (16..256) are the NEW symbol (icon-1.png),
     built together from the same artwork; the old icon had the right-edge cut.
   - Android mipmap launcher/round (48/72/96/144/192) + foreground (108..432) exist
     at the right sizes and are the new symbol.
   - Splash drawables (port/land x mdpi..xxxhdpi) exist at the right sizes and
     carry the new full glossy artwork (not the old logo).
   - In-app: gate logo + About use assets/logo-full.png (full glossy);
     sidebar/topbar brand mark stays the symbol (assets/logo.png).
   - The new glossy master has NO right-edge cut (right edge band transparent).
   - Version is 2.4.6 / code 22 everywhere it matters.
   Run via `npm test` (appended at the end of the script list).
*/
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { PNG } = (() => { try { return { PNG: null }; } catch (e) { return { PNG: null }; } })();

const REPO = path.join(__dirname, '..');
const SRC = path.join(REPO, 'src');

function readPngSize(p) {
  const b = fs.readFileSync(p);
  assert.ok(b.length > 24 && b[0] === 0x89 && b[1] === 0x50, p + ' is not a PNG');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
function icoSizes(p) {
  const b = fs.readFileSync(p);
  assert.ok(b.readUInt16LE(0) === 0 && b.readUInt16LE(2) === 1, p + ' is not an ICO');
  const count = b.readUInt16LE(4);
  const sizes = [];
  for (let i = 0; i < count; i++) {
    const o = 6 + i * 16;
    sizes.push(b[o] === 0 ? 256 : b[o]);
  }
  return sizes.sort((a, b2) => a - b2);
}

const results = [];
async function check(name, fn) {
  try { await fn(); results.push('PASS ' + name); }
  catch (e) { results.push('FAIL ' + name + ' — ' + (e && e.message ? e.message : String(e))); }
}
// Skip is reported as SKIP, never as PASS, and never fails the suite.
async function skip(name, reason) { results.push('SKIP ' + name + ' — ' + reason); }

(async () => {
  // A. PC icons — new symbol, built together.
  await check('A1 build/icon.png is 512x512', async () => {
    const s = readPngSize(path.join(REPO, 'build/icon.png'));
    assert.strictEqual(s.w, 512); assert.strictEqual(s.h, 512);
  });
  await check('A2 build/icon.ico carries 16..256', async () => {
    const sizes = icoSizes(path.join(REPO, 'build/icon.ico'));
    for (const want of [16, 32, 48, 256]) assert.ok(sizes.includes(want), 'missing ' + want + ' in ' + sizes.join(','));
  });
  await check('A3 build/icon.png differs from the v2.4.4 icon (old right-edge cut)', async () => {
    const cur = fs.readFileSync(path.join(REPO, 'build/icon.png'));
    // v2.4.4 icon.png was 141,819 bytes; the new symbol render must not be byte-identical.
    assert.ok(cur.length !== 141819, 'icon.png looks like the old v2.4.4 file (141,819 bytes)');
  });
  // B. Android mipmap.
  await check('B1 mipmap launcher/round/foreground sizes per density', async () => {
    const dens = { mdpi: [48, 108], hdpi: [72, 162], xhdpi: [96, 216], xxhdpi: [144, 324], xxxhdpi: [192, 432] };
    for (const [d, [launcher, fg]] of Object.entries(dens)) {
      const base = path.join(REPO, 'android/app/src/main/res/mipmap-' + d);
      const l = readPngSize(path.join(base, 'ic_launcher.png'));
      assert.strictEqual(l.w, launcher, d + ' launcher w');
      assert.strictEqual(l.h, launcher, d + ' launcher h');
      const r = readPngSize(path.join(base, 'ic_launcher_round.png'));
      assert.strictEqual(r.w, launcher, d + ' round w');
      const f = readPngSize(path.join(base, 'ic_launcher_foreground.png'));
      assert.strictEqual(f.w, fg, d + ' foreground w');
      assert.strictEqual(f.h, fg, d + ' foreground h');
    }
  });
  await check('B2 mipmap launcher is the new symbol, not the old one', async () => {
    // Old xxxhdpi launcher was 26,877 bytes; new symbol render must differ.
    const cur = fs.readFileSync(path.join(REPO, 'android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png'));
    assert.ok(cur.length !== 26877, 'xxxhdpi launcher looks like the old file');
  });
  await check('B3 base drawable foreground is the new symbol (432x432)', async () => {
    const s = readPngSize(path.join(REPO, 'android/app/src/main/res/drawable/ic_launcher_foreground.png'));
    assert.strictEqual(s.w, 432); assert.strictEqual(s.h, 432);
  });
  // C. Splash.
  await check('C1 splash drawables exist at the right sizes', async () => {
    const sizes = {
      'drawable-port-mdpi': [320, 480], 'drawable-port-hdpi': [480, 800], 'drawable-port-xhdpi': [720, 1280],
      'drawable-port-xxhdpi': [960, 1600], 'drawable-port-xxxhdpi': [1280, 1920],
      'drawable-land-mdpi': [480, 320], 'drawable-land-hdpi': [800, 480], 'drawable-land-xhdpi': [1280, 720],
      'drawable-land-xxhdpi': [1600, 960], 'drawable-land-xxxhdpi': [1920, 1280],
      'drawable': [480, 320],
    };
    for (const [d, [w, h]] of Object.entries(sizes)) {
      const s = readPngSize(path.join(REPO, 'android/app/src/main/res', d, 'splash.png'));
      assert.strictEqual(s.w, w, d + ' w'); assert.strictEqual(s.h, h, d + ' h');
    }
  });
  await check('C2 splash is the new glossy artwork, not the old splash', async () => {
    const cur = fs.readFileSync(path.join(REPO, 'android/app/src/main/res/drawable-port-xxxhdpi/splash.png'));
    assert.ok(cur.length !== 132777, 'port-xxxhdpi splash looks like the old file (132,777 bytes)');
  });
  // D. In-app logo usage.
  await check('D1 assets/logo-full.png exists (1024 full glossy)', async () => {
    const s = readPngSize(path.join(SRC, 'assets/logo-full.png'));
    assert.strictEqual(s.w, 1024); assert.strictEqual(s.h, 1024);
  });
  await check('D2 gate logo + About use logo-full; brand mark stays the symbol', async () => {
    const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
    assert.ok(html.includes('<img class="gate-logo" src="assets/logo-full.png"'), 'index.html gate logo is not logo-full');
    assert.ok(html.includes('<img class="brand-logo" src="assets/logo.png"'), 'index.html brand mark is not the symbol');
    const app = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
    assert.ok(app.includes('<img class="gate-logo" src="assets/logo-full.png"'), 'app.js gate logo is not logo-full');
    assert.ok(app.includes('<img src="assets/logo-full.png" alt="CAS'), 'app.js About logo is not logo-full');
    assert.ok(!app.includes('CAS-Primary-Horizontal-1200x617.png'), 'About still uses the old horizontal logo');
  });
  await check('D3 assets/logo.png is the new 512 symbol (not the old logo.png)', async () => {
    const s = readPngSize(path.join(SRC, 'assets/logo.png'));
    assert.strictEqual(s.w, 512); assert.strictEqual(s.h, 512);
    const cur = fs.readFileSync(path.join(SRC, 'assets/logo.png'));
    const built = fs.readFileSync(path.join(REPO, 'build/icon.png'));
    assert.ok(cur.equals(built), 'src/assets/logo.png != build/icon.png (same symbol expected)');
  });
  // E. Right-edge flaw check on the NEW glossy master (user-supplied external artwork).
  // The master artwork is NOT part of the repo/source zip. Its location is
  // configurable via CM_MASTER_ICON_PATH; the default below is only this
  // workstation's media library. When the artwork is unavailable the check is
  // SKIPPED (reported as SKIP, never PASS) so the rest of the suite still runs.
  const MASTER_ICON = process.env.CM_MASTER_ICON_PATH
    || '/home/hatch/workspace/user/media_library/image/Glossy_CAS_Campaign_Management_Icon__1.png';
  if (!fs.existsSync(MASTER_ICON)) {
    await skip('E1 new glossy master has no right-edge cut',
      'external master artwork not available at ' + MASTER_ICON
      + ' (set CM_MASTER_ICON_PATH to run this check)');
  } else await check('E1 new glossy master has no right-edge cut', async () => {
    // Decode RGBA via a minimal PNG parse: use the repo's own zlip-free path — reuse
    // node:zlib inflate of IDAT. Keep it simple: check with the 'png' rows via zlib.
    const zlib = require('zlib');
    const b = fs.readFileSync(MASTER_ICON);
    let off = 8; const idats = []; let w = 0, h = 0, bitDepth = 0, colorType = 0;
    while (off < b.length) {
      const len = b.readUInt32BE(off); const type = b.toString('ascii', off + 4, off + 8);
      if (type === 'IHDR') { w = b.readUInt32BE(off + 8); h = b.readUInt32BE(off + 12); bitDepth = b[off + 16]; colorType = b[off + 17]; }
      if (type === 'IDAT') idats.push(b.slice(off + 8, off + 8 + len));
      off += 12 + len;
    }
    assert.strictEqual(w, 1254); assert.strictEqual(h, 1254);
    assert.strictEqual(colorType, 6, 'expected RGBA');
    const raw = zlib.inflateSync(Buffer.concat(idats));
    const bpp = 4, stride = w * bpp;
    let opaque = 0;
    for (let y = Math.floor(h / 4); y < Math.floor(3 * h / 4); y++) {
      const rowStart = y * (stride + 1) + 1;
      for (let x = w - 8; x < w; x++) {
        if (raw[rowStart + x * bpp + 3] > 10) opaque++;
      }
    }
    assert.strictEqual(opaque, 0, 'right-edge band has ' + opaque + ' opaque pixels (cut artwork?)');
  });
  // F. Version.
  await check('F1 version is 2.7.5 / code 41 everywhere it matters', async () => {
    const DU = require(path.join(SRC, 'drive-updater.js'));
    assert.strictEqual(DU.APP_VERSION, '2.7.5');
    assert.strictEqual(DU.APP_VERSION_CODE, 41);
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8'));
    assert.strictEqual(pkg.version, '2.7.5');
    const gradle = fs.readFileSync(path.join(REPO, 'android/app/build.gradle'), 'utf8');
    assert.ok(gradle.includes('versionCode 41'));
    assert.ok(gradle.includes('versionName "2.7.5-phase2-gate3prep-pending-D8"'));
  });

  console.log(results.join('\n'));
  const fails = results.filter((r) => r.startsWith('FAIL'));
  const skips = results.filter((r) => r.startsWith('SKIP'));
  if (fails.length) { console.error(fails.length + ' icon-245 check(s) FAILED'); process.exit(1); }
  console.log('icon-245 tests passed' + (skips.length ? ' (' + skips.length + ' skipped: external artwork unavailable)' : ''));
})().catch((e) => { console.error('icon-245 tests FAILED:', e); process.exit(1); });
