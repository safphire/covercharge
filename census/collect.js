#!/usr/bin/env node
// Takes one snapshot per repo. Usage: node census/collect.js repos.txt out-folder
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { snapshotRepo } from '../src/source-node.js';
import { parseRepo } from '../src/wanted.js';
const [list, out] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const queue = [...new Set(readFileSync(list, 'utf8').split('\n').map(parseRepo).filter(Boolean))];
await Promise.all(Array.from({ length: 10 }, async () => {
  for (let r; (r = queue.shift());) {
    const file = `${out}/${r.replace('/', '__')}.json`;
    if (existsSync(file)) continue;
    const snap = await snapshotRepo(r).catch((e) => ({ repo: r, error: String(e.stderr || e.message).slice(0, 200) }));
    writeFileSync(file, JSON.stringify(snap));
  }
}));
