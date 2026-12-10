# Benefit observations

`/api/benefits` returns provider-native benefit plans and dated observations. The server uses the existing Networth `SOMA_HUB_URL` and
`SOMA_HUB_TOKEN` service configuration, with its read-only Soma profile.
No resource, credential, or data-write path is added.

The endpoint requests only `benefit_plans` and `benefit_snapshots`, with fixed
column allowlists. It requests the supported complete-table response initially, then follows any
returned Soma rows-pull `next_cursor` / `after` with bounded 200-row pages,
uses one deadline per table, and rejects redirects, malformed pages, and
nonadvancing cursors. A later-page failure rejects the whole result. Required
source evidence references are validated server-side and omitted from the browser
model. Extra upstream fields cannot pass through.

Plans retain their identity across years. Observations are grouped by plan and
year, then ordered by explicit source date descending and capture time descending.
An older source date never becomes the latest because it was captured again.
Unknown source dates sort after dated observations and display as unknown. Capture
times are labelled separately in UTC. All observations remain available in the
history disclosure; there is no inferred historical interpolation.

Election, employee contributions, submitted/paid/denied claims, available benefit,
notional credit, and vested balance are separate source facts. The view performs
no accounting arithmetic or cross-currency totals. Missing values remain null;
explicit zero remains zero. Suppressed or unexposed vested amounts must be null.
Benefits do not produce cash transactions, reimbursements, liquid assets, or
net-worth totals.
