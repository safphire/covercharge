// A small shell reader: enough to split README commands into words. It never runs anything.

/** Joins continuations, drops heredoc bodies, and splits on && || ; | and newlines. */
export function readCommands(lines) {
  const out = [];
  let heredoc = null, held = null;
  for (const { text, line } of lines) {
    if (heredoc) { if (text.trim() === heredoc) heredoc = null; continue; }
    const joined = held ? { text: held.text + ' ' + text.trim(), line: held.line } : { text, line };
    held = null;
    if (/(?:\\|\s\^|\s`)\s*$/.test(joined.text) && !/^\s*#/.test(joined.text)) {
      held = { text: joined.text.replace(/[\\^`]\s*$/, ''), line: joined.line };
      continue;
    }
    const doc = joined.text.match(/<<-?\s*['"]?(\w+)['"]?/);
    if (doc) heredoc = doc[1];
    out.push(...split(joined.text, joined.line));
  }
  if (held) out.push(...split(held.text, held.line));
  return out;
}

function split(text, line) {
  const cmds = [];
  let words = [], word = null, quote = null, quoted = false, redirect = null, writes = [], start = 0, orElse = false, comment = '', depth = 0;
  const endWord = () => {
    if (word === null) return;
    if (redirect) { if (redirect === '>') writes.push(word); redirect = null; }
    else words.push({ text: word, quoted });
    word = null; quoted = false;
  };
  const endCmd = (end, op) => {
    endWord();
    if (words.length || writes.length) cmds.push(make(words, writes, text.slice(start, end).trim(), line, orElse));
    words = []; writes = []; orElse = op === '||';
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === quote) quote = null; else word += c; continue; }
    if (c === '"' || c === "'") { quote = c; word ??= ''; quoted = true; continue; }
    if (c === '#' && word === null) { comment = text.slice(i + 1).trim(); endCmd(i); start = text.length; break; }
    if (/\s/.test(c)) { endWord(); continue; }
    if (c === '<' && /^<[^<>\s][^<>]*>/.test(text.slice(i))) { // <placeholder>
      const m = text.slice(i).match(/^<[^<>]*>/)[0];
      word = (word ?? '') + m; i += m.length - 1; continue;
    }
    if (c === '>' || c === '<') {
      if (/^\d$/.test(word ?? '')) word = null;
      endWord(); redirect = c; while (text[i + 1] === c || text[i + 1] === '&') i++;
      continue;
    }
    if ((c === '(' && word === null && !words.length) || (c === ')' && depth)) { // ( cd web && npm ci )
      endCmd(i); start = i + 1;
      if (c === '(') { depth++; cmds.push({ group: 'open', argv: [], writes: [], raw: '', line }); }
      else { depth--; cmds.push({ group: 'close', argv: [], writes: [], raw: '', line }); }
      continue;
    }
    if (c === ';' || c === '|' || c === '&') {
      const op = text[i + 1] === c ? c + c : c;
      endCmd(i, op); i += op.length - 1; start = i + 1; continue;
    }
    word = (word ?? '') + c;
  }
  if (start < text.length || words.length || word !== null) endCmd(text.length);
  if (comment) { if (cmds.length) cmds.at(-1).comment = comment; else cmds.push({ comment, line, argv: [], raw: '', writes: [] }); }
  return cmds;
}

function make(words, writes, raw, line, optional) {
  let w = words.map((x) => x.text);
  while (w.length && /^[A-Za-z_]\w*=/.test(w[0])) w.shift(); // FOO=bar cmd
  while (['sudo', 'time', 'exec', 'nohup', 'call', 'command'].includes(w[0])) w.shift();
  if (w[0] === 'cross-env') { w.shift(); while (/^\w+=/.test(w[0] ?? '')) w.shift(); }
  return { argv: w, writes, raw: raw.replace(/\s+/g, ' '), line, optional, comment: '' };
}

/** Text the reader is meant to replace, or the shell would expand. Never treated as a real path. */
export const isPlaceholder = (s) =>
  /[<>{}$*?[\]]|\.\.\.|…/.test(s) || /^~|^\/|^[A-Za-z]:[\\/]|^https?:|^%/.test(s) ||
  /(^|[/_-])(your|my|path[-_]to|example)([-_/]|$)|yourusername|your[a-z]*name|xxx|path\/to/i.test(s);
