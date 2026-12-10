# Rent-free runway

Select **Rent-free runway** from the saved-question picker. It uses the
preceding three full calendar months of owned spending, with net refunds,
category descendants and the same owned ledger pieces the chart uses.
The scenario has its own category selection and leaves the chart controls
in place.

The ledger-spending row excludes points and benefit funding. The replacement
row includes their recorded consumption value. Enter monthly insurance to
replace the selected historical insurance component. Future rent defaults to
zero. An entered cash reserve is deducted once in both funding scenarios.
A month without recorded spending, a blank balance date or missing applicable
funds makes runway unavailable.

The scenario uses a dated cash input and an optional additional taxable
amount. Enter only eligible amounts and count each position once. Amounts
use the selected snapshot date, so edits or market changes after that date
require updated inputs. The taxable result assumes sale and transfer and
excludes liquidation fees and taxes. The dashboard's amount concealment also
conceals the scenario inputs.

The starting configuration is a version-one spending row in Soma's
`networth_presets` with `metric: "runway"`. Use `options.categoryIds` for the
starting category IDs and `options.insuranceCategoryId` for the category that
an insurance override replaces. `options.cash` and `options.taxable` are
optional nonnegative dollar amounts, with a required ISO `options.balanceDate`
when either amount is supplied. The runway disclosure can temporarily edit
all scenario inputs. Update the saved starting values through Soma.
