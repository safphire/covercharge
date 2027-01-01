// Turns a walk into a receipt: everything a stranger has to type, install and sign up for
// before the project runs for the first time.

import { walk } from './walk.js';
import { alternatives } from './choices.js';

const TOOLS = {
  git: 'Git', npm: 'Node.js', npx: 'Node.js', node: 'Node.js', yarn: 'Yarn', pnpm: 'pnpm', bun: 'Bun', bunx: 'Bun', deno: 'Deno',
  pip: 'Python', pip3: 'Python', python: 'Python', python3: 'Python', py: 'Python', venv: 'Python',
  uv: 'uv', uvx: 'uv', poetry: 'Poetry', conda: 'Conda', pipenv: 'Pipenv', docker: 'Docker', 'docker-compose': 'Docker', podman: 'Podman',
  make: 'Make', just: 'just', task: 'Task', cargo: 'Rust', rustup: 'Rust', go: 'Go', flutter: 'Flutter', dart: 'Flutter', java: 'Java', mvn: 'Maven', gradle: 'Gradle',
  './gradlew': 'Java', dotnet: '.NET', ruby: 'Ruby', bundle: 'Ruby', rails: 'Ruby', php: 'PHP', composer: 'PHP', mix: 'Elixir', swift: 'Swift',
  adb: 'Android tools', xcodebuild: 'Xcode', xcodegen: 'XcodeGen', pod: 'CocoaPods', open: null, ffmpeg: 'FFmpeg', ollama: 'Ollama', supabase: 'Supabase CLI',
  firebase: 'Firebase CLI', gcloud: 'Google Cloud CLI', aws: 'AWS CLI', vercel: 'Vercel CLI', wrangler: 'Wrangler', fly: 'Fly CLI', flyctl: 'Fly CLI',
  psql: 'PostgreSQL', createdb: 'PostgreSQL', 'redis-server': 'Redis', mongod: 'MongoDB', brew: 'Homebrew', cmake: 'CMake', ngrok: 'ngrok', cloudflared: 'cloudflared',
  eas: 'EAS CLI', expo: 'Node.js', forge: 'Foundry', anvil: 'Foundry', gh: 'GitHub CLI', kubectl: 'kubectl', terraform: 'Terraform',
};

/** Commands that start the thing, as opposed to getting ready for it. */
function starts(argv, own) {
  const a = argv.map((x) => x.replace(/\\/g, '/'));
  const t = a[0].split('/').pop().replace(/\.exe$/, '');
  const rest = a.slice(1), all = rest.join(' ');
  const LAUNCH = /^(start|dev|serve|demo|run|app|web|up|preview|play|launch|android|ios|desktop|simulate)([:-].*)?$/;
  if (own.has(t)) return !/^(init|setup|seed|migrate|login|auth|config|configure|install|version|help|doctor|--help|--version|-h)$/.test(rest[0] ?? '');
  if (/^(npm|yarn|pnpm|bun)$/.test(t)) { const v = rest.filter((x, i) => !x.startsWith('-') && !/^(--prefix|-C|--dir|--cwd|--filter|-F|-w|--workspace)$/.test(rest[i - 1] ?? '')); return LAUNCH.test(v[0] === 'run' ? v[1] ?? '' : v[0] === 'install' ? '' : v[0] ?? ''); }
  if (t === 'npx' || t === 'bunx') return /\b(expo (start|run)|vite$|vite (dev|preview)|next dev|serve|http-server|electron|wrangler dev|cap run)/.test(all);
  if (/^(uvicorn|gunicorn|hypercorn|streamlit|flask|chainlit|gradio|jupyter)$/.test(t)) return true;
  if (/^(python3?|py)$/.test(t)) {
    if (rest[0] === '-m') return !/^(pip|venv|virtualenv|ensurepip|pytest|unittest|compileall|spacy|playwright|alembic|ruff|mypy|build)$/.test(rest[1] ?? '') && !/(seed|migrat|test|setup|init|download|ingest|prepare)/i.test(rest[1] ?? '');
    const f = rest.find((x) => /\.py$/.test(x)) ?? '';
    return rest.includes('runserver') || (!!f && !/(seed|migrat|test|setup|init|download|install|ingest|prepare|generate|build|check|verify|create|fetch|convert|export)/i.test(f.split('/').pop()));
  }
  if (t === 'uv' && rest[0] === 'run') { const r = rest.slice(1).filter((x) => !x.startsWith('-')); return r.length > 0 && !/^(pytest|ruff|mypy|alembic|playwright|pre-commit)$/.test(r[0]) && (r.length > 1 && /^(python3?|uvicorn|streamlit)$/.test(r[0]) ? starts(r, own) : !/(seed|migrat|test|setup|init|download)/i.test(r[0])); }
  if (t === 'poetry' && rest[0] === 'run') return starts(rest.slice(1), own);
  if (t === 'docker' || t === 'docker-compose') return /(^|\s)up(\s|$)/.test(all) || rest[0] === 'run';
  if (t === 'make' || t === 'just' || t === 'task') return LAUNCH.test(rest.find((x) => !x.startsWith('-')) ?? '');
  if (t === 'node' || t === 'tsx') return /\.[cm]?[jt]s$/.test(rest.find((x) => !x.startsWith('-')) ?? '') && !/(seed|migrat|test|setup|build|check)/i.test(all);
  if (t === 'cargo' || t === 'flutter' || t === 'go' || t === 'dotnet' || t === 'swift') return rest[0] === 'run' || (t === 'cargo' && rest[0] === 'tauri');
  if (t === 'rails' || t === 'php') return /\b(server|s|serve|-S)\b/.test(all);
  if (t === 'open') return /\.(html|xcodeproj|xcworkspace)/.test(all);
  if (/^(start|run|dev|demo|launch)[\w-]*(\.sh|\.bat|\.ps1|\.cmd)?$/.test(t) && a[0].includes('/')) return true;
  if (t === 'bash' || t === 'sh') return /(^|\/)(start|run|dev|demo|launch)[\w-]*\.sh/.test(rest[0] ?? '');
  return false;
}

/** Commands this project installs for itself, from package.json "bin" and pyproject "[project.scripts]". */
function ownCommands(snap) {
  const own = new Set();
  for (const [file, text] of Object.entries(snap.contents)) {
    if (!text) continue;
    if (/package\.json$/.test(file)) {
      try { const j = JSON.parse(text); if (typeof j.bin === 'string') own.add(j.name?.split('/').pop()); else Object.keys(j.bin ?? {}).forEach((k) => own.add(k)); } catch { /* not ours to fix */ }
    } else if (/pyproject\.toml$/.test(file)) {
      const block = text.match(/^\[(?:project|tool\.poetry)\.scripts\]\s*\n([\s\S]*?)(?=^\[|(?![\s\S]))/m)?.[1] ?? '';
      for (const m of block.matchAll(/^\s*"?([\w.-]+)"?\s*=/gm)) own.add(m[1]);
    }
  }
  return own;
}

const KEY = /^(?:NEXT_PUBLIC_|VITE_|EXPO_PUBLIC_|REACT_APP_|PUBLIC_)?([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*?)_?(API_?KEY|ACCESS_?KEY(?:_ID)?|SECRET_?KEY|AUTH_?TOKEN|ACCESS_?TOKEN|BOT_?TOKEN|TOKEN|CLIENT_?ID|CLIENT_?SECRET|ACCOUNT_?SID|ANON_?KEY|SERVICE_ROLE_?KEY|SERVICE_KEY|PUBLISHABLE_KEY|KEY|PAT)$/;
// Secrets a stranger makes up for themselves. They cost a minute, not a sign-up.
const HOMEMADE = /JWT|SESSION|COOKIE|ENCRYPT|SIGNING|NEXTAUTH|^AUTH_|CSRF|CRON|ADMIN|INTERNAL|APP_|WEBHOOK|HMAC|SERVER|DEMO|^API_|DEVICE|BACKEND|BEARER|^SECRET|FLASK|DJANGO|PAIR|RELAY|GATEWAY|MASTER|SALT|INGEST|VAPID|LOCAL|DEV_|TEST|BRIDGE|OPERATOR|HUB_/;
const SAME = { META: 'Meta', MUSE: 'Meta', LLAMA: 'Meta', GEMINI: 'Google', GOOGLE: 'Google', GCP: 'Google', HF: 'Hugging Face', HUGGINGFACE: 'Hugging Face', HUGGING: 'Hugging Face',
  OPENAI: 'OpenAI', ANTHROPIC: 'Anthropic', CLAUDE: 'Anthropic', ELEVENLABS: 'ElevenLabs', ELEVEN: 'ElevenLabs', XI: 'ElevenLabs', GITHUB: 'GitHub', GH: 'GitHub', AWS: 'AWS', GROQ: 'Groq', SUPABASE: 'Supabase', TWILIO: 'Twilio', OPENROUTER: 'OpenRouter', FIREWORKS: 'Fireworks', BASETEN: 'Baseten', TELEGRAM: 'Telegram', DISCORD: 'Discord', SLACK: 'Slack', MODAL: 'Modal', REPLICATE: 'Replicate', CLOUDFLARE: 'Cloudflare', STRIPE: 'Stripe', MAPBOX: 'Mapbox', AZURE: 'Azure', FIREBASE: 'Firebase', SPOTIFY: 'Spotify', NOTION: 'Notion', VERCEL: 'Vercel', NGROK: 'ngrok', LIVEKIT: 'LiveKit', PAYPAL: 'PayPal', WHATSAPP: 'WhatsApp', CLERK: 'Clerk' };
const VAGUE = /^(OPEN|LLM|AI|FAKE|TRACE|VLM|COMPATIBLE|STORAGE|TRY|BLOB|KV|WA|OIDC|DASHBOARD|METRICS|PUBLIC|PRIVATE|USER|CLIENT|PROVIDER|CUSTOM|VISION|TEXT|IMAGE|SPEECH|VOICE|STT|TTS|EMBEDDING|CHAT|MY|THE|DB|DATABASE|S3|HTTP|MCP|WEB|JUDGE|PRIMARY|BACKUP|SECONDARY|FALLBACK|UPSTREAM|HOSTED|REMOTE)$/;

export function accounts(snap) {
  const found = new Map();
  const modelHost = /Meta Model API|Muse Spark|dev\.meta\.ai/i.test(snap.contents[snap.readme] ?? '') ? 'Meta' : 'Model provider';
  const add = (name, optional, where) => {
    const m = name.match(KEY);
    if (!m || HOMEMADE.test(name.replace(/^(NEXT_PUBLIC|VITE|EXPO_PUBLIC|REACT_APP)_/, ''))) return;
    const word = m[1].split('_')[0];
    // An unfamiliar name only counts as a sign-up when it asks for an API key outright.
    if (!SAME[word] && word !== 'MODEL' && (VAGUE.test(word) || !/API_?KEY$/.test(name))) return;
    const who = SAME[word] ?? (word === 'MODEL' ? modelHost : word[0] + word.slice(1).toLowerCase());
    const had = found.get(who);
    if (had) { had.optional &&= optional; if (!had.names.includes(name)) had.names.push(name); }
    else found.set(who, { who, names: [name], optional, where });
  };
  for (const [file, text] of Object.entries(snap.contents)) {
    if (!text || !/(^|\/)(\.?env[.\-_]|example\.env|sample\.env)/i.test(file)) continue;
    let note = [], optional = false;
    for (const row of text.split(/\r?\n/)) {
      if (!row.trim()) { note = []; optional = false; continue; }
      const v = row.match(/^\s*(#\s*)?(?:export\s+)?([A-Z][A-Z0-9_]+)\s*=\s*(.*)$/);
      if (!v) { if (/^\s*#/.test(row)) { note.push(row); optional = /optional|only (needed )?(if|for|when)|leave (it )?(blank|empty|unset)|not required|fallback/i.test(note.join(' ')); } continue; }
      const [, off, name, rest] = v;
      const value = rest.replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '').trim();
      if (value && !/your|xxx|<|\.\.\.|change|replace|here|insert|paste|todo|^sk-|placeholder|example/i.test(value)) continue; // a working default
      add(name, Boolean(off) || optional || /optional|leave (blank|empty)/i.test(rest), file);
    }
  }
  if (!found.size) { // no env example: fall back to what the README itself tells people to set
    for (const m of (snap.contents[snap.readme] ?? '').matchAll(/(?:^|[\s`$])(?:export\s+|set\s+|\$env:)?([A-Z][A-Z0-9_]*(?:API_KEY|_TOKEN|_SECRET))\s*=/gm)) add(m[1], false, snap.readme);
  }
  const model = found.get('Model provider'); // MODEL_API_KEY beside META_API_KEY is one sign-up, not two
  if (model && found.size > 1 && [...found.keys()].some((k) => ['Meta', 'OpenAI', 'Anthropic', 'Google'].includes(k))) found.delete('Model provider');
  return [...found.values()];
}

const HOSTED = /https?:\/\/[\w-]+(?:\.[\w-]+)*\.(?:vercel\.app|netlify\.app|github\.io|onrender\.com|railway\.app|fly\.dev|hf\.space|web\.app|firebaseapp\.com|pages\.dev|streamlit\.app|run\.app|workers\.dev|replit\.app|lovable\.app|surge\.sh)[^\s)"'<>\]]*/i;
const NO_KEY = /\b(?:no (?:api[ -])?keys?\b(?! (?:is|are) (?:stored|committed|logged))|without (?:an? |any )?(?:api )?keys?\b|no accounts?\b|(?:demo|mock|offline|replay|sample|simulated|fixture|dry[- ]run|stub) (?:mode|provider|model)\b|(?:no|zero|without(?: any)?) api (?:calls?|access)\b|mock (?:model )?provider|fully offline|(?:works?|runs?) offline|recorded (?:\w+ )?replay\b|["'`]mock["'`]|keyless\b|dry[- ]run until)|--(?:demo|mock|offline|replay)\b|\b[A-Z_]*(?:MOCK|DEMO|OFFLINE)[A-Z_]*=(?:1|true)/i;

// A demo on its own domain: trust it when the line says so and the link isn't a video, a repo or a local address.
const SAYS_LIVE = /\[try [^\]]+\]\(|\b(live[*_]*\s*[:–—-]|live[*_]* \[?https?:|live (demo|app|site|version|url|link|at|portal|instance|deployment)|try it|try the|hosted|deployed|demo( site| app| url)?\s*[:|]|web ?app|website|open the app|play (it|now))/i;
const NOT_APP = /youtu|youtube|instagram|facebook|news|blog|deploy\.workers|your-|<|vimeo|loom\.com|github\.com|githubusercontent|drive\.google|docs\.google|devpost|x\.com|twitter|linkedin|localhost|127\.0|meta\.(ai|com)|huggingface\.co\/(?!spaces)|npmjs|pypi|shields\.io|badge|img\.|\.(png|jpe?g|gif|svg|mp4|webp|pdf)|arxiv|wikipedia|openai\.com|nodejs|python\.org|docker\.com|astral\.sh|ollama\.com|apache\.org|opensource\.org|example\.|creativecommons|apps\.apple|play\.google/i;
function named(rows) {
  for (const [i, r] of rows.entries()) {
    if (/^\s*\|/.test(r) || !SAYS_LIVE.test(r)) continue;
    const url = [...r.matchAll(/https?:\/\/[^\s)"'<>\]`|]+/g)].map((m) => m[0]).find((u) => !NOT_APP.test(u));
    if (url) return { line: i + 1, text: url.replace(/[.,;:*`]+$/, '') };
  }
  return null;
}

function sideDoors(snap) {
  const rows = (snap.contents[snap.readme] ?? '').split(/\r?\n/);
  const look = (re) => { const i = rows.findIndex((r) => re.test(r) && !/shields\.io|badge/.test(r)); return i < 0 ? null : { line: i + 1, text: rows[i].match(re)[0].replace(/[.,;:*`]+$/, '') }; };
  return { live: look(HOSTED) ?? named(rows), noKey: look(NO_KEY) };
}

/**
 * @returns the walk plus `charge`: what it costs to get to the first start command.
 * total = commands + tools + accounts. Each counts as one thing to do or get; there is no hidden weighting.
 */
export function receipt(snap) {
  const w = walk(snap);
  const own = ownCommands(snap);
  const toolOf = (s) => { const t = s.argv[0].replace(/\\/g, '/'); return TOOLS[t] ?? TOOLS[t.split('/').pop()] ?? null; };
  const other = alternatives(w.steps, { toolOf, starts: (s) => starts(s.argv, own), isTool: (t) => Object.hasOwn(TOOLS, t) });
  const steps = w.steps.filter((s) => !other.has(s));
  const firstAt = steps.findIndex((s) => starts(s.argv, own));
  // Cloning a second time means a second set of instructions, so the first set ends there.
  const clones = steps.map((s, i) => (s.argv[0] === 'git' && s.argv[1] === 'clone' && s.status !== 'unchecked' ? i : -1)).filter((i) => i >= 0);
  const end = firstAt >= 0 ? firstAt + 1 : clones[1] ?? steps.length;
  const path = steps.slice(0, end);
  const tools = [...new Set(path.map(toolOf).filter(Boolean))];
  const acc = accounts(snap);
  const needed = acc.filter((a) => !a.optional);
  const doors = sideDoors(snap);
  const deadEnd = path.find((s) => s.status === 'stuck') ?? null;
  const trips = path.filter((s) => s.status === 'trip');
  const charge = {
    commands: path.length, tools, accounts: needed, optionalAccounts: acc.filter((a) => a.optional),
    alternatives: w.steps.filter((s) => other.has(s) && s.line <= (path.at(-1)?.line ?? 0)).map((s) => s.command),
    total: path.length + tools.length + needed.length, startsAt: firstAt < 0 ? null : firstAt + 1,
  };
  return { ...w, path, charge, doors, deadEnd, trips, laterDeadEnds: w.steps.filter((s) => s.status === 'stuck' && !path.includes(s)), licence: snap.files.some((f) => /^(licen[cs]e|copying|unlicense)/i.test(f)), advice: advise({ w, charge, doors, deadEnd, trips, path }) };
}

function advise({ w, charge, doors, deadEnd, trips, path }) {
  const out = [];
  if (w.verdict === 'no-readme') return ['Add a README. Without one, a stranger has nothing to follow.'];
  if (deadEnd) out.push(`Fix line ${deadEnd.line}: ${deadEnd.why}${deadEnd.fix ? ` ${deadEnd.fix}.` : ''}`);
  for (const t of trips.slice(0, 2)) out.push(`Line ${t.line}: ${t.why}${t.fix ? ` ${t.fix}.` : ''}`);
  if (!w.steps.length) out.push('Put the setup commands in a code block. This reader found none to follow.');
  else if (!charge.startsAt) out.push("Say how to start it. I couldn't find a command that launches the project.");
  if (charge.accounts.length && !doors.noKey) out.push(`Add a way to try it without ${charge.accounts.length === 1 ? `the ${charge.accounts[0].who} key` : `the ${charge.accounts.length} sign-ups`}, such as a demo mode with recorded answers.`);
  if (!doors.live) out.push('Link a live demo near the top, if it can run in a browser.');
  if (path.length > 8) out.push(`Wrap the ${path.length} commands in one script.`);
  return out;
}
