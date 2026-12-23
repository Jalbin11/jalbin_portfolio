#!/usr/bin/env node
// Runs before `npm run deploy`. A deploy replaces the whole site, so deploying
// from a checkout without the private files silently takes them offline:
//   public/p/            private prospect pages (excluded from git)
//   src/data/intros.ts   private intro notes (gitignored)
// Only the laptop checkout has both. Set DEPLOY_ANYWAY=1 to skip the prompt.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const warn = [];
const info = [];

const pDir = join(root, 'public', 'p');
const pages = existsSync(pDir) ? readdirSync(pDir).filter((d) => !d.startsWith('.') && statSync(join(pDir, d)).isDirectory()) : [];
if (!pages.length) warn.push('public/p/ is missing or empty: every private prospect page would go offline.');
for (const d of pages) {
  const f = join(pDir, d, 'index.html');
  if (!existsSync(f)) { warn.push(`public/p/${d}/ has no index.html.`); continue; }
  if (!/<meta\s+name="robots"\s+content="[^"]*noindex/i.test(readFileSync(f, 'utf8'))) warn.push(`public/p/${d}/index.html has no noindex tag.`);
}

if (!existsSync(join(root, 'src', 'data', 'intros.ts'))) warn.push('src/data/intros.ts is missing: the build would use the example intros, and every #to- link would stop working.');

if (statSync(join(root, '.git'), { throwIfNoEntry: false })?.isFile()) warn.push('This is a git worktree, not the laptop checkout.');

const git = (c) => { try { return execSync(`git ${c}`, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; } };
const tracked = git('ls-files public/p src/data/intros.ts');
if (tracked) warn.push(`git is tracking private files, which would put them in the public repo:\n      ${tracked.split('\n').join('\n      ')}`);
const branch = git('rev-parse --abbrev-ref HEAD');
if (branch) info.push(`branch ${branch}${git('status --porcelain') ? ' (uncommitted changes: receipt will say "draft build")' : ''}`);
info.push(`${pages.length} private page${pages.length === 1 ? '' : 's'} in public/p/`);

console.log(`predeploy: ${info.join(' · ')}`);
if (!warn.length) process.exit(0);

console.warn('\npredeploy warnings:');
for (const w of warn) console.warn(`  ! ${w}`);
console.warn('');

if (process.env.DEPLOY_ANYWAY === '1') { console.warn('DEPLOY_ANYWAY=1, continuing.'); process.exit(0); }
if (!process.stdin.isTTY) { console.error('Stopping. Deploy from the laptop checkout, or set DEPLOY_ANYWAY=1.'); process.exit(1); }
const rl = createInterface({ input: process.stdin, output: process.stdout });
const a = (await rl.question('Deploy anyway? [y/N] ')).trim().toLowerCase();
rl.close();
process.exit(a === 'y' || a === 'yes' ? 0 : 1);
