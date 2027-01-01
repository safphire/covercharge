// "npm install", "# or", "yarn": three lines, one choice. Finds the steps that only repeat an earlier one
// another way, so a README that welcomes more people doesn't look more expensive.

const OR = /^\W*(?:or|alternatively)\b[\s:,(-]*(.*)$/i;
// "Or, to also seed the database" adds something. It doesn't replace the step above.
const ADDS = /\b(also|as well|too|additionally|afterwards?|then)\b/i;

/** Does this comment offer the next command in place of the one before it? */
function offers(comment, next, isTool) {
  const rest = comment?.match(OR)?.[1].replace(/[\s:.)]+$/, '');
  if (rest === undefined || ADDS.test(rest)) return false;
  const words = rest.replace(/`/g, '').split(/\s+/).filter(Boolean);
  if (!words.length || !isTool(words[0])) return true; // "or", "or with yarn"
  // "# or yarn" labels the yarn command below it. Above any other command, it was the whole alternative.
  return words.length === 1 ? next.argv[0] === words[0] : next.command.startsWith(words.join(' '));
}

/**
 * @param steps  from walk(); `before` is the comment line above a step that follows another in its block
 * @param toolOf names the tool a step needs, or null
 * @param starts says whether a step launches the project
 * @returns a Set of steps that are alternatives to one already counted
 */
export function alternatives(steps, { toolOf, starts, isTool }) {
  const found = new Set(), used = new Set();
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (!offers(s.before, s, isTool)) { used.add(toolOf(s)); continue; }
    // Only the line under the "or" is surely the other option. Later lines join it while they stay directly
    // below and use a tool that nothing before the "or" needed, such as "uv venv" then "uv pip install".
    const tool = toolOf(s), fresh = tool && !used.has(tool);
    const option = [s];
    for (let n = steps[i + 1]; n && n.block === s.block; n = steps[i + option.length]) {
      const last = option.at(-1);
      if (n.line === s.line || (fresh && !n.before && n.line - last.line <= 1 && toolOf(n) === tool && !starts(n))) option.push(n);
      else break;
    }
    // The path ends at the first start command. If this option launches the project and the step above didn't,
    // they aren't two ways to do the same thing.
    if (option.some(starts)) { used.add(tool); continue; }
    option.forEach((o) => found.add(o));
    i += option.length - 1;
  }
  return found;
}
