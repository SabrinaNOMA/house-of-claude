# Walkthrough: one defect, from your message to the merge

A fictional app shows who owns a company after a funding round, as a donut chart. You notice the chart stops at 81%.

## 1. You talk to the spec session

> The ownership chart doesn't add up to 100%.

The spec session reproduces it, finds the cause in the code, and publishes:

```json
{ "id": "S1", "title": "The ownership chart adds up to 100%",
  "problem": "The chart stops at 81.3% when new investors join",
  "cause": "The chart draws only holders who already own shares; new investors have none yet",
  "solution": "Draw every holder after the round, new investors included",
  "checks": [
    { "check": "The chart sums to 100% on the reference deal", "confidence": "proven" },
    { "check": "No change to deals without new investors", "confidence": "high" } ] }
```

It sends the work and tells you:

> Handoff **H-1** to code is waiting for you.

## 2. You approve, outside every session

```sh
house approve H-1
```

## 3. The code session builds

It reads `inbox`, builds on its own branch, tests on a fixture taken from the real reader, deletes the old chart filter it replaces, and registers:

```json
{ "id": "PR-2", "spec": "S1", "branch": "fix/s1-chart", "netLines": -4, "tests": "212/212" }
```

Then `handoff` to spec: *"S1 in PR-2, net −4, not checked in a browser."* You approve it (`house approve H-3`).

## 4. The spec session asks for a check

`handoff` to control: *"Check PR-2 against S1."* You approve it.

## 5. The control session stops or passes the line

It runs the acceptance checks, the regression suite and a blind set sealed last week, then:

```json
{ "pr": "PR-2", "spec": "S1",
  "lines": [
    { "check": "The chart sums to 100% on the reference deal", "result": "pass" },
    { "check": "No change to deals without new investors", "result": "pass", "note": "40/40" },
    { "check": "Blind set 3", "result": "fail", "note": "holders 14/15" } ],
  "misses": { "a": 1, "b": 0, "c": 0 },
  "rules": ["A holder named only in a table footer still counts as a holder"] }
```

Had it written the missed holder's name, `verdict_submit` would have refused it: that name was sealed with the set.

## 6. The spec session sums up

> PR-2 passes the two checks of S1 but fails blind set 3: one holder missed (kind a, never proposed). Proposed rule: *a holder named only in a table footer still counts.* Should I record it and send it to code?

You say yes. The rule goes in with `rule_add`, a new handoff goes to code, and the loop turns again until `house board` shows:

```json
{ "id": "PR-2", "verdict": "pass", "readyToMerge": true }
```

## 7. You merge

Only you. The board said ready; the decision stays yours.
