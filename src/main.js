#!/usr/bin/env node
'use strict';
// One command for everything:
//   npx house-of-claude init       make spec/, code/ and control/ here, each ready to open as a session
//   npx house-of-claude board      what waits for you, each PR and its verdict
//   npx house-of-claude approve H-3 / reject H-4
//   npx house-of-claude hash truth.json
//   npx house-of-claude            (no command) the MCP server, started by Claude with HOUSE_ROLE set
const fs = require('fs');
const path = require('path');
const { open, ROLES, HouseError, sha256 } = require('./board');

const [cmd, arg] = process.argv.slice(2);
const show = x => console.log(JSON.stringify(x, null, 2));

function init(here = process.cwd()) {
  fs.mkdirSync(path.join(here, '.house', 'private'), { recursive: true });
  // npx is a .cmd file on Windows: Claude starts it through cmd /c there.
  const run = process.platform === 'win32' ? { command: 'cmd', args: ['/c', 'npx', '-y', 'house-of-claude'] } : { command: 'npx', args: ['-y', 'house-of-claude'] };
  for (const role of ROLES) {
    const dir = path.join(here, role);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, '.mcp.json'), JSON.stringify({ mcpServers: { house: { ...run, env: { HOUSE_ROLE: role } } } }, null, 2) + '\n');
    // Claude Code's own permissions close the side doors: a session reaches the board through its MCP tools only,
    // never by reading .house, loading the package's code, or running the human's approve command.
    // An absolute rule is enforced only as //<path>, a Windows drive as //c/... (lower case, no colon).
    const abs = '/' + path.join(here, '.house').replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => '/' + d.toLowerCase()), cmds = ['npx house-of-claude', 'npx -y house-of-claude', 'house-of-claude'];
    fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({
      enabledMcpjsonServers: ['house'],
      permissions: {
        allow: ['mcp__house'],
        deny: [`Read(${abs}/**)`, `Edit(${abs}/**)`,
          ...cmds.flatMap(c => [`Bash(${c} approve:*)`, `Bash(${c} reject:*)`]), 'Bash(node -e:*)', 'Bash(node --eval:*)', 'Bash(node -p:*)'],
      },
    }, null, 2) + '\n');
    const claude = path.join(dir, 'CLAUDE.md');
    if (!fs.existsSync(claude)) fs.copyFileSync(path.join(__dirname, '..', 'roles', role + '.CLAUDE.md'), claude);
  }
  const ignore = path.join(here, '.gitignore'), line = '.house/private/';
  const had = fs.existsSync(ignore) ? fs.readFileSync(ignore, 'utf8') : '';
  if (!had.split(/\r?\n/).includes(line)) fs.appendFileSync(ignore, (had && !had.endsWith('\n') ? '\n' : '') + line + '\n');
  console.log(`House ready in ${here}
  spec/     open it as a session: the only one you talk to
  code/     open it as a session (or make it a worktree of your repo)
  control/  open it as a session
Approve handoffs from here with: npx house-of-claude approve <id>`);
}

if (!cmd) return require('./server')();
try {
  if (cmd === 'init') init();
  else if (cmd === 'board') show(open().status());
  else if (cmd === 'approve' && arg) show(open().approve(arg, true));
  else if (cmd === 'reject' && arg) show(open().approve(arg, false));
  else if (cmd === 'hash' && arg) console.log(sha256(fs.readFileSync(arg)));
  else { console.error('Usage: house-of-claude init | board | approve <id> | reject <id> | hash <file>'); process.exit(1); }
} catch (e) {
  if (e instanceof HouseError) { console.error(e.message); process.exit(1); }
  throw e;
}
