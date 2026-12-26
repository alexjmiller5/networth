# AGENTS.md

Networth runs on Cloudflare Workers with static assets: a Svelte 5 frontend
and a thin SvelteKit API compiled into the same Worker. Cloudflare Access
protects the site and every API route.

## Financial data contract

- `/api/finance`, `/api/trips`, `/api/benefits`, `/api/investments`, and `/api/rewards` are the financial data paths. `SOMA_HUB_URL` comes from this project's owning ENV item and is delivered as a
  plain deployment variable by `scripts/sync-secrets.sh --deploy`;
  `SOMA_HUB_TOKEN` is this server's own Soma credential, enrolled with a
  read-only profile (broad `tables:read`, since reward and asset reads take
  `provenance` slices no table-scoped grant can name); it is never minted by
  `scripts/provision.py`. Neither provider
  evidence nor credentials belong in browser output, fixtures, or git.
  The hub is another Worker, so `global_fetch_strictly_public` must stay
  enabled for the public URL read path. Local runtime tests cannot prove
  Cloudflare's production routing; verify an authenticated API response
  after deploying.
  Ordinary table reads go through `readEstate` (`src/lib/server/estate.ts`): soma's
  table-pull helper, vendored verbatim as `table-pull.js`/`.d.ts` (refresh by
  copying soma's `core/src/table-pull.js` and `.d.ts`), asks `/v1/cursor` once per
  load and pulls only tables whose mark moved, in batches. `ESTATE_CACHE_DB`
  (`networth-estate-cache`, `migrations-estate-cache/`) holds the pulled rows,
  tombstones included, and each table's cursor, so a quiet load is one hub request.
  Each table has one column list (`COLUMNS`, the union of what the routes read);
  another list re-pulls it in full. `provenance` is never copied: its
  `SLICES` are re-read whole only when its watched mark moves. Ledgers named by
  cached accounts ride the same cursor request. The cache is disposable: missing
  or failing, reads fall back to full pulls; the daily cron empties `pull_state`
  so rows purged on the hub leave within a day (empty it to force a re-read).
  Redirects fail closed (`redirect: 'manual'`), one 20-second deadline per read.
  A read that walked several pages is `complete: false`: no snapshot spans pages.
- With `SOMA_FINANCE_READER=views`, /api/finance reads finance_txns and
  finance_spending together via Soma POST /v1/views/snapshot in readFinanceViews.
  The first provides joined ledger rows, the second personal spending including
  shares, benefits and rewards. Replace the snapshot on every load. Never merge
  older pieces or use per-table cursors for views. Metadata, benefit review stamps
  and valuation inputs still use readEstate. Keep balance gates, Venmo funding and
  refundable principal in the app. Categories resolve by `category_id` (the view row's,
  else the pulled `shares` row's), then the view's name; an unknown one leaves the row
  uncategorized, never an error. Omit the flag to roll back to table assembly.
  When adding a ledger update the Soma SQL view and verify gross and net parity.
- The Filters button in the main control row (count badge, filled while rules are
  active) opens the one filter builder (`TransactionFilter.svelte`): "Where" plus an
  All (AND) / Any (OR) select, then one row per condition (field, operator, value,
  remove) and nested "Group matches" blocks up to three levels below the top, each
  with its own join, Add condition and Add group. The value control follows the field
  and operator: a searchable checkbox list for list fields (Category indented by tree
  depth and covering its subcategories), text for contains/equals, a number for
  amounts, a Calendar in a Popover for dates (compared by calendar day), none for
  Is empty / Is not empty. A footer line states the active filter in plain language.
  `rootGroup` joins the single saved `txnFilter` rule with `txnRules` into that one
  tree; any edit writes the whole tree to `txnRules`. On Balances the button shows
  disabled with a hint.
- The same filter covers projected catalog context (ledger
  description, payee, memo, bank category, note, expense group, explicit review
  timestamp, source identity, dates and numeric details). Text contains/equality,
  numeric bounds and missing/present checks apply to owned flow pieces after
  splits and principal removal. Shares keep their own note/group/origin/counterparty.
  Refund signs, transfer/exclusion rules and uncategorized omission remain intact.
  Balances disable this filter and retain the full raw ledger; its saved choice
  resumes on returning to flows. Category presence never implies review confirmation.
- By trip is a flow grouping in the same graph and Overview. It lazily reads
  /api/trips through the existing configured Soma URL and dedicated read token;
  ordinary finance loads retain their cursor/cache path. The trip endpoint reads
  registered names, current trip dates, and filtered settlement provenance through
  readEstate. It returns normalized intervals and identities only. Trip read failure
  is a non-cacheable error; prior saved trip data stays labelled and available.
- Each eligible owned flow belongs to one trip series, Unassigned, or temporary
  Ambiguous trips. A unique valid settlement trip link takes precedence over
  dates, without changing flow eligibility. Dates provide attribution for completed and in-progress trips. Overlapping dates
  and conflicting or unavailable explicit targets stay ambiguous.
  Payroll, gifts and issuer cashback deposits stay unassigned without explicit
  trip evidence. Trip-linked credits can use the same exact-piece assignments.
  `expense_trip_assignments` supplies owner-confirmed current decisions for one
  exact unsplit ledger identity or owned share. A nonnull decision takes precedence
  over dates; disagreement with applicable settlement evidence stays ambiguous.
  Clearing its trip returns to date inference. The assignment table participates
  in the estate cursor/cache read, and older snapshots without assignment coverage
  are unavailable. Raw review descriptions are concealed with amounts because
  names, notes and memos may themselves contain monetary values.
  Missing identities in older cached shares remain unavailable, never replaced
  by their parent's identity. Personal trip labels/dates/allocations stay runtime
  data; no transaction trip column or automatic arrival-day allocation exists.
- Raw ledger amounts derive monetary balances. Venmo statement evidence
  removes externally funded movements from its balance calculation.
  Shares, categories, exclusions, and stated balances never overwrite raw
  amounts. Stated balances are verification evidence only.
- Synthetic openings and internal transfers affect balances, not spending.
- Terminal native benefit activity lives in `benefit_transactions`, linked to
  `benefit_plans`. A configured `income_category_id` projects settled card
  purchases/refunds into accountless Benefit-paid expenses and equal opposite
  earned-income lines. Merchant, platform and fulfillment apply only to the purchase or refund. Allowance grants, declined/pending attempts and provider
  cash payouts do not synthesize flows; bank reimbursements count on their bank
  legs. Internal/excluded overlays hide both paired lines. A split benefit purchase
  (shares with source `benefits`) contributes its owned shares as Benefit-paid
  pieces instead of the full expense; its realized income stays the full amount. Native benefit snapshots remain informational, never
  custody balances or net-worth assets. Dollar projections require USD.
- A redemption whose `redemption_valuations.category_id` is set is points-paid
  consumption: one account-less spending row (source `rewards`, `fundedBy` its
  native unit) worth the frozen `reward_value` on the redeem event's source date.
  Only USD valuation and event chain heads count; it never moves a balance, and a
  redemption without a category is not spending. It charts as Points-paid (gift
  icon) under Wallets & rewards, and in its category when grouped by category.
- The chart data dropdown switches between Money and Rewards on the dashboard.
  Both share the date preset, range, bucket, amount concealment, plot
  dimensions, and background. Chart actions share the bottom filter row above the range picker. Money shows
  balances by account, bank, type or asset class, and net flows by category or
  trip. Internal transfers affect balances only. Overview uses closing balances
  or period flow totals. Unavailable amounts remain distinct from zero.
  The Accounts selector restricts the chart and headline to open or closed
  accounts. Filtering must not change an entity's palette slot.
- The Cashback toggle draws one diagonal stripe band at the bottom of each
  spending stack, proportional to recorded cashback.
  Use only posted USD earning heads explicitly linked to one eligible
  purchase. Never allocate statement totals or unvalued points to purchases.
  Owned shares inherit the original purchase rate. The overlay leaves flow
  totals intact and respects chart filters and amount concealment.
- Saved views use `/api/views` and Soma `networth_presets`. Money dashboard
  presets apply measure, grouping and bucket until edited. Named snapshots
  (`metric: view`) store validated chart controls under `options.controls`.
  Relative ranges follow the latest data. Revisions protect edits and deletes.
  The editor uses its own `SOMA_VIEW_HUB_TOKEN` scoped to this table. Enroll
  with the `networth-view-editor-v1` profile, approve the exact grants, and
  pipe the claim into the project ENV field. No browser token or view cache.
  Import browser saves on connection and clear only after readback.
- The header's Last updated date comes from the newest explicit account
  checkpoint. Its account list includes accounts with unknown review dates
  and does not use market price dates as review dates.
- Account names follow the registry's effective-date history, with one stable
  ledger through product conversions. Account metadata lives in the data
  estate, never in source code. Tooltip rows that display as zero are hidden.
  Refunds reduce their spending category. Missing or malformed money is
  rejected rather than replaced with zero.
- Verification selects each account's latest explicit monetary or unit checkpoint,
  never the latest run for its entire source. Each account retains its own date.
  A closed investment with independently verified zero cash and flat positions
  may show current zero in Overview at/after that checkpoint. Its historical
  market values remain unavailable; never backfill the chart with zeroes.
- Provider-native benefits from `/api/benefits` stay separate from cash and
  net worth. Keep metrics independent and nullable. Group observations by plan
  and year, order by source date before capture time, and omit raw evidence
  references. See `docs/benefits.md`.
- Investment accounts are valued by `valuation.ts`: dated signed ledger positions
  times the dated raw close (or NAV), plus custody cash only when the account has
  a monetary gate (a workplace plan exposes none). A day is available only when
  every holding has a mapped price no older than four days with no newer market
  day in any cached series; otherwise it is null with a reason, never zero, never
  carried forward. The one exception is a `netbenefits` plan fund: its NAV exists
  only as finance-run observations, so the last NAV carries forward until the next
  one. Such a day is marked `carried`, still counts in totals, and Overview labels
  it "As of <NAV date> · NAV N days old". Groups with an unavailable member are
  unavailable; totals add only available values. Unit-gate, custody-cash-gate or
  observed-units disagreements, and splits the ledger records on another day,
  block valuation. Brokerage execution prices are never NAVs and market moves
  never become transactions. Coverage is verified only when the end date is
  freshly priced (`valuedAsOf` = oldest price date); a carried end date is
  "Carried NAV" with the NAV date and age, never verified; otherwise "Investment
  value unavailable" with the reason.
- Prices live in Networth's own `PRICES_DB` (`networth-prices`,
  `migrations-prices/`): `price_mappings` (owner data: account + exact ledger
  security -> tiingo symbol, Fidelity fund number, alphavantage symbol, or
  netbenefits) managed through `/api/price-mappings`, and
  `price_closes` (raw provider closes keyed provider/symbol/date). NetBenefits plan
  funds have no public series: their NAVs are Soma `investment_observations`
  recorded during finance runs (the current NAV, month-end closes and the plan's
  per-transaction unit prices), joined only within their own instrument's account.
  The daily cron (`worker.js` `scheduled`, `triggers.crons`) and the dashboard's
  Fetch prices both POST `/api/prices/refresh`: a new series backfills its whole
  Tiingo history once, then refetches a 10-day overlap. Provider failures never
  delete or zero cached rows. `TIINGO_API_KEY` (item `Networth Tiingo API Key`,
  free tier: 50 requests/hour, 1,000/day, 500 symbols/month, internal personal use
  only) is a Worker secret; `ALPHA_VANTAGE_API_KEY` is optional and unprovisioned.
  Details in `docs/price-history.md`.
- `/api/investments` exposes native instrument observations as exact decimal text.
  Source dates, timestamps, currencies, and price clocks remain separate groups.
  Validate complete correction membership before selecting heads; forks, cycles,
  duplicate IDs, missing predecessors and cross-group edges suppress selection.
  Paged pulls have no snapshot guard and are therefore display-only. Unknown
  dates and unresolved instruments never select a current valuation. Custody cash
  is a ledger cross-check, never an additional asset. Evidence keys stay server-side.
- The Cash rewards measure combines selected USD card rewards and BofA Travel
  Rewards valued at its published eligible travel-credit rate. Regular earnings
  use an exact linked purchase date. Explicit bonus parts use an award date.
  Statement totals do not supply either series. Other Rewards measures show
  one native component at a time. Known immutable
  event heads produce earned, pending, redeemed and expired totals; snapshot
  differences never imply earnings. Undated balances show their latest capture,
  labelled as a capture, never as a source-dated balance. A card's earning rate is
  its statements' printed period earnings (`reward_events` with period bounds) over
  net posted purchases on that card in each statement window, trailing twelve months
  to the latest statement (`reward-periods.ts`); without statements it needs card
  spend proved by `txn -> reward_events` provenance; cap headroom needs observed
  usage; expiry needs stated deadlines or activity dates. Terms and valuations come
  only from published `reward_terms` / `redemption_valuations`; unknown stays an
  explicit diagnostic, never zero. Owner dollars-per-unit values live in
  `MARKERS_DB.reward_values` (`/api/reward-values`), never Soma or git; legacy
  snapshots remain explicitly untyped. See `docs/rewards.md`.
- Noncash refundable assets (Soma `assets` + `asset_events`, such as a
  security deposit) are owned principal that counts in net worth but is not
  spendable. `refundable-principal.ts` validates their complete dated events
  against disjoint owned allocations (a linked share, or an unsplit raw row) and
  yields as-of principal plus residual activity. The assembler returns each asset
  as a balance-only series in the Deposits asset class with internal ledger rows,
  so it joins the one chart, its groupings and Overview. It removes only the
  linked principal from that share's or row's flows, never raw balances, overlays
  or whole parents. Every event needs a live `evidence_of` edge; evidence keys stay
  server-side. Assets have no coverage row: they are evidenced, not reconciled.
- Calendar buckets support daily, weekly, monthly and yearly views. Yearly levels take the closing value; flows sum only selected dates, and event markers anchor to their calendar year.
- The main graph's average summary uses complete visible plotted totals, with its measure and bucket labeled. Any unavailable value makes the summary unavailable. The saved 14-day toggle applies only to bars, stays disabled in other views, and retains its choice. It averages calendar-day data before bucketing, with pre-window history for levels and per-period flows/changes; running flow totals retain their selected-window baseline. Coarse flow/change means scale to the bucket's selected calendar days; levels are sampled without scaling. Overlay values never add to financial totals and conceal with other amounts.
- Bars are the default. Date, grouping, visible series, and chart mode must
  agree with Overview and survive refresh. Money axis ticks are compact
  with the sign first (`-$1.5k`, `$800`). Show every category;
  never aggregate the tail into an invented Other category.
- The Amounts/Percent scale plots each bucket as signed shares of its absolute total
  (`percentShares`), so mixed-sign stacks still add up to 100. Tooltips carry amount and
  share in either scale; Overview tiles show a share bar in Percent. The net line, the
  14-day average and cashback stripes are amount overlays and stay out of Percent.
- Taxes only narrows flow views to the categories a tax definition names (`tax.ts`:
  income, tax, refund and exclude ids, each covering its subtree, nearest listed
  ancestor wins). The definition is owner data carried by a saved view's controls
  (`taxLens`), never a literal here. With Yearly selected each year shows recorded taxes
  less refunds over recorded taxable income, cash basis within the selected dates; the
  rate is unavailable without taxable income or recorded taxes. Payroll withholding is
  not in the ledgers (paychecks are net deposits), so it counts only once imported as
  categorized rows.
- The amount-concealment toggle masks money, native units, chart scale labels
  and tooltip values on this device. It preserves underlying data and chart
  geometry; it is not a redacted sharing/export boundary. Restore it before
  rendering amounts and keep its preference local to the device.
- The date slider is Task Burndown's two-handle range over the whole data
  span: drag a handle, drag the filled span to slide the window, click the
  track to jump the nearest handle; arrow/Page/Home/End keys move a focused
  handle; the selected dates are outline chips with a calendar icon, and clicking one opens a shadcn Calendar in a Popover,
  limited to the dates that handle may take (no separate From/To inputs). Calendar math is UTC (`addDays`). Default to 90D only when no valid
  preference exists.
- Keep only amount concealment in localStorage for chart controls. Do not write filters into the URL or restore them from it.
- Use the soma catalog for category names, kinds, icons and parents. Do not
  encode the owner's taxonomy or transaction data in this repository.
- Category grouping follows the catalog tree (`categories.parent_id`, one
  parent, any depth; `categoryTree.ts`). The top level shows root categories
  with every descendant rolled up. The Category breakdown filter selects a
  parent by its persisted catalog ID (`categoryNode`). An unknown or childless
  node falls back to the top level. A parent's own rows chart as
  `<Name> (other)` in its parent's color. Each row keeps one category, so the
  breakdown always sums to the parent's total. Only categories the measure can
  carry are listed: never transfer kinds, no income kinds under Spending, no
  spending kinds under Income, unknown kinds always. An open category whose
  subtree cannot carry the measure falls back to the top level.
- Category breakdown also offers All merchants and merchant breakdowns
  within populated category paths. Persist `merchant:` plus the scope's
  category ID. Group owned pieces by stable `finance_merchants` IDs, keeping
  unmatched pieces in Unassigned merchant. A share can override its parent's
  seller, order platform or fulfillment. Never infer these from raw text in
  the dashboard. The transaction filter exposes each separately.
- Unit tests live beside the code. Endpoint tests cover credential isolation
  and malformed upstream data against `fake-hub.ts` (an in-memory hub speaking
  the cursor and pull routes); financial tests cover shares, refunds, and
  balance reconciliation. Run `uv run --with httpx python scripts/test_provision.py`
  for credential provisioning and deployment transport checks.
- `scripts/sync-secrets.sh --deploy` passes code and the runtime secrets
  (`SOMA_HUB_TOKEN`, `SOMA_MARKER_HUB_TOKEN`, `SOMA_VIEW_HUB_TOKEN`, `TIINGO_API_KEY`) in one Wrangler deploy, with secret data on
  stdin only. CI runs this after
  tests, static checks, formatting checks, and the production build.

## Architecture rules

- `MARKERS_DB` holds owner-entered dashboard state: event markers and reward program
  values (`reward_values`). `PRICES_DB` holds price sources and the price cache.
  `ESTATE_CACHE_DB` holds the disposable copy of the Soma tables Networth reads.
- `wrangler.jsonc` deploys `worker.js`, which wraps the SvelteKit Worker (the adapter
  writes it per `svelte.wrangler.jsonc`) with the cron handler; the cron calls the
  refresh route in-process, so it never crosses Cloudflare Access.
- Interactive markers default to the project's `MARKERS_DB` D1 binding.
  `SOMA_MARKER_BACKEND=soma` selects the Soma adapter, using Networth's
  `SOMA_MARKER_HUB_TOKEN` and standard Soma edit history. Activate it only
  after the fenced D1 snapshot, including consumed draft IDs, matches Soma.
  The separate finance reader credential stays read-only. The editor checks
  revisions on updates and deletes, rejects foreign-origin writes, and uses
  stable draft UUIDs to prevent duplicate creates or resurrection of deleted
  records. Missing storage makes the editor unavailable.
- Marker dates are UTC calendar labels. An optional inclusive end date creates
  a range; points/ranges anchor to their containing chart buckets after exact
  selected-date filtering. Overlapping labels use separate vertical lanes,
  including when they share a bucket. Chart labels expose each marker's date
  and title on hover or focus.
- Concealment hides marker free text in labels, tooltips and accessible names, and
  disables the editor. Dates/relative geometry can remain visible.
- D1 provisioning uses `scripts/cf-d1.py` and project-owned operator credentials.
  Apply schema migrations under deployment approval before code requires them.
  CI retains its Workers-only credential; it does not provision or migrate D1.

- **Backend logic that exists to serve this site lives HERE** as SvelteKit
  server routes (`+page.server.ts`, `src/routes/api/*/+server.ts`) — it all
  compiles into the one Worker. Do not create a separate backend for form
  handling, D1 reads, or thin API glue.
- Heavier Python work (AI pipelines, scraping, long jobs) does NOT belong
  here — that's Modal or the mac mini (see the `infra` skill).
- Bindings (D1, R2, KV, cron triggers) are declared in `wrangler.jsonc` —
  that file IS the IaC. Access them via `platform.env` (typed in
  `worker-configuration.d.ts`; regenerate with `bun run gen`).
  - Resources wrangler references but doesn't create are provisioned by
    idempotent ensure-scripts that read the declaration straight from
    `wrangler.jsonc`: **`scripts/cf-r2.py`** creates any missing bucket named
    in `r2_buckets` (`--dry-run` / `--parse-only`; never deletes). Local dev
    needs no provisioning — miniflare fakes bindings in `.wrangler/state/`.
- **Zone/edge config that wrangler DOESN'T manage — HSTS, WAF/rate-limit
  rules, DNS records, Access policies — is declarative-via-SCRIPTS, never
  Terraform.** When a site needs one, add an idempotent `scripts/cf-*.py`
  (reads the CF API token + zone id from 1Password, PUT/PATCHes the setting)
  plus a `just cf-*` recipe. The script IS the declarative source of truth —
  the intended settings read straight off it. Terraform is overkill for
  Cloudflare and drags back state files. Don't scaffold this until a site
  actually needs it. (See the `infra` skill.)
- Scheduled work attached to this site → [`triggers.crons`](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
  in wrangler.jsonc (free) — though Modal cron is the house default for
  standalone jobs.
- **Who is this site for? That picks the auth, and it is not a close call:**
  - **Just Alex, or a handful of named people** (internal dashboards, admin
    panels, personal tools) → **Cloudflare Access**. It runs at the edge
    BEFORE the Worker, so unauthorized requests never execute or bill, and
    the app itself stays auth-free - no login UI, no session table, no user
    model. Free ≤50 users.
  - **Real end users signing themselves up** → **Better Auth** in the Worker
    (D1 as the auth DB). Only when accounts are a product feature.
  - Never roll custom auth, and never reach for Better Auth to gate a
    personal-only app - a user table for an audience of one is the
    definition of overkill.
  - **Tailnet-only access is not achievable at Cloudflare** - tailnet IPs
    never reach CF's edge and cellular is CGNAT, so there is nothing to
    allowlist. Don't try. Access with a 1-month session is the closest thing
    to "just let me in": you log in once, then it's invisible for a month.
    (A dashboard that genuinely only ever needs to be reachable from the
    tailnet doesn't belong on CF at all - that's `tailscale serve` on the
    mac mini.)
- Provision Access with **`scripts/cf-access.py`** (idempotent, same
  declarative-via-script rule as above - never the dashboard):

  ```bash
  scripts/cf-access.py --name <site> --domain <site>.example.com --email you@example.com
  ```

  Keep the browser defaults (Cloudflare account and email one-time PIN,
  730h, automatic redirect off). Use `--pwa` for the separate asset bypass.
  Run `uv run --with httpx python scripts/test_cf_access.py` to check provisioning.
  Repeat `--email` per person, `--domain` per hostname (add
  `'*-<site>.<subdomain>.workers.dev'` to cover Workers preview URLs too).
  `--dry-run` prints the plan without touching anything. Re-running
  converges - it is the source of truth for who can reach the site.
  - Machine callers (CI smoke tests, cron pokes) use Access **Service
    Tokens** (`CF-Access-Client-Id`/`CF-Access-Client-Secret` headers), not
    a human policy.
  - If it's also a homescreen PWA: the manifest and apple-touch-icon are
    fetched WITHOUT cookies, so Access blocks them and the iOS icon degrades
    to a letter monogram. Pass **`--pwa`** - it adds a second Bypass app
    covering exactly those asset paths (non-sensitive; everything else stays
    protected). Then set `crossorigin="use-credentials"` on the manifest
    `<link>`, and delete + re-add the homescreen app, since iOS snapshots
    the icon at add-time.

## Stack

Bun (never npm) · SvelteKit + Svelte 5 runes · Tailwind v4 ·
shadcn-svelte (+ bits-ui) · vitest · prettier. Config note: there is no `svelte.config.js` — adapter and compiler
options live in `vite.config.ts` inside the `sveltekit()` plugin.

## UI conventions

- **Components: shadcn-svelte** (styled copy-paste over the Bits UI headless
  layer). The core set lives in `src/lib/components/ui/` — that code is OURS:
  edit it freely, restyle it, never treat it as a vendored dependency. Add
  more with `bunx shadcn-svelte@latest add <component>` (config in
  `components.json`; zinc base, `nova` style). Behavior/a11y fixes arrive via
  `bun update bits-ui` — the styling layer never auto-updates.
- ALL design tokens (colors, fonts, spacing, radii) go in the `@theme` block
  in `src/routes/layout.css`. Components consume tokens, never raw values.
  shadcn-svelte's semantic tokens (`--primary`, `--radius`, …) are defined in
  the `:root`/`.dark` blocks there — retheme a project by editing those, not
  the component files.
- Icons: Tabler ONLY, via `@tabler/icons-svelte` (already a dependency; browse
  at tabler.io/icons or icones.js.org) — never emojis or generic unicode.
  Import as components: `import { IconChevronRight } from '@tabler/icons-svelte'`.
  shadcn-svelte components render Lucide internally (`@lucide/svelte` stays a
  dependency for that) — same 24px/2px visual language, so the UI still reads
  as one icon set. Full standard in the global `icons` skill.

## Site basics (SEO, titles, favicon, https)

- **Every route renders `<Seo title description [image]>`**
  (`src/lib/components/seo.svelte`) - it emits the title, meta description,
  Open Graph, and twitter-card tags in one place. Head basics live on pages,
  not the layout - a layout title duplicates when a page adds its own. Give
  `image` a 1200x630 banner path once the site has one (link unfurls in
  iMessage/Slack/Discord depend on it).
- **Favicon: purpose-driven, never empty, never stock.** Replace
  `src/lib/assets/favicon.svg` (keep SVG; it's wired in `+layout.svelte`)
  with an icon that depicts THIS site specifically - its subject + function
  together, e.g. a ticket tracker for the ACL festival gets the ACL logo
  merged with a ticket glyph, not a bare ticket. The global `icons` skill is
  raw material (glyphs to compose, recolor, overlay into one SVG), never the
  finished favicon on its own. Shipping the template default or a blank
  favicon to prod is a bug - the browser tab is the site's smallest logo,
  treat it like one.
- **`static/robots.txt`** ships allow-all; **`static/llms.txt`** describes
  the site for LLM crawlers - fill its CHANGEMEs alongside the titles.
- **apple-touch-icon**: `static/apple-touch-icon.png` (180x180) - the same
  purpose-driven icon rendered to PNG; iOS homescreen/share-sheet uses it.
  Shipping the placeholder to prod is a bug, same as the favicon. This
  site's favicon is a full-bleed square tile (milled-edge gold coin on forest
  green, `$` cut through to the ground), so the tab icon and homescreen icon
  are one piece of artwork: regenerate the PNG set with
  `scripts/generate-icons.sh '#07331f' 1` (tile color + full-bleed scale;
  the defaults inset a bare glyph on white). Keep
  the favicon's colors unconditional - qlmanage rasterizes in dark
  appearance, so a `prefers-color-scheme` flip renders invisible ink.
- **theme-color** metas in `src/app.html` (light + dark) - match them to the
  site's background tokens in `layout.css`. A favicon that needs its colors to flip
  can embed a `prefers-color-scheme` `<style>`, but the icon rasterizer
  renders the dark branch - prefer one unconditional palette that works on
  both, or pass `generate-icons.sh` a background that suits the dark one.
- **Error page**: `src/routes/+error.svelte` renders 404/500 with the site's
  theme tokens - restyle it with the site, don't delete it.
- **http → https** is a 301 in `src/hooks.server.ts` (skipped in dev) - works
  on any domain with zero zone config. The same hook sets baseline security
  headers (nosniff, Referrer-Policy, Permissions-Policy); CSP stays
  per-site. Zone-level HSTS, if a site wants it, follows the
  `scripts/cf-*.py` convention above.
- **Sitemap**: content sites fill the routes list in
  `src/routes/sitemap.xml/+server.ts` and uncomment the Sitemap line in
  robots.txt; dashboards/personal tools delete that route dir instead.
- **Analytics: PostHog, OPT-IN per project** (house standard when wanted -
  every adopting app gets its OWN PostHog Cloud project). The wiring ships
  in `src/lib/analytics.ts` + `+layout.svelte`; at scaffold time ASK Alex
  whether this site gets analytics (same ritual as Turnstile):
  - **Internal/personal sites (anything behind CF Access) default to NO** -
    an audience of one produces no data worth reading. Declined → delete
    `src/lib/analytics.ts`, its import + `onMount` in `+layout.svelte`, the
    `PUBLIC_POSTHOG_KEY` var in `wrangler.jsonc`, and
    `bun remove posthog-js`.
  - Adopted → the agent CREATES a PostHog project for this app and fills
    its publishable `phc_` token into `PUBLIC_POSTHOG_KEY` in
    `wrangler.jsonc` `vars` (committed config, not the tpl - it is not a
    secret). Management key = "AI Agent PostHog Personal API Key"
    (`op://4eeyrkqibibn7k4j6rz2fbzvxm/mmwl3dsd7kbsfc62osuj43ovvm/credential`),
    org `01a06053-2eab-0000-6350-0004810c636e`, US Cloud:
    ```bash
    KEY=$(op read "op://4eeyrkqibibn7k4j6rz2fbzvxm/mmwl3dsd7kbsfc62osuj43ovvm/credential")
    curl -s -X POST -H "Authorization: Bearer $KEY" -H "Content-Type: application/json" \
      -d '{"name":"<project-slug>"}' \
      "https://us.posthog.com/api/organizations/01a06053-2eab-0000-6350-0004810c636e/projects/" \
      | jq -r .api_token   # → PUBLIC_POSTHOG_KEY
    ```
    Free tier allows ONE project (the org's existing project - rename and
    reuse it for the first adopter instead of creating); more projects need
    Alex to add a card first - ask him, and remind him to SET BILLING
    LIMITS then (they default OFF once a card exists). Autocapture is OFF
    deliberately - capture explicit named events via
    `import { posthog } from '$lib/analytics'`; don't re-enable it.
    Pageviews (incl. SPA navs) are tracked automatically. Dev runs are
    keyless by design - don't wire the key into `.env.tpl`.

## Form abuse ladder

Public forms get defenses in this order, stopping at the first level that
holds (pattern proven on WTW - its historical bot spam died at level 3):

1. **Honeypot field** - off-screen input; bots fill it, handler fakes success.
2. **Per-IP rate limit** - Workers rate-limiting binding in `wrangler.jsonc`;
   caps email-relay/D1 abuse. Free, no zone config.
3. **Semantic validation** - server-side checks only a human passes (known
   event names, ASCII folding, field plausibility).
4. **Cloudflare Turnstile (managed mode)** - the canonical implementation
   SHIPS in this template; never hand-roll a variant. The pieces:
   `src/lib/components/turnstile.svelte` (widget, dummy always-pass sitekey
   by default so dev/test needs no registration),
   `src/lib/server/turnstile.ts` (+ spec) for the form-action verify, and
   `scripts/cf-turnstile.py` (idempotent widget provisioner; secret →
   `TURNSTILE_SECRET_KEY` in the project's 1P ENV item, sitekey →
   `PUBLIC_TURNSTILE_SITE_KEY`).
   When scaffolding a site with a public form, OFFER Turnstile to Alex with
   the tradeoffs for THIS site: what the form triggers (email relay, D1
   writes, paid APIs, reputational spam) versus its costs - a per-hostname
   widget registration, a secret per site, a third-party script, and a
   nonzero real-human block rate. Lean toward levels 1-3 alone for
   low-stakes forms; toward Turnstile when side effects are expensive or
   abuse is expected. **Declined or no public form → delete the three
   turnstile files (+ spec)**; adopted → wire the shipped pieces, never new
   ones.

## Commands

Standard verb set (see global AGENTS.md) — the justfile is the interface,
not a script catalog; one-offs go in `scripts/` and run directly.

| Command                   | Purpose                                                        |
| ------------------------- | -------------------------------------------------------------- |
| `just dev`                | Dev server (secrets injected via op)                           |
| `just test`               | vitest                                                         |
| `just check` / `just fmt` | wrangler types + svelte-check + prettier / auto-fix            |
| `just build`              | Production build                                               |
| `just logs`               | `wrangler tail` on the deployed Worker                         |
| `just deploy`             | test + build + `wrangler deploy` — CI's job, not yours (below) |

**Deploying = commit + push to `main`.** The GHA deploy workflow runs tests,
syncs secrets, and deploys — never run `just deploy` locally unless there's a
legitimate stated reason (e.g. CI itself is broken): local deploys ship code
that isn't in git, and the next push silently reverts it. After pushing,
verify the run with the gh CLI (`gh run watch <id> --exit-status`; on failure
`gh run view <id> --log-failed`) — never assume the deploy succeeded.

## TDD

Write the test first (`*.spec.ts` next to the code, or `src/**/*.svelte.spec.ts`
for components), then the code. Delete `src/lib/vitest-examples/` once real
tests exist.

## Hardcoded owner assumptions

The code is generic, but the workflow is wired to Alex's setup for
convenience: secrets flow through his 1Password (`.env.tpl` with `op://`
references; `op-project-bootstrap` is his private bootstrap script) and
deploys target his Cloudflare account.

## Cloudflare credential boundaries

- `scripts/provision.py` mints a fresh, dedicated CI token with only Workers
  Scripts Write on the selected account. Set `CLOUDFLARE_ACCOUNT_ID` when
  the provisioning identity can see multiple accounts. Cloudflare enforces
  this permission at account scope, not per Worker.
- The CI token deploys this Worker and its existing bindings and secrets.
  Runtime data access uses Worker bindings or service credentials; CI has
  no direct D1, R2, DNS, email-routing, or Access administration permission.
- Provisioning credentials stay with the operator. Mint, save to the
  project CI item in 1Password, deploy, and verify before retiring the
  previous token by provider ID. Minting never deletes a working token.
- Check provisioning without credentials with
  `uv run --with httpx python scripts/test_cloudflare_provision.py`.

## Offline startup

- The production service worker fetches the home document from the network on
  navigation and falls back to the installed shell only if the fetch fails.
  Bundled assets are cache-first. A new worker activates once its cache is
  ready, without reloading open pages. Activation prunes only old shell
  caches. API mutations and Cloudflare Access routes go directly to the network.
- `readDashboard` stores successful JSON GETs in device-local CacheStorage.
  Finance and Rewards open from a saved snapshot immediately when present.
  Online reads continue in the background and the Refresh control indicates
  progress. Finance displays a loading status on first visits without a snapshot.
  Finance cold reads and explicit refreshes allow 45 seconds for two bounded
  server phases and response transfer. Extra panels default to 8 seconds and
  can use a 750 ms fallback. Refresh requests fresh data. The header
  shows the current snapshot time. Errors, redirects, and login HTML cannot
  replace saved data. Clearing website data removes offline data.
- An online visit must finish loading once before offline reopening is possible.
- Run the offline helper and service-worker regression tests with the normal test
  suite; verify the production build with browser networking disabled, not Vite dev
  (SvelteKit only registers the service worker in production).

## Cloudflare provisioning

`scripts/provision.py` mints the `networth-deploy` account token with Individual Workers Editor on `networth`.
