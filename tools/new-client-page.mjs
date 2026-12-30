#!/usr/bin/env node
// Make a private prospect page: public/p/<client>-<code>/index.html.
//
//   node tools/new-client-page.mjs <client> ["Page title"]
//   npm run client -- acme "Bid tracker"
//
// public/p/ is listed in .git/info/exclude, so these pages never reach the
// public repo. They deploy only from the laptop checkout (see README).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { randomInt } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';

const SITE = 'https://jacob.albinautomation.com';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const [rawClient, ...titleParts] = process.argv.slice(2);
if (!rawClient || rawClient === '-h' || rawClient === '--help') {
  console.log('Usage: node tools/new-client-page.mjs <client> ["Page title"]');
  process.exit(rawClient ? 0 : 1);
}
const client = rawClient.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24);
if (!client) { console.error('Client name needs at least one letter or number.'); process.exit(1); }
const title = titleParts.join(' ').trim() || 'Prototype';

// 7 characters from a 31-letter alphabet (no 0/o, 1/l/i): about 27 billion codes.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const code = () => Array.from({ length: 7 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

const pDir = join(root, 'public', 'p');
let slug;
do { slug = `${client}-${code()}`; } while (existsSync(join(pDir, slug)));
const dir = join(pDir, slug);

// Refuse to write if git would track the page: that would put it in the public repo.
try {
  execSync('git check-ignore -q public/p/x/index.html', { cwd: root, stdio: 'ignore' });
} catch {
  console.error('public/p/ is not ignored by git here. Add "public/p/" to .git/info/exclude first.');
  process.exit(1);
}

// Pull the colour tokens from the site stylesheet so the shell matches the homepage.
const css = readFileSync(join(root, 'src', 'styles', 'site.css'), 'utf8');
const light = (css.match(/:root\{([^}]*)\}/) || [])[1] || '';
const dark = (css.match(/@media \(prefers-color-scheme:dark\)\{:root\{([^}]*)\}/) || [])[1] || '';
const tokens = (block) => block.split(';').map((s) => s.trim()).filter((s) => s.startsWith('--') && !/^--(display|sans|mono|serif|wrap)\b/.test(s)).join(';');

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const made = new Date().toISOString().slice(0, 10);

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="light dark">
<title>${esc(title)}</title>
<!-- made ${made} by tools/new-client-page.mjs · private page, not in the repo -->
<style>
:root{${tokens(light)};
  --display:"Archivo","Helvetica Neue",Arial,sans-serif;--sans:"IBM Plex Sans",system-ui,-apple-system,"Helvetica Neue",Arial,sans-serif;--mono:"IBM Plex Mono",ui-monospace,Menlo,monospace}
@media (prefers-color-scheme:dark){:root{${tokens(dark)}}}
*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 var(--sans);-webkit-font-smoothing:antialiased}
h1,h2,h3{font-family:var(--display);letter-spacing:-.02em;line-height:1.1;margin:0;text-wrap:balance}
p{margin:0}
a{color:inherit;text-underline-offset:3px}
button,input,select,textarea{font:inherit;color:inherit}
.wrap{max-width:760px;margin:0 auto;padding-left:max(18px,env(safe-area-inset-left,0px));padding-right:max(18px,env(safe-area-inset-right,0px))}
.eyebrow{font:500 12px/1.4 var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
header{background:var(--band);color:var(--band-ink);padding-block:36px 32px}
header .eyebrow{color:var(--band-muted)}
header h1{font-weight:900;font-size:clamp(30px,7vw,46px);margin:8px 0 10px}
header p{color:var(--band-muted);max-width:40em}
main{padding-block:24px 40px;display:flex;flex-direction:column;gap:16px}
.card{background:var(--panel);border:1px solid var(--line);border-radius:12px;padding:20px}
.card h2{font-size:20px;margin-bottom:8px}
.btn{display:inline-block;background:var(--accent);color:var(--on-accent);border:0;border-radius:8px;padding:12px 20px;font-weight:600;text-decoration:none;cursor:pointer}
footer{padding-block:8px calc(32px + env(safe-area-inset-bottom,0px));color:var(--muted);font-size:13px}
footer a{color:var(--ink);font-weight:600}
</style>
</head>
<body>
<header>
  <div class="wrap">
    <span class="eyebrow">Prototype</span>
    <h1>${esc(title)}</h1>
    <p>One line on what this does and who it's for.</p>
  </div>
</header>
<main class="wrap">
  <section class="card">
    <h2>Start here</h2>
    <p>Replace this card with the prototype.</p>
  </section>
</main>
<footer class="wrap">
  Prototype by <a href="${SITE}">Albin Automation</a> · a working draft, not a finished product.
</footer>
</body>
</html>
`;

mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'index.html'), html);

console.log(`Made public/p/${slug}/index.html`);
console.log(`Preview:  npm run dev, then http://localhost:4321/p/${slug}/`);
console.log(`Live URL after npm run deploy from the laptop checkout:`);
console.log(`  ${SITE}/p/${slug}/`);
