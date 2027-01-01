import { receipt } from './src/receipt.js';
import { snapshotFromBrowser } from './src/source-github.js';
import { parseRepo } from './src/wanted.js';

const $ = (id) => document.getElementById(id);
/** Everything from a repo is shown as text, never as markup. */
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids.filter((k) => k != null)); return n; };
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const census = await fetch('census/summary.json').then((r) => r.json());
let current = null;

const line = (label, value, note) => [el('div', { className: 'line' }, el('span', { textContent: label }), el('i'), el('b', { textContent: value })), note ? el('p', { className: 'note', textContent: note }) : null];

function stampFor(r) {
  if (r.verdict === 'no-readme') return ['No sign on the door', false];
  if (!r.charge.startsAt) return ['No price posted', false];
  if (r.deadEnd) return ['Dead end', false];
  if (r.doors.live) return ['Free entry', true];
  if (r.charge.accounts.length && !r.doors.noKey) return ['Locked door', false];
  return r.charge.accounts.length ? ['No key needed', true] : ['Come on in', true];
}

function show(r, when) {
  current = r;
  const { charge: c, doors } = r;
  const [stamp, good] = stampFor(r);
  const names = c.accounts.map((a) => `${a.who} (${a.names.join(', ')})`).join('; ');
  const optional = c.optionalAccounts.length ? `Optional, not charged: ${c.optionalAccounts.map((a) => a.who).join(', ')}` : '';
  $('receipt').replaceChildren(el('div', { className: 'paper' },
    el('h3', { textContent: r.repo }),
    el('p', { className: 'sub', textContent: when }),
    ...line('Commands to type', c.commands, c.startsAt ? `up to "${r.path[c.startsAt - 1].command.slice(0, 60)}"${c.alternatives.length ? `. Not charged, other options: ${c.alternatives.join(', ')}` : ''}` : 'no start command found'),
    ...line('Tools to install', c.tools.length, c.tools.join(', ')),
    ...line('Sign-ups', c.accounts.length, names || optional),
    el('hr'),
    el('div', { className: 'line total' }, el('span', { textContent: c.startsAt ? 'Cover charge' : 'At least' }), el('i'), el('b', { textContent: c.total })),
    el('hr'),
    ...line('Live demo', doors.live ? 'yes' : 'none found', doors.live && `README line ${doors.live.line}: ${doors.live.text}`),
    ...line('Way in without keys', doors.noKey ? 'yes' : c.accounts.length ? 'none found' : 'not needed', doors.noKey && `README line ${doors.noKey.line}: "${doors.noKey.text}"`),
    ...line('Dead ends', r.counts.stuck),
    ...line('Licence', r.licence ? 'yes' : 'missing'),
    el('div', { className: `stamp${good ? ' good' : ''}`, textContent: stamp })));

  const words = { ok: 'Checks out', stuck: "Can't work", trip: 'Trips you', unchecked: 'Not checked' };
  const step = (s) => el('li', { className: s.status }, el('em', { textContent: words[s.status] }), el('code', { textContent: s.command }), el('span', { textContent: `Line ${s.line}: ${s.why}${s.fix ? ` ${s.fix}.` : ''}` }));
  const { path } = r;
  $('walknote').textContent = path.length ? `${plural(path.length, 'step')} from the README, in order, checked against ${plural(r.fileCount, 'file')} in the repo.` : 'The README has no commands this reader could follow.';
  $('steps').replaceChildren(...path.slice(0, 40).map(step), ...r.laterDeadEnds.map(step));
  $('advice').replaceChildren(...(r.advice.length ? r.advice : ['Nothing to fix. This is as cheap as it gets.']).map((a) => el('li', { textContent: a })));
  chart(c.startsAt ? c.total : null);
}

function chart(mine) {
  const most = Math.max(...Object.values(census.totals));
  $('chart').replaceChildren(...Array.from({ length: 30 }, (_, i) => {
    const n = i + 1, count = census.totals[n] ?? 0;
    const bar = el('div', { title: `${plural(count, 'project')} charge ${n}${n === 30 ? ' or more' : ''}` });
    bar.style.height = `${(count / most) * 88}%`;
    bar.dataset.n = n === 30 ? '30+' : n;
    if (mine !== null && Math.min(mine, 30) === n) { bar.className = 'you'; bar.dataset.you = 'This repo'; bar.style.setProperty('--lift', '206px'); bar.style.setProperty('--h', `${(count / most) * 0.88 * 227}px`); bar.append(el('i')); }
    return bar;
  }));
  const above = Object.entries(census.totals).filter(([t]) => Number(t) > mine).reduce((a, [, n]) => a + n, 0);
  $('chartnote').textContent = `${mine !== null ? `${Math.round((above / census.withStart) * 100)}% of these projects charge more than this repo. ` : ''}Cover charge across ${census.withStart} projects from Meta's 2026 AI hackathon: a random sample of ${census.sampled} repos, of which ${census.visible} were public and ${census.withStart} had a start command this reader could find. Checked on 1 January 2027.`;
}

const pct = (n) => `${Math.round((n / census.withStart) * 100)}%`;
$('figures').replaceChildren(...[
  [census.total.median, 'things to type, install or sign up for, at the median'],
  [pct(census.needsSignUp), 'ask for at least one sign-up'],
  [pct(census.locked), 'ask for a sign-up and show no live demo or key-free way in'],
  [census.deadEndAnywhere, `of ${census.visible} READMEs have a step that can't work. Wrong instructions are rare; costly ones aren't`],
].map(([n, t]) => el('div', {}, el('b', { textContent: n }), el('span', { textContent: t }))));

async function check(repo) {
  const status = $('status');
  status.className = ''; status.textContent = `Reading ${repo}…`; $('go').disabled = true;
  try {
    const snap = await snapshotFromBrowser(repo);
    show({ ...receipt(snap), fileCount: snap.files.length }, `checked ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`);
    status.textContent = '';
    history.replaceState(null, '', `?repo=${repo}`);
    document.title = `${repo} | Cover Charge`;
  } catch (e) {
    status.className = 'bad';
    status.textContent = e instanceof TypeError ? "Couldn't reach GitHub. Check your connection and try again." : e.message;
  } finally { $('go').disabled = false; }
}

$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  const repo = parseRepo($('repo').value);
  if (repo) check(repo);
  else { $('status').className = 'bad'; $('status').textContent = 'That doesn\'t look like a repo. Use owner/name, such as safphire/IrysQuest.'; }
});

const copy = (button, text) => navigator.clipboard.writeText(text).then(() => { const was = button.textContent; button.textContent = 'Copied'; setTimeout(() => { button.textContent = was; }, 1500); });
$('link').addEventListener('click', (e) => copy(e.currentTarget, `${location.origin}${location.pathname}?repo=${current.repo}`));
$('issue').addEventListener('click', (e) => copy(e.currentTarget, `### Getting started takes ${current.charge.total} steps, tools and sign-ups\n\nI followed the README as a newcomer, using [Cover Charge](${location.origin}${location.pathname}?repo=${current.repo}).\n\n${current.advice.map((a) => `- [ ] ${a}`).join('\n')}\n`));

const asked = parseRepo(new URLSearchParams(location.search).get('repo') ?? '');
const example = await fetch('examples/irysquest.json').then((r) => r.json());
if (asked) { $('repo').value = asked; await check(asked); }
if (!current) show({ ...receipt(example), fileCount: example.files.length }, 'example, saved 1 Jan 2027');
