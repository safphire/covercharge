// Takes a snapshot in the browser: one GitHub API call for the file list, then a few raw files.
import { wanted, pickReadme } from './wanted.js';

export async function snapshotFromBrowser(repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}/git/trees/HEAD?recursive=1`, { headers: { accept: 'application/vnd.github+json' } });
  if (res.status === 403 || res.status === 429) throw new Error('GitHub allows 60 lookups an hour from one address, and this one has used them. Try again later, or run npx github:safphire/covercharge ' + repo);
  if (res.status === 404) throw new Error(`GitHub has no public repo called ${repo}. Check the spelling, or whether it's private.`);
  if (res.status === 409) throw new Error(`${repo} is empty.`);
  if (!res.ok) throw new Error(`GitHub answered with an error (${res.status}). Try again in a minute.`);
  const tree = await res.json();
  if (tree.truncated) throw new Error(`${repo} is too big for GitHub to list in one go. Run npx github:safphire/covercharge ${repo} instead.`);
  const files = tree.tree.filter((t) => t.type === 'blob').map((t) => t.path);
  const readme = pickReadme(files);
  const contents = Object.fromEntries(await Promise.all(wanted(files, readme).map(async (f) => {
    const r = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${f.split('/').map(encodeURIComponent).join('/')}`).catch(() => null);
    return [f, r?.ok ? await r.text() : null];
  })));
  return { repo, sha: tree.sha, files, contents, readme };
}
