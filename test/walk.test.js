import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receipt } from '../src/receipt.js';
import { parseRepo, pickReadme } from '../src/wanted.js';

const sh = (body, before = '') => `# App\n\n${before}\n\n\`\`\`bash\n${body}\n\`\`\`\n`;
/** files: a list of names, or { name: contents } where contents matter. */
function repo(readme, files = {}) {
  const contents = Array.isArray(files) ? {} : Object.fromEntries(Object.entries(files).filter(([, v]) => v !== null));
  return receipt({ repo: 'ana/app', files: ['README.md', ...(Array.isArray(files) ? files : Object.keys(files))], contents: { 'README.md': readme, ...contents }, readme: 'README.md' });
}
const statuses = (r) => r.steps.map((s) => s.status);
const pkg = (scripts) => JSON.stringify({ scripts });

test('a README that matches the repo has no dead ends', () => {
  const r = repo(sh('git clone https://github.com/ana/app\ncd app\nnpm install\nnpm run dev'), { 'package.json': pkg({ dev: 'vite' }) });
  assert.deepEqual(statuses(r), ['ok', 'ok', 'ok', 'ok']);
  assert.equal(r.charge.total, 4 + 2); // four commands, Git and Node.js
  assert.equal(r.deadEnd, null);
});

test('a missing file is a dead end, and the real location is suggested', () => {
  const r = repo(sh('pip install -r requirements.txt\npython app.py'), ['app.py', 'server/requirements.txt']);
  assert.equal(r.deadEnd.code, 'missing-file');
  assert.match(r.deadEnd.fix, /server\/requirements\.txt/);
});

test('a file excluded by .gitignore is called out as being only on the author\'s computer', () => {
  const r = repo(sh('cp .env.example .env'), { '.gitignore': '.env*\n', 'app.py': null });
  assert.equal(r.steps[0].code, 'ignored-file');
  assert.equal(repo(sh('cp .env.example .env'), { '.gitignore': '.env*\n!.env.example\n' }).steps[0].code, 'missing-file');
});

test('cd is followed, and subshells put the reader back', () => {
  const files = { 'web/package.json': pkg({ build: 'x' }), 'requirements.txt': null };
  assert.deepEqual(statuses(repo(sh('(cd web && npm run build)\npip install -r requirements.txt'), files)), ['ok', 'ok', 'ok']);
  const stuckInside = repo(sh('cd web\nnpm run build\npip install -r requirements.txt'), files);
  assert.equal(stuckInside.steps[2].code, 'go-back');
});

test('two folders in one block without cd .. trips the reader, not stops them', () => {
  const r = repo(sh('cd api\npip install -r requirements.txt\ncd web\nnpm install'), { 'api/requirements.txt': null, 'web/package.json': '{}' });
  assert.deepEqual(statuses(r), ['ok', 'ok', 'trip', 'ok']);
});

test('a comment about a second terminal resets where the reader is', () => {
  const r = repo(sh('cd api\nuvicorn main:app\n# in a second terminal\ncd web\nnpm install'), { 'api/main.py': null, 'web/package.json': '{}' });
  assert.ok(r.steps.every((s) => s.status === 'ok'));
});

test('prose that names a folder counts as telling the reader where to stand', () => {
  assert.equal(repo(sh('npm install', 'In the `web` folder:'), { 'web/package.json': '{}' }).steps[0].status, 'ok');
  assert.equal(repo(sh('npm install'), { 'web/package.json': '{}' }).steps[0].status, 'stuck');
});

test('missing npm scripts are found, and the script list is shown', () => {
  const r = repo(sh('npm run dev'), { 'package.json': pkg({ start: 'x' }) });
  assert.equal(r.deadEnd.code, 'missing-script');
  assert.match(r.deadEnd.fix, /start/);
});

test('npm ci without a lockfile is a dead end', () => {
  assert.equal(repo(sh('npm ci'), { 'package.json': '{}' }).steps[0].code, 'no-lockfile');
  assert.equal(repo(sh('npm ci'), { 'package.json': '{}', 'package-lock.json': null }).steps[0].status, 'ok');
});

test('make targets are checked, and dynamic makefiles are left alone', () => {
  assert.equal(repo(sh('make run'), { Makefile: 'run: build\n\techo\n' }).steps[0].status, 'ok');
  assert.equal(repo(sh('make demo'), { Makefile: 'run:\n\techo\n' }).steps[0].code, 'missing-target');
  assert.equal(repo(sh('make demo'), { Makefile: 'include more.mk\nrun:\n\techo\n' }).steps[0].status, 'unchecked');
});

test('python modules: src layout is fine, PYTHONPATH makes it unprovable', () => {
  assert.equal(repo(sh('uvicorn app.main:api'), ['src/app/main.py']).steps[0].status, 'ok');
  assert.equal(repo(sh('uvicorn app.main:api'), ['api/app/main.py']).steps[0].code, 'missing-module');
  assert.equal(repo(sh('export PYTHONPATH=api\nuvicorn app.main:api'), ['api/app/main.py']).steps[1].status, 'unchecked');
});

test('things made by earlier steps are not reported as missing', () => {
  for (const body of ['mkdir data\ncd data', 'unzip kit.zip\ncd kit', 'npx create-thing demo\ncd demo', 'python -m venv .venv\nsource .venv/bin/activate', 'cat > run.py << EOF\nhi\nEOF\npython run.py']) {
    assert.ok(!repo(sh(body)).steps.some((s) => s.status === 'stuck'), body);
  }
});

test('placeholders and other repos are never dead ends', () => {
  for (const body of ['cd /path/to/app', 'python <your-script>.py', 'git clone https://github.com/else/tool\ncd tool\nmake install', 'bash $HOME/x.sh', 'node a.js || node b.js'].slice(0, 4)) {
    assert.ok(!repo(sh(body)).steps.some((s) => s.status === 'stuck'), body);
  }
});

test('different capitals trip a Linux reader', () => {
  assert.equal(repo(sh('cd Backend'), ['backend/a.py']).steps[0].code, 'wrong-case');
});

test('docker compose logs -f is not read as a file option', () => {
  assert.equal(repo(sh('docker compose logs -f web'), ['compose.yaml']).steps[0].status, 'ok');
});

test('output and file trees are not read as commands', () => {
  const r = repo('# App\n\n```\nsrc/\n  main.py\n```\n\n```console\n$ python app.py\npython is running\n```\n\n```json\n{"npm": 1}\n```\n', ['app.py']);
  assert.deepEqual(r.steps.map((s) => s.command), ['python app.py']);
});

test('numbered steps with inline commands are read', () => {
  const r = repo('# App\n\n1. Run `npm install`\n2. Run `npm start`\n', { 'package.json': pkg({ start: 'x' }) });
  assert.equal(r.charge.commands, 2);
});

test('the charge stops at the first start command', () => {
  const r = repo(sh('npm install\nnpm start\nnpm test\nnpm run deploy'), { 'package.json': pkg({ start: 'x', test: 'x' }) });
  assert.equal(r.charge.commands, 2);
  assert.equal(r.deadEnd, null);
  assert.equal(r.laterDeadEnds.length, 1);
});

test("a project's own command counts as starting it", () => {
  const r = repo(sh('pip install -e .\nquest init\nquest play\npytest'), { 'pyproject.toml': '[project.scripts]\nquest = "q:main"\n\n[tool.x]\na = 1\n' });
  assert.equal(r.charge.startsAt, 3);
});

test('sign-ups: grouped by service, without homemade secrets, defaults or optional keys', () => {
  const env = ['TWILIO_ACCOUNT_SID=', 'TWILIO_AUTH_TOKEN=', 'JWT_SECRET=', 'PORT=3000', 'OPENAI_API_KEY=sk-your-key', '', '# Optional: nicer voices', 'ELEVENLABS_API_KEY='].join('\n');
  const r = repo(sh('npm start'), { 'package.json': pkg({ start: 'x' }), '.env.example': env });
  assert.deepEqual(r.charge.accounts.map((a) => a.who), ['Twilio', 'OpenAI']);
  assert.deepEqual(r.charge.optionalAccounts.map((a) => a.who), ['ElevenLabs']);
});

test('side doors: live links and key-free modes, but not videos or badges', () => {
  const at = (text) => repo(`# App\n\n${text}\n${sh('npm start')}`, { 'package.json': pkg({ start: 'x' }) }).doors;
  assert.ok(at('**Live:** https://app.example.net').live === null); // example.* is a placeholder domain
  assert.equal(at('**Live:** https://app.ana.dev').live.text, 'https://app.ana.dev');
  assert.equal(at('[Live demo](https://youtu.be/abc)').live, null);
  assert.ok(at('Runs in demo mode, no API key needed.').noKey);
  assert.equal(at('API keys are stored on the server.').noKey, null);
});

test('no README, no commands and no start command are reported, not priced as free', () => {
  assert.equal(receipt({ repo: 'a/b', files: ['x.py'], contents: {}, readme: null }).verdict, 'no-readme');
  assert.equal(repo('# App\n\nHello').verdict, 'no-steps');
  assert.equal(repo(sh('npm install'), { 'package.json': '{}' }).charge.startsAt, null);
});

test('hostile input does not crash or hang', () => {
  for (const body of ['constructor', '__proto__ x', 'cd '.repeat(3000), `cd ${'../'.repeat(3000)}`, '"'.repeat(999), '(((((', ')))', 'npm run __proto__', `a${'\\'.repeat(5000)}`]) repo(sh(body), { 'package.json': '{"scripts":null}', Makefile: 'a:' });
  assert.ok(repo(`\`\`\`bash\n${'#'.repeat(50000)}`));
});

test('repo names are read from any GitHub link, and the root README wins', () => {
  for (const s of ['ana/app', 'https://github.com/ana/app', 'github.com/ana/app.git', 'https://github.com/ana/app/tree/main/x?y=1']) assert.equal(parseRepo(s), 'ana/app');
  assert.equal(parseRepo('https://evil.test/ana/app/x'), null);
  assert.equal(pickReadme(['docs/README.md', 'readme.txt', 'README.md']), 'README.md');
});

const npmApp = { 'package.json': pkg({ dev: 'x', build: 'x', seed: 'x' }) };
const lead = 'git clone https://github.com/ana/app\ncd app\nnpm install\n';
const price = (body, files = npmApp) => repo(sh(body), files).charge;

test('"# or" offers a choice, so only the first option is charged', () => {
  assert.equal(price(lead + 'npm run dev').total, 6);
  const c = price(lead + '# or\nyarn\n# or\npnpm install\n# or\nbun install\nnpm run dev');
  assert.equal(c.total, 6);
  assert.deepEqual(c.tools, ['Git', 'Node.js']);
  assert.deepEqual(c.alternatives, ['yarn', 'pnpm install', 'bun install']);
  for (const or of ['# or:', '# OR', '# or with yarn', '# or yarn', '# Alternatively', '# or if you use yarn']) assert.equal(price(`${lead}${or}\nyarn\nnpm run dev`).total, 6, or);
});

test('an option can take several commands', () => {
  const uv = price('python -m venv .venv\npip install -r requirements.txt\n# or with uv\nuv venv\nuv pip install -r requirements.txt\npython app.py', ['app.py', 'requirements.txt']);
  assert.deepEqual([uv.commands, uv.tools], [3, ['Python']]);
  assert.equal(price(lead + '# or\ncd . && yarn\nnpm run dev').total, 6);
});

test('commands after the last option are still charged', () => {
  const c = price(lead + '# or\nyarn\nnpm run build\nnpm run dev');
  assert.equal(c.commands, 5);
});

test('"or" that is not an alternative changes nothing', () => {
  const plain = price(lead + 'npm run seed\nnpm run dev').total;
  for (const note of ['# or yarn', '# or yarn install', '# or: make seed', '# Or, to also add demo data:', '# origin data', '# install or update', '# organise the data']) assert.equal(price(`${lead}${note}\nnpm run seed\nnpm run dev`).total, plain, note);
  assert.equal(price('# or\nnpm install\nnpm run dev').commands, 2); // nothing above it to replace
  assert.equal(price(lead + '# or\n# Add demo data\nnpm run seed\nnpm run dev').total, plain);
});

test('an option that launches the project still counts as the start', () => {
  const c = price('npm install\n# or\ndocker compose up', { ...npmApp, 'compose.yaml': '' });
  assert.equal(c.startsAt, 2);
});

test('a broken option is reported without blocking the path', () => {
  const r = repo(sh('npm install\n# or\nnpm ci\nnpm run dev'), npmApp);
  assert.equal(r.deadEnd, null);
  assert.deepEqual(r.laterDeadEnds.map((s) => s.code), ['no-lockfile']);
});
