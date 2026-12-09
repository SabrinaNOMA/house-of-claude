'use strict';
// The board: the one place the three sessions meet. A JSON file in .house/, never a server.
// Every rule of the house that can be enforced is enforced here, not left to a prompt.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROLES = ['spec', 'code', 'control'];
// Who may hand work to whom: the human speaks to spec only, code and control never speak to each other.
const ROUTES = { spec: ['code', 'control'], code: ['spec'], control: ['spec'] };

class HouseError extends Error {}

// The board is the nearest .house folder above the session's folder, so three sessions opened in
// house/spec, house/code and house/control share house/.house with no path to write.
function find(from = process.cwd()) {
  for (let d = path.resolve(from); ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, '.house'))) return path.join(d, '.house');
    if (path.dirname(d) === d) return path.join(path.resolve(from), '.house');
  }
}

function open(dir) {
  const root = dir || process.env.HOUSE_DIR || find();
  const file = path.join(root, 'board.json');
  const priv = path.join(root, 'private');
  fs.mkdirSync(priv, { recursive: true });
  const empty = { specs: {}, handoffs: [], prs: [], verdicts: [], seals: {}, rules: [], next: 1 };
  const load = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : empty);
  const save = b => fs.writeFileSync(file, JSON.stringify(b, null, 2));
  const change = fn => { const b = load(); const out = fn(b); save(b); return out; };
  const now = () => new Date().toISOString();
  const id = (b, prefix) => prefix + '-' + b.next++;

  // Words the control session sealed as secret (names, quotes, figures from a hidden truth).
  // Kept in private/, which no tool reads back; only used to refuse text that contains them.
  const termsFile = path.join(priv, 'terms.json');
  const terms = () => (fs.existsSync(termsFile) ? JSON.parse(fs.readFileSync(termsFile, 'utf8')) : []);
  const leak = text => {
    const low = String(text || '').toLowerCase();
    return terms().filter(t => t && low.includes(t.toLowerCase()));
  };
  const guard = (text, what) => {
    if (leak(text).length) throw new HouseError(`${what} refused: it contains words sealed by the control session. Send totals, verdicts and general rules only.`);
  };

  return {
    root,
    board: () => load(),

    specPublish(role, { id: sid, title, problem, cause, solution, checks }) {
      if (role !== 'spec') throw new HouseError('Only the spec session writes specs.');
      if (!sid || !title || !Array.isArray(checks) || !checks.length) throw new HouseError('A spec needs an id, a title and at least one acceptance check.');
      for (const c of checks) if (!['proven', 'high', 'medium', 'decision'].includes(c.confidence)) throw new HouseError(`Check "${c.check}" needs a confidence: proven, high, medium or decision.`);
      return change(b => (b.specs[sid] = { id: sid, title, problem, cause, solution, checks, at: now() }));
    },

    specGet(sid) {
      const s = load().specs[sid];
      if (!s) throw new HouseError(`No spec ${sid}.`);
      return s;
    },

    // A handoff waits until the human approves it outside every session (house approve <id>).
    handoff(role, { to, text, spec }) {
      if (!(ROUTES[role] || []).includes(to)) throw new HouseError(`The ${role} session cannot hand work to ${to}. Allowed: ${(ROUTES[role] || []).join(', ')}.`);
      if (role === 'control' || to === 'code') guard(text, 'Handoff');
      return change(b => { const h = { id: id(b, 'H'), from: role, to, spec: spec || null, text, status: 'pending', at: now() }; b.handoffs.push(h); return h; });
    },

    inbox(role) {
      return load().handoffs.filter(h => h.to === role && h.status === 'approved' && !h.read);
    },

    markRead(role, hid) {
      return change(b => { const h = b.handoffs.find(x => x.id === hid && x.to === role); if (!h) throw new HouseError(`No message ${hid} for ${role}.`); h.read = now(); return h; });
    },

    prRegister(role, { spec, branch, url, netLines, tests }) {
      if (role !== 'code') throw new HouseError('Only the code session registers pull requests.');
      if (!Number.isFinite(netLines)) throw new HouseError('Say the net line count of the change.');
      return change(b => { const p = { id: id(b, 'PR'), spec, branch, url: url || null, netLines, tests: tests || null, at: now(), warning: netLines > 0 ? 'Adds lines: fund new code by deleting old.' : null }; b.prs.push(p); return p; });
    },

    // Control seals a set before its first run: the hash of its truth, and the words that must never leave.
    truthSeal(role, { set, truthHash, secretTerms }) {
      if (role !== 'control') throw new HouseError('Only the control session seals a truth.');
      if (!/^[a-f0-9]{64}$/i.test(truthHash || '')) throw new HouseError('truthHash must be a sha256 hex digest of the truth file.');
      if ((load().seals[set] || {}).spent) throw new HouseError(`Set ${set} is spent: build a new one.`);
      if (Array.isArray(secretTerms) && secretTerms.length) fs.writeFileSync(termsFile, JSON.stringify([...new Set([...terms(), ...secretTerms])], null, 2));
      return change(b => (b.seals[set] = { set, truthHash, at: now(), spent: false, terms: (secretTerms || []).length }));
    },

    setSpend(role, { set }) {
      if (role !== 'control') throw new HouseError('Only the control session spends a set.');
      return change(b => { if (!b.seals[set]) throw new HouseError(`Set ${set} was never sealed.`); b.seals[set].spent = now(); return b.seals[set]; });
    },

    verdictSubmit(role, { pr, spec, lines, misses, rules }) {
      if (role !== 'control') throw new HouseError('Only the control session gives a verdict.');
      if (!Array.isArray(lines) || !lines.length) throw new HouseError('A verdict has one line per check.');
      for (const l of lines) if (!['pass', 'fail', 'not_checked'].includes(l.result)) throw new HouseError(`Line "${l.check}": result is pass, fail or not_checked.`);
      guard(JSON.stringify({ lines, rules }), 'Verdict');
      const pass = lines.every(l => l.result === 'pass');
      return change(b => { const v = { id: id(b, 'V'), pr, spec, lines, misses: misses || { a: 0, b: 0, c: 0 }, rules: rules || [], pass, at: now() }; b.verdicts.push(v); return v; });
    },

    // Per-item detail for the human only: written to private/, never served by any tool.
    privateNote(role, { name, text }) {
      if (role !== 'control') throw new HouseError('Only the control session writes private notes.');
      const f = path.join(priv, String(name).replace(/\.md$/i, '').replace(/[^\w.-]/g, '_') + '.md');
      fs.writeFileSync(f, String(text));
      return { written: path.relative(root, f) };
    },

    ruleAdd(role, { rule, from }) {
      if (role !== 'spec') throw new HouseError('Only the spec session adds rules, after the human agrees.');
      guard(rule, 'Rule');
      return change(b => { const r = { id: id(b, 'R'), rule, from: from || null, at: now() }; b.rules.push(r); return r; });
    },

    // The human's hand, used by the CLI only: no MCP tool calls these.
    approve(hid, yes = true) {
      return change(b => { const h = b.handoffs.find(x => x.id === hid); if (!h) throw new HouseError(`No handoff ${hid}.`); if (h.status !== 'pending') throw new HouseError(`${hid} is already ${h.status}.`); h.status = yes ? 'approved' : 'rejected'; h.decided = now(); return h; });
    },

    status() {
      const b = load();
      const lastVerdict = pr => b.verdicts.filter(v => v.pr === pr).at(-1);
      return {
        waitingForYou: b.handoffs.filter(h => h.status === 'pending').map(h => ({ id: h.id, from: h.from, to: h.to, text: h.text })),
        prs: b.prs.map(p => { const v = lastVerdict(p.id); return { id: p.id, spec: p.spec, branch: p.branch, netLines: p.netLines, verdict: v ? (v.pass ? 'pass' : 'fail') : 'not checked', readyToMerge: !!(v && v.pass) }; }),
        sets: Object.values(b.seals).map(s => ({ set: s.set, spent: !!s.spent })),
        rules: b.rules.length,
      };
    },
  };
}

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

module.exports = { open, ROLES, ROUTES, HouseError, sha256 };
