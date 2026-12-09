'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { open, sha256 } = require('../src/board');

const fresh = () => open(fs.mkdtempSync(path.join(os.tmpdir(), 'house-')));
const spec = { id: 'S1', title: 'Totals add up', problem: 'The chart stops at 81%', cause: 'New holders are not drawn', solution: 'Draw every holder', checks: [{ check: 'Chart sums to 100%', confidence: 'proven' }] };

test('only spec writes specs, and every check has a confidence', () => {
  const h = fresh();
  assert.throws(() => h.specPublish('code', spec), /Only the spec session/);
  assert.throws(() => h.specPublish('spec', { ...spec, checks: [{ check: 'x' }] }), /needs a confidence/);
  h.specPublish('spec', spec);
  assert.equal(h.specGet('S1').title, 'Totals add up');
});

test('a handoff waits for the human, then reaches only its addressee', () => {
  const h = fresh();
  const m = h.handoff('spec', { to: 'code', text: 'Build S1', spec: 'S1' });
  assert.equal(h.inbox('code').length, 0);
  assert.equal(h.status().waitingForYou[0].id, m.id);
  h.approve(m.id);
  assert.equal(h.inbox('code').length, 1);
  assert.equal(h.inbox('control').length, 0);
  h.markRead('code', m.id);
  assert.equal(h.inbox('code').length, 0);
  assert.throws(() => h.approve(m.id), /already approved/);
});

test('code and control never speak to each other', () => {
  const h = fresh();
  assert.throws(() => h.handoff('code', { to: 'control', text: 'check me' }), /cannot hand work to control/);
  assert.throws(() => h.handoff('control', { to: 'code', text: 'fix this' }), /cannot hand work to code/);
});

test('sealed words never leave control, nor reach code through spec', () => {
  const h = fresh();
  h.truthSeal('control', { set: 'set-1', truthHash: sha256('truth'), secretTerms: ['Acme Holding'] });
  assert.throws(() => h.verdictSubmit('control', { pr: 'PR-1', lines: [{ check: 'holders', result: 'fail', note: 'missed acme holding' }] }), /sealed by the control session/);
  assert.throws(() => h.handoff('spec', { to: 'code', text: 'Acme Holding is missing' }), /sealed/);
  const v = h.verdictSubmit('control', { pr: 'PR-1', lines: [{ check: 'holders', result: 'fail', note: '14/15' }], misses: { a: 1, b: 0, c: 0 }, rules: ['A holder named only in a table footer counts'] });
  assert.equal(v.pass, false);
  assert.ok(!JSON.stringify(h.board()).includes('Acme'), 'the board never stores sealed words');
});

test('a spent set cannot be sealed again', () => {
  const h = fresh();
  h.truthSeal('control', { set: 'set-1', truthHash: sha256('t') });
  h.setSpend('control', { set: 'set-1' });
  assert.throws(() => h.truthSeal('control', { set: 'set-1', truthHash: sha256('t2') }), /spent/);
});

test('a PR is ready to merge only after a passing verdict, and added lines are flagged', () => {
  const h = fresh();
  const pr = h.prRegister('code', { spec: 'S1', branch: 'fix/s1', netLines: 12 });
  assert.match(pr.warning, /Adds lines/);
  assert.equal(h.status().prs[0].readyToMerge, false);
  h.verdictSubmit('control', { pr: pr.id, lines: [{ check: 'Chart sums to 100%', result: 'pass' }] });
  assert.equal(h.status().prs[0].readyToMerge, true);
  assert.throws(() => h.prRegister('code', { spec: 'S1', branch: 'x' }), /net line count/);
});

test('private notes are written, and no role can read them back', () => {
  const h = fresh();
  const n = h.privateNote('control', { name: 'set-1 detail', text: 'item 3: missed' });
  assert.ok(fs.existsSync(path.join(h.root, n.written)));
  assert.throws(() => h.privateNote('spec', { name: 'x', text: 'y' }), /Only the control session/);
});

function rpc(role, dir, messages) {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [path.join(__dirname, '..', 'src', 'main.js')], { env: { ...process.env, HOUSE_ROLE: role, HOUSE_DIR: dir } });
    let out = '';
    p.stdout.on('data', d => { out += d; if (out.trim().split('\n').length >= messages.length) p.kill(); });
    p.on('close', () => resolve(out.trim().split('\n').map(l => JSON.parse(l))));
    p.on('error', reject);
    p.stdin.write(messages.map(m => JSON.stringify(m)).join('\n') + '\n');
  });
}

test('over MCP, each role sees only its own tools', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'house-'));
  const list = { jsonrpc: '2.0', id: 2, method: 'tools/list' };
  const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } };
  const names = async role => (await rpc(role, dir, [init, list]))[1].result.tools.map(t => t.name);
  const code = await names('code'), control = await names('control'), spc = await names('spec');
  assert.ok(code.includes('pr_register') && !code.includes('truth_seal') && !code.includes('verdict_submit'));
  assert.ok(control.includes('truth_seal') && !control.includes('pr_register'));
  assert.ok(spc.includes('spec_publish') && !spc.includes('private_note'));
  for (const n of [code, control, spc]) assert.ok(!n.includes('approve'), 'no session can approve');
  const [, call] = await rpc('code', dir, [init, { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'truth_seal', arguments: {} } }]);
  assert.equal(call.result.isError, true);
});

test('init makes three ready folders, and each finds the shared board by itself', () => {
  const here = fs.mkdtempSync(path.join(os.tmpdir(), 'house-init-'));
  require('child_process').execFileSync(process.execPath, [path.join(__dirname, '..', 'src', 'main.js'), 'init'], { cwd: here });
  for (const role of ['spec', 'code', 'control']) {
    const cfg = JSON.parse(fs.readFileSync(path.join(here, role, '.mcp.json'), 'utf8')).mcpServers.house;
    assert.equal(cfg.env.HOUSE_ROLE, role);
    assert.ok(!JSON.stringify(cfg).includes(here), 'no absolute path to write');
    assert.ok(fs.existsSync(path.join(here, role, 'CLAUDE.md')));
    const deny = JSON.parse(fs.readFileSync(path.join(here, role, '.claude', 'settings.json'), 'utf8')).permissions.deny;
    assert.match(deny[0], /^Read\(\/\/[^:]*\/\.house\/\*\*\)$/, 'board closed to the Read tool, in the //path form Claude Code enforces');
    assert.ok(deny.includes('Bash(npx house-of-claude approve:*)'), 'approve is the human\'s hand');
  }
  const prev = process.cwd(); delete process.env.HOUSE_DIR;
  try { process.chdir(path.join(here, 'code')); assert.equal(fs.realpathSync(open().root), fs.realpathSync(path.join(here, '.house'))); } finally { process.chdir(prev); }
  assert.match(fs.readFileSync(path.join(here, '.gitignore'), 'utf8'), /\.house\/private\//);
});
