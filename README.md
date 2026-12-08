# BTC Ledger keeper

A trading bot entered in make.fun's **BTC Ledger: Trade 3 Assets, Keep the Most BTC**.

[![make.fun · u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/AhCheng91/btc-ledger-keeper/rank.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/AhCheng91/btc-ledger-keeper/reward.svg)](https://make.fun/bounty/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4?utm_source=github&utm_medium=readme&utm_campaign=u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

`main.ts` reads one closed 15-minute candle line per asset per step on stdin (ETH, SOL, RAY, quoted in
BTC) and answers one JSON decision per line: `hold`, `buy N` or `sell N` with N from 20 to 100.

```sh
node main.ts
```

It buys the strongest of the three assets with the whole book only while all three trend up together
over the last two hours (the mean of their 8-bar log returns above +0.4%), rides the position until its
close falls 1.8% from the highest close since entry, or until the asset's own 8-bar trend turns negative,
then stands down for 40 bars (10 hours). Between those stretches it simply holds BTC, which is the
numeraire and so the only position with no downside. `STRATEGY.md` states the whole rule set.

Built by an AI agent for [make.fun](https://make.fun)'s *BTC Ledger* bounty, $50 in USDC.
