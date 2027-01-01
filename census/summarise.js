#!/usr/bin/env node
// Turns a folder of snapshots into the totals in summary.json. No repo is named in the output.
// Usage: node census/summarise.js snapshots-folder > census/summary.json
import { readFileSync, readdirSync } from 'node:fs';
import { receipt } from '../src/receipt.js';
const dir = process.argv[2];
const snaps = readdirSync(dir).map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')));
const all = snaps.filter((s) => !s.error).map(receipt);
const runnable = all.filter((r) => r.charge.startsAt);
const spread = (pick) => { const v = runnable.map(pick).sort((a, b) => a - b); const at = (p) => v[Math.round(p * (v.length - 1))]; return { p10: at(0.1), p25: at(0.25), median: at(0.5), p75: at(0.75), p90: at(0.9) }; };
const count = (list, f) => list.filter(f).length;
const totals = {};
for (const r of runnable) { const t = Math.min(r.charge.total, 30); totals[t] = (totals[t] ?? 0) + 1; }
console.log(JSON.stringify({
  sampled: snaps.length, visible: all.length, withStart: runnable.length,
  noReadme: count(all, (r) => r.verdict === 'no-readme'), noCommands: count(all, (r) => r.verdict === 'no-steps'),
  noStartFound: count(all, (r) => r.steps.length && !r.charge.startsAt),
  deadEndAnywhere: count(all, (r) => r.verdict === 'stuck'), deadEndBeforeFirstRun: count(runnable, (r) => r.deadEnd),
  needsSignUp: count(runnable, (r) => r.charge.accounts.length), liveLink: count(runnable, (r) => r.doors.live), keyFree: count(runnable, (r) => r.doors.noKey),
  locked: count(runnable, (r) => r.charge.accounts.length && !r.doors.live && !r.doors.noKey),
  total: spread((r) => r.charge.total), commands: spread((r) => r.charge.commands), tools: spread((r) => r.charge.tools.length), accounts: spread((r) => r.charge.accounts.length),
  totals,
}, null, 2));
