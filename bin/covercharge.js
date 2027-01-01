#!/usr/bin/env node
import { readFileSync, existsSync } from 'node:fs';
import { receipt } from '../src/receipt.js';
import { snapshotFolder, snapshotRepo } from '../src/source-node.js';
import { parseRepo } from '../src/wanted.js';

const HELP = `covercharge: what does your repo charge a stranger at the door?

  covercharge [folder]             check a local repo (default: this folder)
  covercharge owner/name           check any public GitHub repo
  covercharge batch repos.txt      check a list of repos and print CSV

  --json      print everything as JSON
  --max N     exit 1 when the charge is above N
  --help      show this

Exits 1 when a step before the first run can't work. It reads files and never runs a command from a README.`;

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); if (i < 0) return false; args.splice(i, 1); return true; };
const maxAt = args.indexOf('--max');
const max = maxAt < 0 ? Infinity : Number(args.splice(maxAt, 2)[1]);
const json = flag('--json');

try {
  if (flag('--help') || flag('-h')) console.log(HELP);
  else if (Number.isNaN(max)) throw new Error('--max needs a number');
  else if (args[0] === 'batch') await batch(args[1]);
  else await one(args[0] ?? '.');
} catch (e) {
  console.error(`covercharge: ${(e.stderr || e.message).toString().trim()}`);
  process.exitCode = 2;
}

async function one(target) {
  const repo = existsSync(target) ? null : parseRepo(target);
  if (!repo && !existsSync(target)) throw new Error(`${target} is neither a folder nor owner/name`);
  const r = receipt(repo ? await snapshotRepo(repo) : await snapshotFolder(target));
  console.log(json ? JSON.stringify(r, null, 2) : print(r));
  if (r.deadEnd || r.charge.total > max) process.exitCode = 1;
}

async function batch(file) {
  if (!file) throw new Error('batch needs a file with one repo per line');
  const repos = [...new Set(readFileSync(file, 'utf8').split('\n').map(parseRepo).filter(Boolean))];
  const rows = [];
  const queue = repos.map((r, i) => [r, i]);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let job; (job = queue.shift());) {
      const [repo, i] = job;
      try { rows[i] = { repo, r: receipt(await snapshotRepo(repo)) }; } catch { rows[i] = { repo, r: null }; }
    }
  }));
  const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  console.log('repo,status,total,commands,tools,sign_ups,live_demo,key_free,stuck_line,why');
  for (const { repo, r } of rows) {
    console.log((r ? [repo, r.deadEnd ? 'dead end' : r.verdict === 'no-readme' ? 'no readme' : !r.charge.startsAt ? 'no start found' : 'ok', r.charge.total, r.charge.commands, r.charge.tools.join(' + '),
      r.charge.accounts.map((a) => a.who).join(' + '), r.doors.live ? 'yes' : 'no', r.doors.noKey ? 'yes' : 'no', r.deadEnd?.line ?? '', r.deadEnd?.why ?? ''] : [repo, 'not visible', '', '', '', '', '', '', '', '']).map(cell).join(','));
  }
}

function print(r) {
  const W = 58, rule = '-'.repeat(W);
  const row = (a, b) => a + '.'.repeat(Math.max(2, W - a.length - String(b).length)) + b;
  const { charge: c } = r;
  const out = ['', r.repo, rule, row('Commands to type', c.commands), row(`Tools to install${c.tools.length ? ` (${c.tools.join(', ')})` : ''}`, c.tools.length),
    row(`Sign-ups${c.accounts.length ? ` (${c.accounts.map((a) => a.who).join(', ')})` : ''}`, c.accounts.length), rule, row('COVER CHARGE', c.total), rule,
    `Live demo:    ${r.doors.live ? `line ${r.doors.live.line}, ${r.doors.live.text}` : 'none found'}`, `Without keys: ${r.doors.noKey ? `line ${r.doors.noKey.line}, "${r.doors.noKey.text}"` : 'no way found'}`, ''];
  const mark = { ok: ' ok ', stuck: 'STOP', trip: 'trip', unchecked: ' ?  ' };
  for (const s of r.path) out.push(`[${mark[s.status]}] ${s.command.slice(0, 70)}${s.status === 'stuck' || s.status === 'trip' ? `\n       line ${s.line}: ${s.why}${s.fix ? `\n       ${s.fix}.` : ''}` : ''}`);
  if (c.alternatives.length) out.push('', `Other options, not charged: ${c.alternatives.join(', ')}`);
  if (r.laterDeadEnds.length) out.push('', 'Elsewhere in the README:', ...r.laterDeadEnds.map((s) => `[STOP] ${s.command.slice(0, 70)}\n       line ${s.line}: ${s.why}${s.fix ? `\n       ${s.fix}.` : ''}`));
  if (r.advice.length) out.push('', 'To lower the charge:', ...r.advice.map((a) => `- ${a}`));
  return out.join('\n') + '\n';
}
