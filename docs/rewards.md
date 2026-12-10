# Native reward views

`/rewards` reads programs, immutable unit components, source event versions, balance
observations, terms and redemption valuations through the dedicated Soma reader.
The application never invents account identities, reward units, earning history,
expiry dates or cash value from a balance.

## One chart, many lenses

The page is one chart per selected unit (program component) with the dashboard
controls: unit, measure (Balances or Activity), lens (Native units or Dollars),
bucket, date preset and range, and a series filter. All controls persist on the
device; the URL stays clean.

- **Balances** plot each observation at its source date, or at its capture day when
  the source gives no date. A bucket shows its closing observation; empty buckets stay
  empty. Bases whose selection is in conflict, broken or incomplete are not plotted.
- **Activity** plots posted event heads by event date, signed like the source:
  earnings above the axis, redemptions and expiry below.
- **Statement earnings** (cards only) plots each statement's printed earned-this-period
  total at its closing date, stacked as printed: base, bonus, or unsplit.
- **Earning rate** (cards only) plots, per bucket, the printed earnings of statements
  that have a rate over their net posted purchases: a percent for cash rewards or the
  dollar lens, native units per dollar otherwise. Never an average of rates.
- **Dollars** apply only to cash rewards (exact) or to a unit whose program has an
  owner-entered value, labelled as an estimate. Qualifying counters never have one.

## Figures beside the chart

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
`MARKERS_DB` (`reward_values`, `migrations/0002_reward_values.sql`), edited on
`/rewards` and served by `/api/reward-values` (Access, same-origin JSON writes,
revision compare-and-set). It never enters Soma or git, and it only labels
estimates; frozen redemption valuations stay as published.

Unknown stays an explicit diagnostic everywhere. Evidence locators and credentials
remain server-side. Amount concealment masks every amount and chart scale.

The main dashboard's **Statement reward return** disclosure reuses the posted
statement-period rates for selected card accounts. It counts only whole USD
purchase windows inside the selected dates, excludes overlapping or unusable
windows, and divides their combined earnings by their combined net purchases.
Native units use the existing owner-entered dollar value and are labeled
estimated. The display identifies the number of matched statements and cards.
Ongoing purchase return is the default. It uses issuer line items that
reconcile to the printed total and excludes explicitly labeled new-account
awards. Known category, relationship and purchase promotions count. A
nonzero ambiguous bonus line or incomplete itemization removes that
statement's earnings and purchases from ongoing return. The printed-total
option restores all matched statements and can include welcome awards.
Both views use full card charges, including rent and fronted amounts.
Category, trip and transaction filters apply to the chart.
