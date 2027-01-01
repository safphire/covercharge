// Takes snapshots in Node: of a folder on disk, or of any public GitHub repo without downloading its code.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename, resolve } from 'node:path';
import { wanted, pickReadme } from './wanted.js';

const run = promisify(execFile);
const git = async (dir, ...args) => (await run('git', ['-C', dir, ...args], {
  maxBuffer: 1 << 28, timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
})).stdout;

/** Only tracked files count: an uncommitted file is exactly what a stranger will not have. */
export async function snapshotFolder(dir) {
  const files = (await git(dir, 'ls-files', '-z')).split('\0').filter(Boolean);
  const origin = await git(dir, 'remote', 'get-url', 'origin').catch(() => '');
  const repo = origin.trim().replace(/\.git$/, '').match(/([^/:]+\/[^/:]+)$/)?.[1] ?? `local/${basename(resolve(dir))}`;
  const readme = pickReadme(files);
  const contents = {};
  for (const f of wanted(files, readme)) contents[f] = await readFile(join(dir, f), 'utf8').catch(() => null);
  return { repo, sha: null, files, contents, readme };
}

/** Fetches the file list with a blobless, no-checkout clone, then only the few files the walk needs. */
export async function snapshotRepo(repo) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Not a GitHub repo: ${repo}`);
  const dir = await mkdtemp(join(tmpdir(), 'covercharge-'));
  try {
    await run('git', ['clone', '-q', '--depth', '1', '--filter=blob:none', '--no-checkout', `https://github.com/${repo}`, dir],
      { timeout: 60_000, env: { ...process.env, GIT_TERMINAL_PROMPT: '0' } });
    const [sha, committed] = (await git(dir, 'log', '-1', '--format=%H %cI')).trim().split(' ');
    const files = (await git(dir, 'ls-tree', '-r', '-z', '--name-only', 'HEAD')).split('\0').filter(Boolean);
    const readme = pickReadme(files);
    const contents = {};
    const list = wanted(files, readme);
    if (list.length) {
      await git(dir, 'checkout', '-q', 'HEAD', '--', ...list.map((f) => `:(literal)${f}`));
      for (const f of list) contents[f] = await readFile(join(dir, f), 'utf8').catch(() => null);
    }
    return { repo, sha, committed, files, contents, readme };
  } finally { await rm(dir, { recursive: true, force: true }); }
}
