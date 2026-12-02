/**
 * Minimal robots.txt check: honours Allow/Disallow for our UA token or "*",
 * longest match wins, Allow wins ties. Good enough for single-page fetches.
 */
export const ROBOTS_TOKEN = 'morningread';

interface Rule {
  allow: boolean;
  path: string;
}

function groupsFor(txt: string, token: string): Rule[] | null {
  const lines = txt.split(/\r?\n/).map((l) => l.replace(/#.*$/, '').trim());
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let cur: { agents: string[]; rules: Rule[] } | null = null;
  let lastWasAgent = false;
  for (const line of lines) {
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1].toLowerCase();
    const val = m[2].trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [] };
        groups.push(cur);
      }
      cur.agents.push(val.toLowerCase());
      lastWasAgent = true;
    } else {
      lastWasAgent = false;
      if (!cur) continue;
      if (key === 'allow' || key === 'disallow') {
        if (key === 'disallow' && val === '') continue; // empty Disallow = allow all
        cur.rules.push({ allow: key === 'allow', path: val });
      }
    }
  }
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && token.includes(a)));
  if (specific.length) return specific.flatMap((g) => g.rules);
  const star = groups.filter((g) => g.agents.includes('*'));
  return star.length ? star.flatMap((g) => g.rules) : null;
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith('$');
  const body = (anchored ? pattern.slice(0, -1) : pattern)
    .split('*')
    .map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${body}${anchored ? '$' : ''}`).test(path);
}

export function isAllowed(robotsTxt: string, pathAndQuery: string, token = ROBOTS_TOKEN): boolean {
  const rules = groupsFor(robotsTxt, token);
  if (!rules) return true;
  let best: Rule | null = null;
  for (const r of rules) {
    if (!matches(r.path, pathAndQuery)) continue;
    if (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow)) best = r;
  }
  return best ? best.allow : true;
}
