// The handful of files whose contents the walk reads. Everything else is only a name.
const READ = /(^|\/)(package\.json|pyproject\.toml|makefile|gnumakefile)$|^\.gitignore$|^\.gitmodules$|(^|\/)\.?env[.\-_](?:[\w-]+\.)?(?:example|sample|template|dist)$|(^|\/)(?:example|sample)\.env$/i;

export function pickReadme(files) {
  const found = files.filter((f) => /^(?:\.github\/|docs\/)?readme(?:\.(?:md|markdown|rst|txt))?$/i.test(f));
  const rank = (f) => (f.includes('/') ? 10 : 0) + (/\.(md|markdown)$/i.test(f) ? 0 : 1);
  return found.sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))[0] ?? null;
}

export function wanted(files, readme) {
  const rest = files.filter((f) => READ.test(f) && !f.includes('node_modules/'))
    .sort((a, b) => a.split('/').length - b.split('/').length).slice(0, 40);
  return readme ? [readme, ...rest] : rest;
}

/** Accepts owner/name or any github.com link. */
export const parseRepo = (s) => {
  const m = s.trim().match(/^(?:(?:https?:\/\/)?(?:www\.)?github\.com\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/);
  return m ? `${m[1]}/${m[2]}` : null;
};
