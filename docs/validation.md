# Validation

PowerMatch does not forecast a price and does not classify events, so there is no RMSE and no false-positive rate. The checks below are recomputed from the pinned files by `npm test`.

## Published series

- 720 retained hours per price zone, from 721 timestamps in each Energy-Charts response. The extra timestamp is `2024-12-01T00:00:00Z` and is excluded. Step is 3600 seconds. Null count is 0. Gap count is 0.
- Representation error is 0 EUR/MWh. Source quotes have at most two decimal places; the stored integer is `EUR/MWh × 1000`.
- DE-LU has 11 negative hours. France has 0.
- Germany's renewable share of load is above 100% in 12 hours. The DE-LU price is negative in 2 of those 12 hours.
- The unique DE-LU maximum is 820.11 EUR/MWh at `2024-11-06T16:00:00Z`, when the German renewable share is 12.72%.
- The unique DE-LU minimum is -1.86 EUR/MWh at `2024-11-25T02:00:00Z`, when that share is 92.19%.
- The unique dearest 4-hour block starts `2024-11-06T15:00:00Z` and sums to 2599.44 EUR for a constant 1 MW draw. The unique cheapest starts `2024-11-25T00:00:00Z` and sums to -6.29 EUR. Ties would keep the earlier block; these two sums occur once.
- A matcher run on that dearest block at 1,000,000 W returns a cost of `2599440 × 1,000,000` nano-EUR, which formats to 2,599.44 EUR with no remainder.
- Replacing every German renewable-share value with its negation leaves the selected window and the nano-EUR cost unchanged. The retrospective mean changes sign. The share is not an input.

The DE-LU price and the German renewable-share series share a UTC hour and are not the same geography.

The cost identity is `nano-EUR = sum(milli-EUR/MWh × watts)` over the half-open hours, and `EUR = nano-EUR / 1e9`. The displayed EUR string keeps the full nano-EUR remainder and does not round.

## Ledger

- Request keys are idempotent. A second call with the same key and the same details returns the stored decision. Different details are rejected. Ledger time cannot move backward.
- On the arithmetic fixture in `tests/scenario.ts` (not a published series), one 9,000 W draw under a 12,000 W ceiling leaves 3,000 W, and a second overlapping draw is refused. After the hold expires, a later draw is accepted. `checkLedger` reports zero overallocations on that case.
- Four SQLite connections racing the same overlapping fixture draw produce exactly one hold and four request rows.
- The outbox calls a failing handler three times and then marks the row dead. A fourth drain delivers nothing. Pending decisions are capped at 100.
- An audit exported as version 2 replays against `web/data/prices.json`. Changing a stored cost makes the replay throw. A hand-built pair of overlapping holds above the ceiling is reported and not repaired.

## What this does not show

The energy cost is the published day-ahead price times the declared watts times the hours. It omits demand charges, taxes, losses, imbalance, and any retail tariff. It is not evidence that a site could have drawn that power, nor that the price was achievable as a bid. No facility capacity is in the dataset.
