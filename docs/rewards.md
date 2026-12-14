# Native reward views

The dashboard’s Rewards mode reads programs, immutable unit components, source event versions, balance
observations, terms and redemption valuations through the dedicated Soma reader.
The application never invents account identities, reward units, earning history,
expiry dates or cash value from a balance.

## One chart, many lenses

Rewards shares the date range, bucket, and amount visibility with Money.
Available balances compares recorded redeemable balances on a single USD scale.
USD cash stays at face value, and points use the dashboard estimate in cents per
point. It plots the latest valid observation in each bucket, preferring a source
date over a capture date within that bucket. Empty buckets remain gaps. The
tooltip identifies the observation date and native point count. Account logos
appear where the account registry provides them. Qualifying counters,
certificates, and foreign currencies stay off this scale.
The Cash rewards measure combines selected cash-value card accounts.
Activity, Statement earnings and Earning rate each show one program component.

- **Cash rewards** separates regular cashback on purchase dates from explicitly
  itemized bonuses on their award dates. Buckets without linked purchases or
  dated bonuses stay empty. Statement totals and balance observations cannot
  supply either series. USD cash rewards enter at face value. BofA Travel
  Rewards enters at one cent per point toward qualifying travel or dining
  statement credits, following the [issuer's Travel Rewards terms](https://www.bankofamerica.com/credit-cards/products/travel-rewards-credit-card/).
  Other native points stay outside the cash total.
- **Activity** plots posted event heads by event date, signed like the source:
  earnings above the axis, redemptions and expiry below.
- **Statement earnings** (cards only) plots each statement's printed earned-this-period
  total at its closing date, stacked as printed: base, bonus, or unsplit.
- **Earning rate** (cards only) plots, per bucket, the printed earnings of statements
  that have a rate over their net posted purchases: a percent for cash rewards or the
  dollar lens, native units per dollar otherwise. Never an average of rates.
- **Dollars** apply only to cash rewards (exact) or to a unit whose program has an
  owner-entered value, labelled as an estimate. Qualifying counters never have one.

## Reward data

- **Available / pending**: a source-dated selection first; otherwise the latest
  capture, shown as "Captured <date>, no source date". A capture never outranks a
  dated fact, and a same-time capture with a different amount is a conflict.
- **Known earned / redeemed / expired**: exact sums of known event heads only.
  Missing amounts, invalid chains or incomplete pulls withhold totals.
- **Earning rate** for a card with statement-period events = printed period earnings
  over net posted purchases on that card in the same window, over the statements
  closing in the twelve months up to the latest one ("as of" that closing date).
  Purchases are posted card rows by posting date, refunds netted; payments (internal),
  reward credits (Cashback/Transfer), fees and interest (bank label or issuer fee
  wording) and cash advances (Cash & ATM, ATM/Cash Withdrawals, or a statement row whose
  bank label is its `Bank Cash Advances` section, whatever its category) never count. A window
  with no net purchases has no rate and is left out of the trailing rate, never zero.
  Purchases outside every recorded statement are listed as diagnostics. Category
  rates need an earning term naming the category; none exist, so cards show the
  blended rate. Otherwise the rate = posted earned units / the card spend proved for
  those exact events (provenance `txn -> reward_events` edges, `evidence_of`). An
  event with any unresolved ledger citation is left out. No linked spend means
  "Unavailable" with the reason, never zero.
- **Earned, last 12 months** sums the same statements' printed earnings.
- **Cap headroom** = stated cap limit minus provider-observed usage, for the current
  period (explicit bounds, or calendar quarter/year). A public cap rule alone has no
  usage, so headroom stays unavailable.
- **Next expiry** uses in-effect expiry terms of the most specific applicability
  (owner confirmed > account observed > public). A stated deadline gives a date; an
  inactivity rule needs a stated last qualifying activity and verified applicability;
  per-lot expiry needs lot dates. Public no-expiry policy shows as unverified.
  Conflicting outcomes show "Unknown". Capture time is never qualifying activity.
- **Redemptions** list posted redeem heads with the valuation bound to that exact head
  (`selectRedemptionValuationHeads`); a corrected event drops a stale valuation.

## Owner values

The per-program dollars-per-unit value is dashboard state in Networth's own
`MARKERS_DB` (`reward_values`, `migrations/0002_reward_values.sql`) and is managed
through `/api/reward-values` (Access, same-origin JSON writes,
revision compare-and-set). It never enters Soma or git, and it only labels
estimates; frozen redemption valuations stay as published.

Unknown stays an explicit diagnostic everywhere. Evidence locators and credentials
remain server-side. Amount concealment masks every amount and chart scale.
