#!/bin/sh
# Local check for the entry: pipe six synthetic candle lines through node main.ts, print the answers, and
# confirm they come back one per line, each a well-formed decision ({"action":"hold"} | buy/sell with a whole
# pct 20..100). Exits 0 on pass, 1 on failure. No dependencies beyond node itself.
set -u
cd "$(dirname "$0")" || exit 1

OUT=$(printf '%s\n' \
  '{"asset":"ETH","t":1796084100000,"open":"1667100457000000","high":"1667164643000000","low":"1660821142000000","close":"1663209012000000","volume":"0"}' \
  '{"asset":"SOL","t":1796084100000,"open":"91234000000000","high":"91501000000000","low":"90882000000000","close":"91397000000000","volume":"0"}' \
  '{"asset":"RAY","t":1796084100000,"open":"1845000000000","high":"1851200000000","low":"1838700000000","close":"1846900000000","volume":"0"}' \
  '{"asset":"ETH","t":1796085000000,"open":"1663197741000000","high":"1666310100000000","low":"1657620348000000","close":"1658085475000000","volume":"0"}' \
  '{"asset":"SOL","t":1796085000000,"open":"91397000000000","high":"92145000000000","low":"91011000000000","close":"91873000000000","volume":"0"}' \
  '{"asset":"RAY","t":1796085000000,"open":"1846900000000","high":"1859000000000","low":"1841100000000","close":"1854400000000","volume":"0"}' \
  | node main.ts)
STATUS=$?

printf '%s\n' "$OUT"

if [ "$STATUS" -ne 0 ]; then
  echo "FAIL: node main.ts exited $STATUS (wanted 0)" >&2
  exit 1
fi

# One answer per line, each valid JSON and a well-formed decision.
printf '%s\n' "$OUT" | node -e '
let n = 0;
require("readline").createInterface({ input: process.stdin }).on("line", (l) => {
  n += 1;
  let d;
  try { d = JSON.parse(l); } catch { console.error(`FAIL: line ${n} is not JSON: ${l}`); process.exit(1); }
  const ok =
    (d !== null && typeof d === "object" && d.action === "hold") ||
    (typeof d === "object" && d !== null && (d.action === "buy" || d.action === "sell") &&
      Number.isInteger(d.pct) && d.pct >= 20 && d.pct <= 100);
  if (!ok) { console.error(`FAIL: line ${n} is not a well-formed decision: ${l}`); process.exit(1); }
}).on("close", () => {
  if (n !== 6) { console.error(`FAIL: ${n} answers for 6 lines`); process.exit(1); }
  console.log(`OK: 6 lines in, ${n} answers out, one per line, all well-formed decisions`);
});
' || exit 1
