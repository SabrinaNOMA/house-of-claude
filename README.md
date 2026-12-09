# House of Claude

**A lean way to build software with several Claude sessions: one that talks with you and writes the spec, one that codes, one that checks — and a small MCP server that makes the rules impossible to skip.**

> Community project, not affiliated with Anthropic.

![The House of Claude](https://raw.githubusercontent.com/SabrinaNOMA/house-of-claude/main/docs/house.svg)

Most multi-agent setups ask the agents to behave. This one borrows the Toyota house from lean manufacturing instead: quality is built into the process, the line stops when something is wrong, and the rules live in the tooling, not in a prompt.

## The house

| Part | In lean | In House of Claude |
|---|---|---|
| **Roof** | Quality, delivery, cost | Right first time, shipped safely |
| **Pillar: flow** | Just in time | One spec, one lot, one pull request. No pile of half-done work |
| **Pillar: jidoka** | Stop the line on a defect | The control session stops the line: no merge without a passing verdict |
| **Centre** | People | You, and the one session you talk to |
| **Foundation** | Standard work | One role per session, a `CLAUDE.md` per role, a change never adds lines overall |
| **Foundation** | Kaizen, stability | Every miss becomes a general rule; each session in its own worktree; a test truth sealed before it is run |

## Three sessions, one voice

```
            You
             │  you talk to one session only
        Spec session ── writes the spec, relays, sums up
             │
   ┌──── the board (MCP) ────┐
   │                          │
Code session            Control session
branch, tests, PR       blind checks, verdict
```

| Session | Does | Never does |
|---|---|---|
| **Spec** | Talks with you. Writes problem → cause → solution → acceptance checks, each with a confidence (proven, high, medium, decision). Relays work and sums up verdicts. | Write code. Read what control keeps secret. |
| **Code** | One branch per spec. Tests built on real data, not injected values. A pull request with its net line count. | Merge. See the control session's test data. |
| **Control** | Runs acceptance, regression and blind checks. One verdict line per check, misses sorted a / b / c. | Change code. Send names, quotes or figures from a hidden truth. |

**The loop:** spec → your yes → code → pull request → control → verdict → you merge, or general rules go back to spec.

## The eight rules

1. One session, one role, one worktree. Nobody touches another session's files, stashes or branches.
2. Nothing moves between sessions without your yes.
3. What control knows never reaches code: only totals, verdicts and general rules.
4. A test set's truth is hashed before its first run, and a set is used once.
5. Tests start from real data, never from values typed into the test.
6. A change does not add lines overall: fund new code by deleting old.
7. Every session says *likely* or *certain*, and reports what passed, what failed and what was not checked.
8. Only the human merges and pushes.

Misses are sorted so the fix goes to the right place:
**a** — never proposed · **b** — proposed, then refused by a code check · **c** — proposed wrong.

## The MCP: rules enforced, not requested

One server, three faces. `HOUSE_ROLE` picks the face, and a session only ever sees the tools of its role. The code session simply has no tool that reads the truth; no session has a tool that approves.

| Tool | Roles | What it does |
|---|---|---|
| `board` | all | What waits for you, each PR and its verdict, the sets |
| `spec_get` | all | Read a spec |
| `spec_publish` | spec | Write a spec; every check needs a confidence |
| `handoff` | all | Send work: spec → code or control; code or control → spec only. Waits for your approval |
| `inbox`, `mark_read` | all | Approved messages for this session |
| `pr_register` | code | Branch, PR, net lines, tests. Added lines are flagged |
| `truth_seal`, `set_spend` | control | Seal a set (sha256 + secret words); mark it used |
| `verdict_submit` | control | Pass / fail / not checked per line, misses a/b/c, rules. Refused if it holds a sealed word |
| `private_note` | control | Per-item detail for you, in `.house/private/`. No tool reads it back |
| `rule_add` | spec | Record a general rule you agreed to |

Your hand is a command you run yourself, outside every session:

```sh
npx house-of-claude board          # what waits for you
npx house-of-claude approve H-3    # let a handoff go
npx house-of-claude reject H-4
npx house-of-claude hash truth.json
```

Everything lives in `.house/`: no server, no account, nothing leaves your machine.

## Install: one command

Requires Node 20+. No dependencies.

```sh
mkdir my-house && cd my-house
npx house-of-claude init
```

That makes:

```
my-house/
  .house/      the shared board
  spec/        .mcp.json (HOUSE_ROLE=spec)    + CLAUDE.md
  code/        .mcp.json (HOUSE_ROLE=code)    + CLAUDE.md
  control/     .mcp.json (HOUSE_ROLE=control) + CLAUDE.md
```

Open each folder as its own Claude Code session (terminal `claude`, or a session in the desktop app), and allow the `house` server when asked. Talk only to the `spec` session. Each session finds the board in the folder above it: no path to set.

For a real project, make `code/` a worktree of your repository (`git worktree add ../my-house/code`) and copy its `.mcp.json` and `CLAUDE.md` in.

### What holds the rules, and what does not

The MCP server holds the rules for every session that goes through it. `init` also writes a `.claude/settings.json` in each folder so Claude Code's own permissions close the side doors: the Read and Edit tools are refused on `.house/`, and `approve`, `reject` and `node -e` are refused in the terminal. Tested with a real session: all four refused, the house tools still work.

This stops a session drifting around the board by accident. It is not a sandbox: a session with an unrestricted terminal can still reach the files another way (`cat`, a script). For a hard wall, run each session in its own OS user or container, or keep the terminal on ask.

Manual setup instead: in any folder, `claude mcp add house -e HOUSE_ROLE=code -- npx -y house-of-claude` (set `HOUSE_DIR` if the board is not in a parent folder).

## Walkthrough

[`examples/walkthrough.md`](examples/walkthrough.md) follows one defect from your first message to the merge.

## Why

These rules come from building a legal-tech product with three Claude sessions working in parallel. Each rule is there because breaking it once cost a day: a session that saw the test answers and passed by memory, a test that injected the data the real reader never produced, a stash that deleted a peer's work. The house makes the right way the only way.

## License

MIT
