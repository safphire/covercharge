// Pulls the steps a reader would follow out of a README, in reading order.

const SHELL = new Set(['bash', 'sh', 'shell', 'zsh', 'console', 'terminal', 'shell-session', 'shellsession',
  'powershell', 'ps1', 'pwsh', 'ps', 'bat', 'batch', 'cmd', 'fish']);

// A block with no language may be a file tree or program output, and inline code may be anything.
// In those places only lines that start with one of these count as commands.
const KNOWN = /^(?:sudo\s+)?(?:git\s+clone|cd|npm|npx|pnpm|yarn|bun|node|pip3?|python3?|py|uv|uvicorn|streamlit|flask|poetry|docker|docker-compose|make|just|cp|copy|bash|sh|go|cargo|\.\/[\w/-]+(?:\.sh)?|source|mkdir)(?:\s|$)/;

/** @returns {{heading:string, context:string, line:number, lines:{text:string,line:number}[]}[]} */
export function readBlocks(markdown) {
  // Blank out HTML comments but keep their newlines, so line numbers stay true.
  const rows = markdown.replace(/\r\n?/g, '\n').replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, '')).split('\n');
  const blocks = [];
  let heading = '', prose = [], fence = null;

  rows.forEach((row, i) => {
    const line = i + 1;
    if (fence) {
      const close = row.match(/^\s*(`{3,}|~{3,})\s*$/);
      if (close && close[1][0] === fence.mark[0] && close[1].length >= fence.mark.length) {
        const lines = commandLines(fence);
        if (lines.length) blocks.push({ heading, context: prose.slice(-4).join('\n'), line: fence.line, lines });
        fence = null;
        prose = [];
      } else fence.rows.push({ text: row, line });
      return;
    }
    const open = row.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+|>\s*)?(`{3,}|~{3,})\s*\{?\.?([\w+-]*)[^`]*$/);
    if (open) { fence = { mark: open[1], lang: open[2].toLowerCase(), line, rows: [] }; return; }
    const h = row.match(/^\s{0,3}#{1,6}\s+(.*?)\s*#*\s*$/);
    if (h) { heading = h[1].replace(/[*_`]/g, ''); prose = []; return; }
    if (!row.trim()) return;
    prose.push(row);
    // Numbered steps often carry their command inline: "2. Run `npm install`".
    if (/^\s*\d+[.)]\s/.test(row)) {
      const lines = [...row.matchAll(/`([^`]+)`/g)].map((m) => m[1].trim())
        .filter((c) => KNOWN.test(c) && /\s/.test(c)).map((text) => ({ text, line }));
      if (lines.length) blocks.push({ heading, context: prose.slice(-4).join('\n'), line, lines });
    }
  });
  return blocks;
}

function commandLines({ lang, rows }) {
  if (lang && !SHELL.has(lang)) return [];
  const prompt = /^\s*(?:\([\w.-]+\)\s*)?(?:\$|PS [^>]*>|[A-Z]:\\[^>]*>|>|%)\s+/;
  const session = rows.some((r) => /^\s*(?:\([\w.-]+\)\s*)?\$\s+\S/.test(r.text));
  let out = rows;
  if (session) out = rows.filter((r) => prompt.test(r.text) || /^\s*#/.test(r.text)); // the rest is output
  out = out.map((r) => ({ ...r, text: r.text.replace(prompt, '') }));
  if (!SHELL.has(lang)) out = out.filter((r) => KNOWN.test(r.text.trim()) || /^\s*#\s/.test(r.text));
  return out.some((r) => r.text.trim() && !/^\s*(#|REM\b|::)/i.test(r.text)) ? out : [];
}
