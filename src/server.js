'use strict';
// The House of Claude MCP server: one server, three faces. HOUSE_ROLE picks the face,
// and a session only ever sees the tools of its role. No dependency: MCP over stdio, JSON-RPC 2.0, one message per line.
const { open, ROLES, HouseError } = require('./board');

module.exports = function serve() {
const role = process.env.HOUSE_ROLE;
if (!ROLES.includes(role)) { process.stderr.write(`Set HOUSE_ROLE to one of: ${ROLES.join(', ')}\n`); process.exit(1); }
const house = open();

const str = d => ({ type: 'string', description: d });
const obj = (properties, required) => ({ type: 'object', properties, required });
const TOOLS = [
  { name: 'board', roles: ROLES, description: 'What waits for the human, each pull request and its verdict, the sets and their state.', inputSchema: obj({}), run: () => house.status() },
  { name: 'spec_get', roles: ROLES, description: 'Read a spec: problem, cause, solution, acceptance checks with their confidence.', inputSchema: obj({ id: str('Spec id') }, ['id']), run: a => house.specGet(a.id) },
  { name: 'spec_publish', roles: ['spec'], description: 'Write or replace a spec. Each check has a confidence: proven, high, medium or decision.',
    inputSchema: obj({ id: str('Short id, e.g. S1'), title: str('One line'), problem: str('What is wrong, as the user sees it'), cause: str('Why, with the proof'), solution: str('What to change'),
      checks: { type: 'array', items: obj({ check: str('What must be true'), confidence: { type: 'string', enum: ['proven', 'high', 'medium', 'decision'] } }, ['check', 'confidence']) } }, ['id', 'title', 'checks']),
    run: a => house.specPublish(role, a) },
  { name: 'handoff', roles: ROLES, description: 'Send work to another session. It waits until the human approves it with `house approve <id>`, outside every session.',
    inputSchema: obj({ to: { type: 'string', enum: ['spec', 'code', 'control'] }, text: str('The message'), spec: str('Spec id, if any') }, ['to', 'text']),
    run: a => house.handoff(role, a) },
  { name: 'inbox', roles: ROLES, description: 'Messages for this session that the human approved and that are not read yet.', inputSchema: obj({}), run: () => house.inbox(role) },
  { name: 'mark_read', roles: ROLES, description: 'Mark an inbox message as read.', inputSchema: obj({ id: str('Handoff id') }, ['id']), run: a => house.markRead(role, a.id) },
  { name: 'pr_register', roles: ['code'], description: 'Register a pull request for a spec, with its net line count and test result.',
    inputSchema: obj({ spec: str('Spec id'), branch: str('Branch'), url: str('Pull request URL'), netLines: { type: 'number' }, tests: str('e.g. 412/412 pass') }, ['spec', 'branch', 'netLines']),
    run: a => house.prRegister(role, a) },
  { name: 'truth_seal', roles: ['control'], description: 'Seal a test set before its first run: the sha256 of its truth file, and the words that must never leave control (names, quotes, figures).',
    inputSchema: obj({ set: str('Set name'), truthHash: str('sha256 hex of the truth file'), secretTerms: { type: 'array', items: { type: 'string' } } }, ['set', 'truthHash']),
    run: a => house.truthSeal(role, a) },
  { name: 'set_spend', roles: ['control'], description: 'Mark a set as used. A spent set is never sealed or run again as a blind check.', inputSchema: obj({ set: str('Set name') }, ['set']), run: a => house.setSpend(role, a) },
  { name: 'verdict_submit', roles: ['control'], description: 'One line per check (pass, fail, not_checked), the misses (a: never proposed, b: refused by a code check, c: proposed wrong) and general rules. Refused if it holds a sealed word.',
    inputSchema: obj({ pr: str('PR id from the board'), spec: str('Spec id'), lines: { type: 'array', items: obj({ check: str('Check'), result: { type: 'string', enum: ['pass', 'fail', 'not_checked'] }, note: str('Totals only') }, ['check', 'result']) },
      misses: obj({ a: { type: 'number' }, b: { type: 'number' }, c: { type: 'number' } }), rules: { type: 'array', items: { type: 'string' } } }, ['pr', 'lines']),
    run: a => house.verdictSubmit(role, a) },
  { name: 'private_note', roles: ['control'], description: 'Write per-item detail for the human to .house/private/. No tool reads it back.', inputSchema: obj({ name: str('File name'), text: str('Markdown') }, ['name', 'text']), run: a => house.privateNote(role, a) },
  { name: 'rule_add', roles: ['spec'], description: 'Record a general rule the human agreed to, learned from a miss.', inputSchema: obj({ rule: str('The rule, in general words'), from: str('Verdict id') }, ['rule']), run: a => house.ruleAdd(role, a) },
];
const mine = TOOLS.filter(t => t.roles.includes(role));

const send = m => process.stdout.write(JSON.stringify(m) + '\n');
const reply = (id, result) => send({ jsonrpc: '2.0', id, result });
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } });

function handle(m) {
  if (m.id === undefined) return; // notifications need no answer
  if (m.method === 'initialize') return reply(m.id, { protocolVersion: (m.params || {}).protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'house-of-claude', version: '0.1.0' }, instructions: `You are the ${role} session of a House of Claude. Use only these tools to meet the other sessions.` });
  if (m.method === 'ping') return reply(m.id, {});
  if (m.method === 'tools/list') return reply(m.id, { tools: mine.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) });
  if (m.method === 'tools/call') {
    const t = mine.find(x => x.name === (m.params || {}).name);
    if (!t) return reply(m.id, { isError: true, content: [{ type: 'text', text: `The ${role} session has no tool ${(m.params || {}).name}.` }] });
    try { return reply(m.id, { content: [{ type: 'text', text: JSON.stringify(t.run((m.params || {}).arguments || {}), null, 2) }] }); }
    catch (e) { if (e instanceof HouseError) return reply(m.id, { isError: true, content: [{ type: 'text', text: e.message }] }); throw e; }
  }
  return fail(m.id, -32601, `Unknown method ${m.method}`);
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', chunk => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (!line) continue;
    let m; try { m = JSON.parse(line); } catch { fail(null, -32700, 'Parse error'); continue; }
    try { handle(m); } catch (e) { fail(m.id ?? null, -32603, e.message); }
  }
});
};
