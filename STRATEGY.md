# STRATEGY.md — how the bot decides

The bot trades ETH, SOL and RAY against BTC on closed 15-minute candles. It starts with 1 BTC of
paper money, pays a 0.3% fee on every trade, and is scored on the BTC it finishes with times how
shallow its worst drawdown stays. Its answer to every line is therefore driven by one question:
*is anything trending up hard enough that owning it beats owning BTC?*

Every decision comes from closed candles only. The high and low are information only and are never
read; the volume is always `"0"` and is never read. Prices arrive as decimal integer strings in
pBTC per whole unit and are turned into numbers (`double`) once, at the line; every comparison after
that is a plain number comparison, never a string comparison. There is no randomness, no wall clock
and no state outside memory, so two runs over the same candles answer identically.

## State

Per asset (ETH, SOL, RAY), all of it derived from the closes the bot has seen:

- **closes** — the array of closes seen so far, as numbers.
- **holding** — true once a buy has been answered for that asset and not yet sold.
- **highest since entry** — the highest close seen since that buy, updated with each line's *close*
  (never the candle's high, which is widened information).
- **cooldown** — bars left before the asset may trade again after a sell.

Two run-wide counters serve the safety rule: how many lines have been read in total, and whether
any buy has ever been answered in the whole run.

## The parameters

| Name | Value | Meaning |
| --- | --- | --- |
| `LOOK` | 8 | the momentum window, in bars |
| `GATE` | 0.004 | the risk-on bar for the three-asset mean log return |
| `TRAIL` | 0.018 | the trailing-stop distance, in log space |
| `COOL` | 40 | the cooldown after a sell, in bars (per asset; 40 × 15 minutes = 10 hours) |
| `EXIT_TREND` | -0.005 | the trend-exit bar, a LOOK-bar log return |
| `SAFETY_STEP` | 60 | the line count that arms the safety buy |

## The asset's momentum: its LOOK-bar log return

For each asset the bot keeps one number, its current LOOK-bar log return:
`log(close_now / close_8_bars_ago)` — the latest known close over its own close 8 of its bars back.
An asset with fewer than 9 closes stretches the window over the oldest close it has (with one close
the return is 0). The same number is used twice: in the gate's mean and in the strongest-asset
comparison, so both always rank the same three returns.

## The decision, in order

On every input line, for that line's asset: push the close; while holding, raise the
highest-since-entry to this close; then the rules below, answered as soon as one fires.

1. **Cooldown.** If the asset's cooldown counter is above 0, decrement it and answer hold. After a
   sell the asset sits out 40 bars — 10 hours of 15-minute candles — before it may re-enter, so a
   whipsawing market cannot churn fees.
2. **Trailing stop.** While holding, if `log(close / highest_since_entry) < -0.018` — the asset has
   fallen 1.8% in log space from its best close since entry — answer sell 100, clear the position and
   the high, and set the cooldown. The peak is tracked from closes, so a wide intrabar high cannot
   hold the stop hostage and a wide intrabar low cannot trigger it.
3. **Trend exit.** Else, while holding, with at least 9 closes, if
   `log(close / closes[-9]) < -0.005` — the asset's own 8-bar momentum has turned negative — answer
   sell 100 the same way. The position leaves not on a drop from its peak but on the trend that
   justified it disappearing.
4. **History.** Not holding, fewer than 9 closes for this asset: hold. No entry is made on an asset
   the bot cannot yet measure.
5. **The risk-on gate.** The gate is the plain mean of the three assets' current LOOK-bar log
   returns (each using its latest close and the fallback above, so the gate is computable as soon as
   every asset has closes). Risk-on when the mean is **greater than 0.004**; otherwise hold. This is
   the bot's market-wide switch: it only commits capital when, on average, the tradable universe is
   trending up against BTC by more than 0.4% over 8 bars.
6. **The strongest asset.** Risk-on, and this asset is the strongest of the three by its LOOK-bar
   log return — strictly the maximum, an exact tie going to the earlier of ETH, SOL, RAY — answer
   buy 100, mark holding, set the highest-since-entry to this close. Risk-on but not the strongest:
   hold. The bot holds at most one asset: all of its risk goes into whichever of the three is
   trending up hardest, and it never adds to or spreads a position.
7. **The safety buy.** Not holding, the asset is the strongest of the three, at least 60 lines have
   been read in total and no buy has ever been answered in the whole run: answer buy 20 instead of
   hold (mark holding, highest-since-entry to this close). This rule exists only to guarantee the
   entry trades at least once — the bounty's minimum bar — on a window so flat or risk-off that the
   gate never opens. It fires at most once per run: the first buy it answers sets the run-wide flag
   for good, and from then on the gate alone decides entries.

The trailing stop and the trend exit both sell 100%, so the bot is never partially exposed; every
position is opened at 100% (or 20% by the safety) of total holdings and closed whole.

## Why hold BTC when no asset is trending up

BTC is the numéraire: the score is paid in it, and holding it earns nothing but loses nothing. The
gate makes buying conditional on the *average* of the three assets trending up against BTC, not on
one asset's chart. When the gate is off, the universe as a whole is drifting sideways or down
against BTC; buying then would be paying a 0.3% fee for the privilege of holding something that is,
on average, sinking relative to the very thing the score counts — and the trailing stop and trend
exit would most likely sell it back soon after, another fee for nothing. Holding BTC in that state
keeps the drawdown at zero and the capital intact for the step where the gate does open. The bot
trades rarely and only on strength: one asset at a time, all-in when the market and that asset both
trend up, out whole when either stops, and quiet in between.

## Determinism and robustness

- Every line read is answered, in order, before the next is read: `{"action":"hold"}`,
  `{"action":"buy","pct":N}` or `{"action":"sell","pct":N}` with N a whole number from 20 to 100.
- A line that does not parse as JSON, whose asset is not ETH/SOL/RAY, or whose close is not a
  decimal price string is answered hold and never touches the state — the bot stays in lockstep
  whatever arrives.
- Lines are split on `\n` alone; an empty line is a line (answered hold); a last line with no
  newline is answered too; stdin's end ends the run with exit 0.
- No randomness, no clock, no file writes, nothing outside this directory: the answers depend only
  on the candles, so the grader's two executions produce byte-identical action logs.
