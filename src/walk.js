// Walks a README step by step against a snapshot of the repo.
//
// A snapshot is { repo, files: string[], contents: { [path]: string|null }, readme: path|null }.
// Nothing here touches the network, the disk or a shell, so the same code runs in Node and the browser.
//
// The rule that matters most: when the walker can't be sure, it says "not checked". It only reports
// a stop it can prove from the file list.

import { readBlocks } from './markdown.js';
import { readCommands, isPlaceholder } from './shell.js';

const OK = 'ok', STUCK = 'stuck', TRIP = 'trip', SKIP = 'unchecked';
// Made by installs and builds, so a stranger may well have them by the time they get there.
const BUILT = /(^|\/)(node_modules|dist|build|out|target|\.?venv|env|bin|obj|\.next|release|debug|coverage|__pycache__|site-packages)(\/|$)/i;

export function walk(snap) {
  const repo = snap.repo ?? '';
  const base = { repo, sha: snap.sha ?? null, readme: snap.readme, steps: [] };
  if (!snap.readme || snap.contents[snap.readme] == null) return { ...base, verdict: 'no-readme', ...tally([]) };

  const world = new World(snap);
  const steps = [];
  for (const [at, block] of readBlocks(snap.contents[snap.readme]).entries()) {
    world.enterBlock(block);
    const outer = [];
    let note = null, first = true; // the last comment line since the step above
    for (const cmd of readCommands(block.lines)) {
      if (cmd.comment) world.hint(cmd.comment);
      if (cmd.group === 'open') { outer.push([world.cwd, world.sure]); continue; }
      if (cmd.group === 'close') { [world.cwd, world.sure] = outer.pop() ?? [world.cwd, world.sure]; continue; }
      if (!cmd.argv.length && !cmd.writes.length && cmd.comment) note = cmd.comment;
      if (!cmd.argv.length) { cmd.writes.forEach((p) => world.create(p)); continue; }
      if (/PYTHONPATH=/.test(cmd.raw)) world.pythonPath = true;
      let r = check(cmd, world);
      if (cmd.optional && r.status !== OK) r = skip('runs only if the command before it fails');
      cmd.writes.forEach((p) => world.create(p));
      if (r.status === SKIP) world.noteUnknown(cmd.argv);
      steps.push({ n: steps.length + 1, command: cmd.raw, argv: cmd.argv, line: cmd.line, heading: block.heading, block: at, before: first ? null : note, ...r });
      note = null; first = false;
    }
  }
  const stuck = steps.find((s) => s.status === STUCK);
  const checked = steps.some((s) => s.status === OK || s.status === TRIP);
  const verdict = stuck ? 'stuck' : !steps.length ? 'no-steps' : checked ? 'clear' : 'unproven';
  return { ...base, steps, verdict, stuckAt: stuck?.n ?? null, ...tally(steps) };
}

const tally = (steps) => ({ counts: Object.fromEntries([OK, STUCK, TRIP, SKIP].map((k) => [k, steps.filter((s) => s.status === k).length])) });
const ok = (why) => ({ status: OK, why });
const skip = (why) => ({ status: SKIP, why });
const stop = (code, why, fix = null) => ({ status: STUCK, code, why, fix });
const trip = (code, why, fix = null) => ({ status: TRIP, code, why, fix });

/** What the stranger has on disk, and which folder they are standing in. */
class World {
  constructor(snap) {
    this.snap = snap;
    this.files = new Set(snap.files);
    this.dirs = new Set(['']);
    for (const f of snap.files) for (let i = f.indexOf('/'); i > 0; i = f.indexOf('/', i + 1)) this.dirs.add(f.slice(0, i));
    this.lower = new Map([...this.files, ...this.dirs].map((p) => [p.toLowerCase(), p]));
    this.made = new Set();
    this.name = (snap.repo.split('/')[1] ?? '').toLowerCase();
    this.roots = new Set([this.name]);
    this.submodules = [...(snap.contents['.gitmodules'] ?? '').matchAll(/^\s*path\s*=\s*(.+?)\s*$/gm)].map((m) => m[1]);
    this.ignored = gitignore(snap.contents['.gitignore'] ?? '');
    this.cwd = '';          // '' is the repo root, null is somewhere we can't follow
    this.visited = new Set(['']);
    this.sure = false;      // true once this block has said where it is with cd
    this.hints = [];
    this.cloned = false;
    this.touched = new Set();
    this.pythonPath = false;
  }

  enterBlock(block) {
    this.sure = false;
    this.hints = [];
    this.hint(block.heading + '\n' + block.context);
    if (this.cwd === null) this.cwd = '';
  }

  /** "In the backend folder, run:" tells a reader where to stand, so it counts. */
  hint(text) {
    if (/\b(terminal|new tab|another tab|second tab|separate (shell|window))\b/i.test(text)) { this.sure = false; if (this.cwd === null) this.cwd = ''; }
    const words = new Set(text.toLowerCase().match(/[\w.@-]+(?:\/[\w.@-]+)*/g) ?? []);
    for (const d of this.dirs) {
      if (d && (words.has(d.toLowerCase()) || words.has(d.toLowerCase().split('/').pop()))) this.hints.push(d);
    }
  }

  /** Every folder a reasonable reader might be in. After a cd in the same block there is only one. */
  places() {
    if (this.cwd === null) return [];
    return this.sure ? [this.cwd] : [...new Set([this.cwd, '', ...this.visited, ...this.hints])];
  }

  /** "unzip kit.zip" or "tool new demo" may create kit/ or demo/, so those names stop being provable. */
  noteUnknown(argv) {
    for (const a of argv.slice(1)) {
      if (a.startsWith('-') && !a.includes('=')) continue;
      const name = a.split('=').pop().replace(/\/+$/, '').split('/').pop().replace(/\.(zip|tar\.gz|tgz|tar|git)$/, '');
      if (name && name !== '.' && name !== '..') this.touched.add(name.toLowerCase());
    }
  }

  create(p) {
    for (const at of this.places()) { const full = join(at, p); if (full !== null) this.made.add(full); }
  }

  has(full) { return this.files.has(full) || this.dirs.has(full) || this.made.has(full); }

  /** Looks for a path from every plausible folder. */
  find(p) {
    if (this.cwd === null) return { state: 'unknown' };
    const path = p.replace(/\\/g, '/');
    if (isPlaceholder(path)) return { state: 'unknown' };
    let outside = false, wrongCase = null, maybe = false;
    for (const at of this.places()) {
      const full = join(at, path);
      if (full === null) { outside = true; continue; }
      if (this.has(full)) return { state: 'found', full, at };
      const inRoot = full.split('/');
      if (this.roots.has(inRoot[0].toLowerCase()) && this.has(inRoot.slice(1).join('/'))) return { state: 'found', full: inRoot.slice(1).join('/'), at };
      if (this.lower.has(full.toLowerCase())) wrongCase = this.lower.get(full.toLowerCase());
      if (BUILT.test(full) || this.submodules.some((s) => full === s || full.startsWith(s + '/')) ||
          [...this.made].some((m) => m && full.startsWith(m + '/'))) maybe = true;
    }
    if (maybe || path.toLowerCase().split('/').some((part) => this.touched.has(part))) return { state: 'unknown' };
    if (this.sure && this.cwd) { // the block moved us, and the path only works from where we were before
      for (const at of new Set(['', ...this.visited])) {
        const full = join(at, path);
        if (full && this.has(full)) return { state: 'elsewhere', full, at };
      }
    }
    if (wrongCase !== null) return { state: 'case', full: wrongCase };
    if (outside && this.places().every((at) => join(at, path) === null)) return { state: 'unknown' };
    return { state: 'missing', full: join(this.cwd, path) ?? path };
  }

  text(full) { return this.snap.contents[full]; }

  /** The same file name somewhere else in the repo, when there is exactly one sensible candidate. */
  elsewhere(p) {
    const name = p.replace(/\\/g, '/').split('/').pop();
    const hits = [...this.files].filter((f) => f.split('/').pop() === name && !/node_modules\//.test(f));
    return hits.length && hits.length <= 3 ? hits : [];
  }
}

export function join(at, p) {
  const out = at ? at.split('/') : [];
  for (const s of p.replace(/\\/g, '/').split('/')) {
    if (s === '' || s === '.') continue;
    if (s === '..') { if (!out.length) return null; out.pop(); } else out.push(s);
  }
  return out.join('/');
}

function gitignore(text) {
  const rules = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => {
    const no = l.startsWith('!');
    const p = (no ? l.slice(1) : l).replace(/\/$/, '');
    const anchored = p.replace(/^\*\*\//, '').includes('/');
    const body = p.replace(/^\/|^\*\*\//g, '').replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replace(/\*\*\/?/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]').replace(/\u0000/g, '.*');
    return { no, l, re: new RegExp(`${anchored ? '^' : '(^|/)'}${body}(/|$)`) };
  });
  return (path) => { let hit = null; for (const r of rules) if (r.re.test(path)) hit = r.no ? null : r.l; return hit; };
}

/** The shared answer for "this command needs that file". */
function need(world, p, { code = 'missing-file', what = 'file' } = {}) {
  const r = world.find(p);
  if (r.state === 'found') return ok(`${r.full || 'the repo root'} is in the repo`);
  if (r.state === 'unknown') return skip("depends on something the file list can't show");
  if (r.state === 'case') return trip('wrong-case', `The repo has ${r.full}, with different capitals. This fails on Linux.`, `Change it to ${r.full}`);
  if (r.state === 'elsewhere') return goBack(world, r);
  const rule = world.ignored(r.full);
  if (rule) return stop('ignored-file', `${r.full} isn't in the repo. .gitignore excludes it ("${rule}"), so it may exist only on the author's computer.`, `Commit ${r.full}, or explain how to create it`);
  const other = world.elsewhere(p);
  return stop(code, `There is no ${what} called ${r.full} in the repo.`, other.length ? `The repo does have ${other.join(' and ')}` : null);
}

const goBack = (world, r) => trip('go-back', `By this point the reader is in ${world.cwd}/, and ${r.full} isn't under it.`,
  `Add "cd ${world.cwd.split('/').map(() => '..').join('/')}" first, or say to open a new terminal`);

// ---- One rule per tool -------------------------------------------------------------------------

function check(cmd, world) {
  const [tool, ...args] = cmd.argv;
  const name = tool.replace(/\\/g, '/').replace(/\.exe$/i, '');
  const rule = Object.hasOwn(RULES, name) ? RULES[name] : null;
  if (rule) return rule(args, world, cmd) ?? skip('not a form this tool reads');
  if (/^\.{1,2}\//.test(name)) return need(world, name, { what: 'script' });
  return skip("needs to run to know");
}

const positional = (args) => args.filter((a) => !a.startsWith('-'));
function option(args, ...names) {
  for (let i = 0; i < args.length; i++) {
    for (const n of names) {
      if (args[i] === n) return args[i + 1];
      if (args[i].startsWith(n + '=')) return args[i].slice(n.length + 1);
    }
  }
}

function clone(args, world) {
  const rest = args.slice(1);
  const at = rest.findIndex((a) => /[/:]/.test(a) && !a.startsWith('-'));
  if (at < 0) return null;
  const url = rest[at].replace(/\/+$/, '').replace(/\.git$/, '');
  const repo = url.split(/[/:]/).pop();
  const into = rest[at + 1] && !rest[at + 1].startsWith('-') ? rest[at + 1] : repo;
  const owner = world.snap.repo.split('/')[0].toLowerCase();
  const ours = repo.toLowerCase() === world.name || (!world.cloned && url.toLowerCase().includes('/' + owner + '/')) || (isPlaceholder(url.replace(/^https?:\/\//, '')) && !world.cloned);
  if (!ours) { world.foreign = into; world.create(into); return skip('clones a different repo'); }
  const again = world.cloned;
  world.cloned = true;
  if (again) world.cwd = '';
  if (into === '.') { world.cwd = ''; return ok('clones this repo'); }
  world.roots.add(into.toLowerCase());
  world.cwd = ''; world.sure = false;
  const plain = url.replace(/^https?:\/\//, '').replace(/^git@/, '');
  if (isPlaceholder(plain)) return trip('placeholder', "The clone address is a placeholder, so copying it fails.", world.snap.repo.startsWith('local/') ? "Put the repo's real address there" : `Use https://github.com/${world.snap.repo}.git`);
  return ok('clones this repo');
}

function cd(args, world) {
  const target = args.filter((a) => a !== '/d')[0];
  if (!target || target === '-') return null;
  const clean = target.replace(/\\/g, '/').replace(/\/+$/, '') || '/';
  const first = clean.replace(/^\.\//, '').split('/')[0].toLowerCase();
  const go = (full) => { world.cwd = full; world.visited.add(full); world.sure = true; };
  if (world.foreign && first === world.foreign.toLowerCase()) { world.cwd = null; return skip('goes into a different repo'); }
  const r = world.find(clean);
  if (r.state === 'found' && world.files.has(r.full)) return stop('missing-folder', `${r.full} is a file, not a folder.`);
  if (r.state === 'found') { go(r.full); return ok(r.full ? `${r.full}/ is in the repo` : 'goes to the repo root'); }
  if (r.state === 'elsewhere') { const t = goBack(world, r); go(r.full); return t; }
  if (world.roots.has(clean.replace(/^\.\//, '').toLowerCase())) { go(''); return ok('goes into the cloned repo'); }
  if (r.state === 'case') { go(r.full); return trip('wrong-case', `The folder is called ${r.full}, with different capitals. This fails on Linux.`, `cd ${r.full}`); }
  if (r.state === 'unknown') {
    world.cwd = /^\.\.(\/|$)/.test(clean) ? '' : null; // stepping above the root usually means "back to the start"
    return skip("the folder isn't one the file list can show");
  }
  // Before anything else has happened, a wrong name is almost always the repo's own old or local name.
  if (world.visited.size === 1 && !clean.includes('/') && !world.steppedIn) {
    world.steppedIn = true; world.roots.add(first); go('');
    return trip('wrong-folder-name', `Cloning makes a folder called ${world.snap.repo.split('/')[1]}, not ${clean}.`, `cd ${world.snap.repo.split('/')[1]}`);
  }
  const bad = need(world, clean, { code: 'missing-folder', what: 'folder' });
  world.cwd = null;
  return bad;
}

const NPM_BUILTIN = new Set(['install', 'i', 'ci', 'add', 'update', 'upgrade', 'login', 'publish', 'link', 'init', 'create', 'dlx', 'exec', 'x',
  'audit', 'outdated', 'remove', 'uninstall', 'config', 'set', 'cache', 'version', 'pack', 'view', 'info', 'list', 'ls', 'why', 'global',
  'workspace', 'workspaces', 'approve-builds', 'store', 'fetch', 'import', 'dedupe', 'prune', 'rebuild', 'help', 'whoami', 'test']);

function js(manager) {
  return (args, world) => {
    if (args.some((a) => /^(-g|--global|-w|--workspace.*|--filter.*|-F|-r|--recursive|--cwd.*|-C|--dir.*)$/.test(a))) return skip('uses a workspace or global option');
    const prefix = option(args, '--prefix');
    const words = positional(args).filter((a) => a !== prefix);
    let [verb, arg] = words;
    if (verb === undefined) { if (manager === 'yarn') verb = 'install'; else return null; }
    const pkg = prefix ? join(prefix, 'package.json') : 'package.json';
    if (['install', 'i', 'ci', 'add'].includes(verb)) {
      if (arg) return skip('installs named packages');
      const r = need(world, pkg);
      if (r.status === OK && verb === 'ci' && manager === 'npm') {
        const dirs = world.places().map((at) => join(at, pkg)).filter((f) => f !== null && world.files.has(f)).map((f) => f.slice(0, -'package.json'.length));
        if (!dirs.some((d) => world.files.has(d + 'package-lock.json') || world.files.has(d + 'npm-shrinkwrap.json'))) {
          return stop('no-lockfile', 'npm ci refuses to run without a package-lock.json, and there is none.', 'Commit package-lock.json, or use npm install');
        }
      }
      return r;
    }
    let script;
    if (verb === 'run' || verb === 'run-script') script = arg;
    else if (['start', 'test', 'stop', 'restart'].includes(verb)) script = verb;
    else if (manager !== 'npm' && !NPM_BUILTIN.has(verb)) script = verb;
    if (!script) return null;
    if (isPlaceholder(script)) return skip('placeholder');
    if (manager === 'bun' && /\.[cm]?[jt]sx?$/.test(script)) return need(world, script);
    return runScript(world, pkg, script, manager);
  };
}

function runScript(world, pkg, script, manager) {
  const found = need(world, pkg);
  if (found.status !== OK) return found;
  const seen = [];
  for (const at of world.places()) {
    const full = join(at, pkg);
    if (full === null || !world.files.has(full)) continue;
    let json;
    try { json = JSON.parse(world.text(full)); } catch { return skip(`${full} could not be read`); }
    if (json.scripts && Object.hasOwn(json.scripts, script)) return ok(`"${script}" is a script in ${full}`);
    if (script === 'start' && world.files.has(full.replace(/package\.json$/, 'server.js'))) return ok('npm start falls back to server.js');
    if (script === 'restart') return skip('depends on the start and stop scripts');
    // yarn, pnpm and bun also run installed tools by name.
    if (manager !== 'npm' && { ...json.dependencies, ...json.devDependencies }[script]) return skip(`${script} is an installed package`);
    seen.push({ full, names: Object.keys(json.scripts ?? {}) });
  }
  if (!seen.length) return skip('package.json is created by an earlier step');
  if (manager !== 'npm' && /^(tsc|vite|next|expo|prisma|electron|eslint|jest|vitest|tsx|hardhat|playwright|drizzle-kit|turbo)$/.test(script)) return skip('may be an installed tool');
  const other = Object.keys(world.snap.contents).find((f) => {
    if (!/package\.json$/.test(f) || seen.some((s) => s.full === f)) return false;
    try { return Object.hasOwn(JSON.parse(world.text(f)).scripts ?? {}, script); } catch { return false; }
  });
  const { full, names } = seen[0];
  return stop('missing-script', `${full} has no "${script}" script.`,
    other ? `It is in ${other}, so the reader needs to cd there first` : names.length ? `Its scripts are: ${names.slice(0, 8).join(', ')}` : null);
}

function pip(args, world) {
  if (args[0] !== 'install') return null;
  const req = option(args, '-r', '--requirement') ?? args.find((a) => /^-r\S/.test(a))?.slice(2);
  if (req) return need(world, req);
  const editable = option(args, '-e', '--editable') ?? args.slice(1).find((a) => /^\.{1,2}($|[/[\\])/.test(a));
  if (editable === undefined) return skip('installs named packages');
  const dir = editable.replace(/\[.*$/, '') || '.';
  if (/^[\w-]+\+|:/.test(dir)) return skip('installs from a URL');
  if (world.find(dir).state === 'unknown') return skip("depends on something the file list can't show");
  const hit = ['pyproject.toml', 'setup.py', 'setup.cfg'].map((f) => world.find(dir + '/' + f));
  const good = hit.find((h) => h.state === 'found');
  if (good) return ok(`${good.full} is in the repo`);
  return stop('not-installable', `pip can't install ${dir === '.' ? 'this folder' : dir}: it has no pyproject.toml or setup.py.`, world.elsewhere('pyproject.toml').length ? `The repo does have ${world.elsewhere('pyproject.toml').join(' and ')}` : null);
}

function moduleAt(world, mod, extra = []) {
  if (world.pythonPath) return skip('PYTHONPATH changes where modules are found');
  const path = mod.split(':')[0].replace(/\./g, '/');
  if (!/^[\w/]+$/.test(path)) return skip('placeholder');
  for (const dir of ['', 'src/', ...extra.map((e) => e.replace(/\/?$/, '/'))]) {
    for (const end of ['.py', '/__init__.py', '/__main__.py', '']) {
      const r = world.find(dir + path + end);
      if (r.state === 'found') return ok(`${r.full} is in the repo`);
      if (r.state === 'unknown') return skip("depends on something the file list can't show");
    }
  }
  return null;
}

function python(args, world) {
  const m = args.indexOf('-m');
  const firstPlain = args.findIndex((a) => !a.startsWith('-'));
  if (m >= 0 && (firstPlain < 0 || m < firstPlain)) {
    const mod = args[m + 1];
    if (!mod) return null;
    if (mod === 'pip') return pip(args.slice(m + 2), world);
    if (mod === 'venv' || mod === 'virtualenv') { const d = positional(args.slice(m + 2))[0]; if (d) world.create(d); return skip('makes a virtual environment'); }
    if (Object.hasOwn(RULES, mod)) return RULES[mod](args.slice(m + 2), world);
    const top = mod.split('.')[0];
    const hit = moduleAt(world, mod);
    if (hit) return hit;
    // A dotted module whose first part is a folder here must be this project's own code.
    if (mod.includes('.') && [top, 'src/' + top].some((d) => world.find(d).state === 'found')) return stop('missing-module', `There is no Python module ${mod} in the repo.`);
    return skip('may be an installed module');
  }
  if (args.includes('-c')) return null;
  const file = args[firstPlain];
  if (!file || !/\.pyw?$/.test(file)) return null;
  return need(world, file, { what: 'script' });
}

function asgi(args, world) {
  const app = positional(args).find((a) => a.includes(':') && !/^\d|\/\//.test(a));
  if (!app) return null;
  const dir = option(args, '--app-dir', '--chdir');
  const hit = moduleAt(world, app, dir ? [dir] : []);
  if (hit) return hit;
  const file = app.split(':')[0].replace(/\./g, '/') + '.py';
  const other = world.elsewhere(file);
  return stop('missing-module', `The server is told to load ${app.split(':')[0]}, and there is no ${file} here.`, other.length ? `The repo does have ${other.join(' and ')}` : null);
}

function make(args, world) {
  if (args.some((a) => /^(-C|-f|--directory|--file)/.test(a))) return skip('uses another makefile');
  const names = ['Makefile', 'makefile', 'GNUmakefile'];
  const at = names.map((n) => world.find(n)).find((r) => r.state === 'found');
  if (!at) return need(world, 'Makefile');
  const target = positional(args).find((a) => !a.includes('='));
  if (!target) return ok(`${at.full} is in the repo`);
  if (isPlaceholder(target)) return skip('placeholder');
  const texts = world.places().flatMap((p) => names.map((n) => world.text(join(p, n) ?? ''))).filter((t) => t != null);
  const has = (t) => t.split('\n').some((l) => /^[^\t#=]+:(?!=)/.test(l) && l.split(':')[0].trim().split(/\s+/).includes(target));
  if (texts.some(has)) return ok(`"${target}" is a target in ${at.full}`);
  if (!texts.length || texts.some((t) => /^\s*-?include\b|%.*:|^\$\(/m.test(t)) || world.has(join(world.cwd, target) ?? '')) return skip('the makefile builds its targets dynamically');
  return stop('missing-target', `${at.full} has no "${target}" target.`);
}

function compose(args, world) {
  const verb = args.findIndex((a) => /^(up|down|build|run|exec|logs|ps|start|stop|restart|pull|config)$/.test(a));
  const file = option(verb < 0 ? args : args.slice(0, verb), '-f', '--file'); // "logs -f" means follow
  if (file) return need(world, file);
  const names = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'];
  const found = names.map((n) => world.find(n));
  const hit = found.find((r) => r.state === 'found');
  if (hit) return ok(`${hit.full} is in the repo`);
  if (found.some((r) => r.state === 'unknown')) return skip("depends on something the file list can't show");
  const other = names.flatMap((n) => world.elsewhere(n));
  return stop('missing-file', 'Docker Compose needs a compose file, and there is none here.', other.length ? `The repo does have ${other.join(' and ')}` : null);
}

function docker(args, world) {
  if (args[0] === 'compose') return compose(args.slice(1), world);
  const a = args[0] === 'buildx' ? args.slice(1) : args;
  if (a[0] !== 'build') return skip('needs Docker to know');
  const file = option(a, '-f', '--file');
  if (file) return need(world, file);
  const dir = a.at(-1);
  if (dir.startsWith('-') || isPlaceholder(dir)) return skip('builds from somewhere else');
  return need(world, dir + '/Dockerfile');
}

function copy(args, world) {
  const p = positional(args).filter((a) => !/^\/[a-z]$/i.test(a));
  if (p.length < 2) return null;
  const to = p.at(-1);
  const r = p.slice(0, -1).map((f) => need(world, f)).sort((a, b) => (b.status === STUCK) - (a.status === STUCK))[0];
  world.create(to); // carry on as if it worked, so one missing file is one finding
  return r;
}

const script = (...ext) => (args, world) => {
  const f = positional(args)[0];
  return f && ext.some((e) => f.endsWith(e)) ? need(world, f, { what: 'script' }) : null;
};
const project = (...names) => (args, world) => {
  const found = names.map((n) => world.find(n));
  const hit = found.find((r) => r.state === 'found');
  if (hit) return ok(`${hit.full} is in the repo`);
  return found.some((r) => r.state === 'unknown') ? skip("depends on something the file list can't show") : need(world, names[0]);
};
const when = (verbs, rule) => (args, world) => (verbs.includes(positional(args)[0]) ? rule(args, world) : null);
const makes = (args, world) => { positional(args).forEach((p) => world.create(p)); return skip('creates something new'); };

const RULES = {
  git: (a, w) => (a[0] === 'clone' ? clone(a, w) : null),
  cd, pushd: cd, 'Set-Location': cd,
  npm: js('npm'), yarn: js('yarn'), pnpm: js('pnpm'), bun: js('bun'),
  node: script('.js', '.mjs', '.cjs', '.ts'), tsx: script('.ts', '.tsx', '.js'), 'ts-node': script('.ts'),
  pip, pip3: pip, python, python3: python, py: python,
  uv(args, world) {
    if (args[0] === 'pip') return pip(args.slice(1), world);
    if (args[0] === 'sync') return args.some((a) => a.startsWith('--project') || a.startsWith('--directory')) ? null : need(world, 'pyproject.toml');
    if (args[0] === 'venv') { world.create(positional(args.slice(1))[0] ?? '.venv'); return skip('makes a virtual environment'); }
    if (args[0] !== 'run') return null;
    const rest = args.slice(1);
    if (rest[0]?.startsWith('-')) return null;
    if (/\.py$/.test(rest[0] ?? '')) return need(world, rest[0], { what: 'script' });
    return Object.hasOwn(RULES, rest[0] ?? '') && rest[0] !== 'uv' ? RULES[rest[0]]?.(rest.slice(1), world) ?? null : null;
  },
  poetry: when(['install'], project('pyproject.toml')),
  uvicorn: asgi, gunicorn: asgi, hypercorn: asgi,
  streamlit: (a, w) => (a[0] === 'run' && a[1] && !isPlaceholder(a[1]) && !/^-/.test(a[1]) ? need(w, a[1], { what: 'script' }) : null),
  bash: script('.sh'), sh: script('.sh'), zsh: script('.sh'),
  make, 'docker-compose': compose, docker,
  cp: copy, copy, 'Copy-Item': copy, mv: copy,
  mkdir: makes, touch: makes,
  cargo: when(['run', 'build', 'test'], (a, w) => (a.some((x) => /^--manifest-path|^-p$|^--package/.test(x)) ? null : need(w, 'Cargo.toml'))),
  go(args, world) {
    if (args[0] === 'mod') return args[1] === 'init' ? null : need(world, 'go.mod');
    if (args[0] !== 'run' && args[0] !== 'build') return null;
    const p = positional(args.slice(1)).find((a) => /^\.|\.go$/.test(a));
    return p && !p.includes('...') ? need(world, p) : null;
  },
  flutter: when(['run', 'pub', 'build'], project('pubspec.yaml')),
  mvn: project('pom.xml'),
  bundle: when(['install'], project('Gemfile')),
  composer: when(['install'], project('composer.json')),
};
