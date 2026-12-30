// Builds a single self-contained offline HTML file at dist/index.html
// with all CSS, JS, sprites, icons, and alpine backgrounds inlined as data URIs.
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname);
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });

function mimeFor(file) {
  if (file.endsWith('.png')) return 'image/png';
  if (file.endsWith('.jpg') || file.endsWith('.jpeg')) return 'image/jpeg';
  if (file.endsWith('.webp')) return 'image/webp';
  return 'application/octet-stream';
}

function collectAssets(dir, prefix = 'assets', map = {}) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, ent.name);
    const rel = `${prefix}/${ent.name}`;
    if (ent.isDirectory()) {
      collectAssets(full, rel, map);
    } else if (/\.(png|jpe?g|webp)$/i.test(ent.name) && ent.name !== 'contact-sheet.png') {
      const b64 = fs.readFileSync(full).toString('base64');
      map[rel] = `data:${mimeFor(ent.name)};base64,${b64}`;
    }
  }
  return map;
}

const assets = collectAssets(path.join(root, 'assets'));
let css = fs.readFileSync(path.join(root, 'src/styles.css'), 'utf8');
// Inline ../assets/... URLs in CSS
css = css.replace(/\.\.\/(assets\/[a-zA-Z0-9_./-]+)/g, (m, rel) => assets[rel] || m);

const modules = ['data.js', 'rules.js', 'audio.js', 'storage.js', 'firebase.js', 'scene.js', 'app.js'];
const bundleParts = modules.map((fn) => {
  let code = fs.readFileSync(path.join(root, 'src', fn), 'utf8');
  // Strip local ES module import/export statements for single inline script scope
  code = code.replace(/^\s*import\s[\s\S]*?from\s+['"]\.\/[^'"]+['"];\s*$/gm, '');
  code = code.replace(/^\s*export\s+(?=(const|let|var|function|class)\b)/gm, '');
  // Replace 'assets/...' literals with inlined data URIs
  code = code.replace(/(['"])(assets\/[a-zA-Z0-9_./-]+)\1/g, (m, q, rel) => {
    return assets[rel] ? `${q}${assets[rel]}${q}` : m;
  });
  return `/* --- ${fn} --- */\n${code}`;
});

const fbConfigPath = path.join(root, 'firebase-applet-config.json');
const fbConfigInline = fs.existsSync(fbConfigPath)
  ? `<script>window.LOFI_FIREBASE_CONFIG = ${fs.readFileSync(fbConfigPath, 'utf8').trim()};</script>`
  : '';

const html = `<!doctype html>
<html lang="en" data-theme="night">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Lofi's Summit — Gamified Habit &amp; RPG Task Tracker</title>
  <meta name="description" content="Turn your Habits, Dailies, and To-Dos into a cozy alpine pixel-art RPG adventure starring Lofi." />
  <link rel="icon" type="image/png" href="${assets['assets/ui/star-xp.png'] || ''}" />
  <style>${css}</style>
  ${fbConfigInline}
</head>
<body>
  <div id="app" class="app-shell">
    <header id="topbar" class="topbar" aria-label="Primary navigation"></header>
    <section id="hero-stage" class="hero-stage" aria-label="Hero status and battle stage"></section>
    <main id="main-view" class="main-view" aria-live="polite"></main>
  </div>
  <div id="intro-root" class="intro-root hidden" role="dialog" aria-modal="true" aria-labelledby="intro-title"></div>
  <div id="modal-root" class="modal-root hidden" role="dialog" aria-modal="true"></div>
  <div id="toast-root" class="toast-root" aria-live="polite"></div>
  <script>
(() => {
${bundleParts.join('\n\n')}
})();
  </script>
</body>
</html>`;

const outFile = path.join(outDir, 'index.html');
fs.writeFileSync(outFile, html, 'utf8');
const mb = (fs.statSync(outFile).size / 1024 / 1024).toFixed(2);
console.log(`Built ${outFile} (${mb} MiB, ${Object.keys(assets).length} inlined assets)`);
