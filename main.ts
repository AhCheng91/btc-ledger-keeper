// Entry for make.fun's "BTC Ledger: Trade 3 Assets, Keep the Most BTC": a momentum bot that buys the
// strongest of ETH, SOL and RAY only while the three of them trend up together, and holds BTC (cash)
// otherwise. One file, no import, erasable TypeScript (node 22 runs it as it is), no randomness, no
// state outside memory: two runs on the same candles answer identically.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way, nothing else on either stream:
//   - In: one closed 15-minute candle per line, quoted in BTC, keys in this order and no spaces:
//       {"asset":"ETH","t":<close, ms since the epoch>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//     Prices are decimal integer strings in pBTC (10^-12 BTC) per whole unit; volume is always "0". Each 15-minute
//     step sends one line per asset in the order ETH, SOL, RAY (an asset with no recorded candle gets no line, and at
//     a step where BTC has no candle no asset gets one).
//   - Out: exactly one decision per input line, for that line's asset, written before the next line is sent:
//       {"action":"hold"}  |  {"action":"buy","pct":N}  |  {"action":"sell","pct":N}   (N a whole number 20 to 100)
//     Any other answer counts as a hold. No hello comes first and nothing comes after the last line: stdin ends.
//   - Read lines until end of input, then exit. A second line for one candle, a line over 64 KiB, writing after the
//     last line, exiting before the last line is answered or over 1 MiB of stderr fails the run.
//
// The strategy, exactly as specified (every number a double, prices compared as numbers, never as strings):
//   - State per asset: the closes seen so far, a holding flag (true once a buy has been answered for it and not yet
//     sold) and the highest close seen since that buy. Plus a per-asset cooldown counter and, for the safety rule,
//     how many lines the run has read in total and whether any buy was ever answered.
//   - On every line: push the close; while holding, raise the highest-since-entry to this close (the close, not the
//     high); then decide, in this order, answering as soon as a rule fires:
//       a. cooldown above 0: decrement it, hold.
//       b. holding: log(close/highest) < -TRAIL -> sell 100; else >= LOOK+1 closes and
//          log(close/closes[-1-LOOK]) < EXIT_TREND -> sell 100; either way clear holding and the high and set
//          cooldown = COOL; else hold.
//       c. not holding, fewer than LOOK+1 closes: hold.
//       d. not holding, risk-on gate fails: hold. The gate is the plain mean of the three assets' current LOOK-bar
//          log returns, each its latest close over the close LOOK bars before it (fewer than LOOK+1 closes: over the
//          oldest close it has), risk-on when the mean is > GATE.
//       e. not holding, risk-on, and this asset is the strongest of the three by that same LOOK-bar log return
//          (strictly the maximum; an exact tie goes to the earlier of ETH, SOL, RAY): buy 100, mark holding, set the
//          highest-since-entry to this close; else hold.
//       f. safety: not holding, strongest, at least SAFETY_STEP lines read in total and no buy ever answered in the
//          whole run: buy 20 instead of hold (it only guarantees the entry trades at least once), mark holding, set
//          the highest-since-entry to this close.
//   - A line that does not parse, or whose asset is not ETH/SOL/RAY, still gets a hold answer (and never touches
//     the state).

const LOOK = 8;
const GATE = 0.004;
const TRAIL = 0.018;
const COOL = 40;
const EXIT_TREND = -0.005;
const SAFETY_STEP = 60;

const ASSETS = ['ETH', 'SOL', 'RAY'] as const;

/** One asset's state: the closes seen so far, the position flag, the highest close since entry, the cooldown left. */
interface AssetState {
  closes: number[];
  holding: boolean;
  highest: number;
  cooldown: number;
}

const states = new Map<string, AssetState>();
for (const a of ASSETS) states.set(a, { closes: [], holding: false, highest: 0, cooldown: 0 });

/** Lines read in total (every line that arrived, whatever it held) and whether any buy was ever answered. */
let totalLines = 0;
let anyBuyEver = false;

const HOLD = { action: 'hold' } as const;

/**
 * The asset's current LOOK-bar log return: its latest close over the close LOOK bars before it, or, with fewer than
 * LOOK+1 closes, over the oldest close it has (one close: over itself, so 0). null only with no close at all.
 */
function lookReturn(s: AssetState): number | null {
  const n = s.closes.length;
  if (n === 0) return null;
  const base = n - 1 - LOOK >= 0 ? s.closes[n - 1 - LOOK]! : s.closes[0]!;
  return Math.log(s.closes[n - 1]! / base);
}

/**
 * The decision for one candle line, as the rules above spell out: push the close, raise the highest while holding,
 * then a cooldown hold, the two exits, the history hold, the gate, the strongest-asset buy and the safety buy.
 */
function decide(asset: string, close: number): object {
  const s = states.get(asset)!;
  s.closes.push(close);
  if (s.holding && close > s.highest) s.highest = close;

  // a. Still cooling down from a sell: hold, one bar closer to trading again.
  if (s.cooldown > 0) {
    s.cooldown -= 1;
    return HOLD;
  }

  // b. Holding: the trailing stop first, then the trend exit; either sells the whole position and cools off.
  if (s.holding) {
    if (Math.log(close / s.highest) < -TRAIL) {
      s.holding = false;
      s.highest = 0;
      s.cooldown = COOL;
      return { action: 'sell', pct: 100 };
    }
    if (s.closes.length >= LOOK + 1 && Math.log(close / s.closes[s.closes.length - 1 - LOOK]!) < EXIT_TREND) {
      s.holding = false;
      s.highest = 0;
      s.cooldown = COOL;
      return { action: 'sell', pct: 100 };
    }
    return HOLD;
  }

  // c. Not holding and this asset has too little history to trade on: hold.
  if (s.closes.length < LOOK + 1) return HOLD;

  // The three assets' current LOOK-bar log returns, the gate's mean and the strongest asset.
  const r0 = lookReturn(states.get('ETH')!);
  const r1 = lookReturn(states.get('SOL')!);
  const r2 = lookReturn(states.get('RAY')!);
  if (r0 === null || r1 === null || r2 === null) return HOLD;
  const returns = [r0, r1, r2];
  let best = 0;
  for (let i = 1; i < 3; i++) if (returns[i]! > returns[best]!) best = i;
  const strongest = ASSETS[best];
  const gateMean = (r0 + r1 + r2) / 3;

  // d. The risk-on gate fails: hold.
  if (gateMean <= GATE) {
    // f. Safety: the gate keeps the entry out of a risk-off run, so once enough lines have gone by with no buy
    //    ever answered, the strongest asset still buys a small position, guaranteeing the entry trades at least once.
    if (strongest === asset && totalLines >= SAFETY_STEP && !anyBuyEver) {
      s.holding = true;
      s.highest = close;
      anyBuyEver = true;
      return { action: 'buy', pct: 20 };
    }
    return HOLD;
  }

  // e. Risk-on: buy the whole position only with the strongest asset, ties to the earlier of ETH, SOL, RAY.
  if (strongest === asset) {
    s.holding = true;
    s.highest = close;
    anyBuyEver = true;
    return { action: 'buy', pct: 100 };
  }
  return HOLD;
}

/**
 * The decision for one raw line: a line that does not parse, whose asset is not ETH/SOL/RAY or whose close is not a
 * decimal price string is answered hold and never touches the state; every line that arrived still counts as read.
 */
function decideLine(line: string): object {
  totalLines += 1;
  let c: { asset?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD;
  }
  if (c === null || typeof c !== 'object') return HOLD;
  const { asset, close } = c;
  if (typeof asset !== 'string' || !states.has(asset)) return HOLD;
  if (typeof close !== 'string' || !/^[0-9]{1,20}$/.test(close)) return HOLD;
  return decide(asset, Number(close));
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays inside its line (the replay never
 * sends one), an empty line is a line, and a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per line in, in lockstep.
  if (!process.stdout.write(`${JSON.stringify(decideLine(line))}\n`)) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
