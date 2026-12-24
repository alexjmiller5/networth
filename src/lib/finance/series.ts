// Pure selectors: raw txns -> chart-ready balance series.
// Balances are LEVELS derived by running-summing signed txns per account
// (the estate's derive-from-txns rule), so bucketing takes each bucket's
// LAST value, never a sum.

import type { Account, AccountCoverage, AssetClass, GroupBy, Txn } from './types';
import type { AccountValuation } from './valuation';
import { addDays } from './presets';

/** null is unavailable (an unpriced investment day), never zero. */
export interface StackedSeries {
	dates: string[];
	series: { key: string; data: (number | null)[] }[];
}

export type Bucket = 'day' | 'week' | 'month' | 'year';

/** Every YYYY-MM-DD from start to end inclusive (UTC arithmetic - dates are labels). */
export function dateRange(start: string, end: string): string[] {
	const dates: string[] = [];
	for (let t = Date.parse(start); t <= Date.parse(end); t += 86_400_000) {
		dates.push(new Date(t).toISOString().slice(0, 10));
	}
	return dates;
}

/** Daily balance per account over [start, end]: cumulative signed txns,
 * including txns before the window (they set the entry balance). Investment
 * accounts take their market valuation instead: zero before their first ledger
 * day, null where a holding is unpriced. */
export function deriveBalances(
	txns: Txn[],
	accounts: Account[],
	start: string,
	end: string,
	coverage?: AccountCoverage[],
	valuations: AccountValuation[] = []
): StackedSeries {
	const dates = dateRange(start, end);
	const index = new Map(dates.map((d, i) => [d, i]));
	const ledger = txns.filter(
		(t) => !t.standalone && t.account_id != null && t.balanceAmount !== null
	);
	const valued = new Map(valuations.map((v) => [v.account_id, v]));
	const present = new Set([...ledger.map((t) => t.account_id), ...valued.keys()]);
	const verified =
		coverage && new Set(coverage.filter((c) => c.status === 'verified').map((c) => c.account_id));
	accounts = accounts.filter(
		(a) => present.has(a.id) && (valued.has(a.id) || !verified || verified.has(a.id))
	);
	const series = accounts.map((a) => {
		const v = valued.get(a.id);
		return {
			key: a.id,
			data: v
				? dates.map((d) =>
						d < v.start
							? 0
							: d > v.end
								? null
								: v.values[Math.round((Date.parse(d) - Date.parse(v.start)) / 86_400_000)]
					)
				: new Array<number | null>(dates.length).fill(0)
		};
	});
	const row = new Map(series.map((s) => [s.key, s.data]));

	const opening = new Map<string, number>();
	const deltas = new Map<string, number[]>();
	for (const t of ledger) {
		const amount = t.balanceAmount === undefined ? t.amount : t.balanceAmount!;
		const account = t.account_id!;
		if (t.date < start) {
			opening.set(account, (opening.get(account) ?? 0) + amount);
		} else if (t.date <= end) {
			const d = deltas.get(account) ?? new Array<number>(dates.length).fill(0);
			d[index.get(t.date)!] += amount;
			deltas.set(account, d);
		}
	}
	for (const a of accounts) {
		if (valued.has(a.id)) continue;
		const data = row.get(a.id)!;
		const delta = deltas.get(a.id);
		let bal = opening.get(a.id) ?? 0;
		for (let i = 0; i < dates.length; i++) {
			if (delta) bal += delta[i];
			data[i] = Math.round(bal * 100) / 100;
		}
	}
	return { dates, series };
}

export function assetClass(account: Account): AssetClass {
	if (account.type === 'security_deposit') return 'deposits';
	return ['brokerage', 'ira', '401k'].includes(account.type) ? 'investments' : 'cash';
}

export const BALANCE_TYPE_LABELS = {
	cash: 'Cash',
	taxable: 'Taxable investments',
	retirement: 'Retirement',
	liabilities: 'Liabilities',
	deposits: 'Deposits'
} as const;
export type BalanceType = keyof typeof BALANCE_TYPE_LABELS;

export function balanceType(account: Account): BalanceType {
	switch (account.type) {
		case 'brokerage':
			return 'taxable';
		case 'ira':
		case '401k':
			return 'retirement';
		case 'credit_card':
			return 'liabilities';
		case 'security_deposit':
			return 'deposits';
		default:
			return 'cash';
	}
}

export function accountGroup(account: Account, groupBy: GroupBy): string {
	if (groupBy === 'account') return account.id;
	if (groupBy === 'bank') return account.bank;
	if (groupBy === 'balance_type') return balanceType(account);
	if (groupBy === 'asset') return assetClass(account);
	return account.type;
}

/** Merge account series into bank/type groups (sum - balances add across
 * accounts). 'account' passes through. */
export function groupSeries(
	s: StackedSeries,
	accounts: Account[],
	groupBy: GroupBy
): StackedSeries {
	if (groupBy === 'account') return s;
	const groupOf = new Map(accounts.map((a) => [a.id, accountGroup(a, groupBy)]));
	const merged = new Map<string, (number | null)[]>();
	for (const ser of s.series) {
		const key = groupOf.get(ser.key) ?? ser.key;
		const data = merged.get(key);
		if (!data) {
			merged.set(key, [...ser.data]);
		} else {
			// A group with any unavailable member is unavailable, never a silent partial sum.
			for (let i = 0; i < data.length; i++)
				data[i] =
					data[i] === null || ser.data[i] === null
						? null
						: Math.round((data[i]! + ser.data[i]!) * 100) / 100;
		}
	}
	return { dates: s.dates, series: [...merged].map(([key, data]) => ({ key, data })) };
}

/** Week buckets anchor on their Monday, months on 'YYYY-MM-01'. */
export function bucketLabel(date: string, bucket: Bucket): string {
	if (bucket === 'day') return date;
	if (bucket === 'year') return `${date.slice(0, 4)}-01-01`;
	if (bucket === 'month') return `${date.slice(0, 7)}-01`;
	const [y, m, d] = date.split('-').map(Number);
	const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
	return addDays(date, -((weekday + 6) % 7));
}

/** Re-bucket daily levels into week/month points holding each bucket's LAST
 * (closing) balance. 'day' passes through untouched. */
export function bucketize(s: StackedSeries, bucket: Bucket): StackedSeries {
	if (bucket === 'day') return s;
	const labels: string[] = [];
	const indexOf = new Map<string, number>();
	const target = s.dates.map((d) => {
		const label = bucketLabel(d, bucket);
		if (!indexOf.has(label)) {
			indexOf.set(label, labels.length);
			labels.push(label);
		}
		return indexOf.get(label)!;
	});
	return {
		dates: labels,
		series: s.series.map((ser) => {
			const data = new Array<number | null>(labels.length).fill(0);
			// later days overwrite earlier ones -> closing balance per bucket
			ser.data.forEach((v, i) => (data[target[i]] = v));
			return { key: ser.key, data };
		})
	};
}

/** Running-sum each series over its dates - turns per-bucket flows into
 * cumulative totals from the window's start (each series starts at 0). */
export function accumulate(s: StackedSeries): StackedSeries {
	return {
		dates: s.dates,
		series: s.series.map((ser) => {
			let sum = 0;
			return {
				key: ser.key,
				data: ser.data.map((v) => (sum = Math.round((sum + (v ?? 0)) * 100) / 100))
			};
		})
	};
}

/** Bucket-over-bucket deltas of a LEVEL series (balances -> per-bucket net
 * change). `initial` supplies each key's level just before the window so
 * the first bucket's delta is real, not a jump from zero. */
export function differentiate(
	s: StackedSeries,
	initial: Map<string, number | null>
): StackedSeries {
	return {
		dates: s.dates,
		series: s.series.map((ser) => {
			let prev: number | null = initial.has(ser.key) ? initial.get(ser.key)! : 0;
			return {
				key: ser.key,
				data: ser.data.map((v) => {
					const d = v === null || prev === null ? null : Math.round((v - prev) * 100) / 100;
					prev = v;
					return d;
				})
			};
		})
	};
}

/** Per-date total of the AVAILABLE series - the net line (assets minus card debt).
 * Unavailable values add nothing, so they can never inflate a total. */
export function netTotals(s: StackedSeries): number[] {
	return s.dates
		.map((_, i) => Math.round(s.series.reduce((sum, ser) => sum + (ser.data[i] ?? 0), 0) * 100))
		.map((v) => v / 100);
}

/** Each bucket as signed shares (0-100) of its absolute total, so mixed-sign stacks
 * still add up to 100. Unavailable values stay unavailable. */
export function percentShares(s: StackedSeries): StackedSeries {
	const totals = s.dates.map((_, i) =>
		s.series.reduce((sum, ser) => sum + Math.abs(ser.data[i] ?? 0), 0)
	);
	return {
		dates: s.dates,
		series: s.series.map((ser) => ({
			key: ser.key,
			data: ser.data.map((v, i) =>
				v === null ? null : totals[i] ? Math.round((v / totals[i]) * 10000) / 100 : 0
			)
		}))
	};
}

/** Matches the spending view: shares are independent of the parent's flags.
 * Unsplit internal, excluded and synthetic transactions do not contribute.
 * Principal linked to a noncash asset moves a balance, so only the rest flows. */
export function flowPieces(txns: Txn[]): Txn[] {
	const out: Txn[] = [];
	const rest = (amount: number, principal: number) => Math.round((amount - principal) * 100) / 100;
	for (const t of txns) {
		if (t.shares?.length) {
			for (const s of t.shares) {
				const amount = s.principal ? rest(s.amount, s.principal) : s.amount;
				if (!amount) continue;
				const piece = {
					...t,
					shares: undefined,
					...s,
					share_id: s.share_id ?? null,
					amount,
					date: s.date ?? t.date
				};
				delete piece.internal;
				delete piece.excluded;
				delete piece.synthetic;
				out.push(piece);
			}
		} else if (!t.excluded && !t.internal && !t.synthetic) {
			if (!t.principal) out.push(t);
			else if (rest(t.amount, t.principal)) out.push({ ...t, amount: rest(t.amount, t.principal) });
		}
	}
	return out;
}

/** Flow series bucketed over [start, end], keyed by keyOf (category,
 * account, ...). Internal transfer legs and uncategorized txns never count
 * (uncategorized is the review queue, not the analysis).
 *
 * mode 'signed': every categorized txn keeps its sign - income categories
 * stack above zero, spending hangs below, series total = net cash flow.
 * mode 'spending': spending categories, signs flipped, refunds subtract.
 * mode 'income': income categories, with reversals subtracting.
 * Unknown kinds use sign; transfer kinds are excluded from all modes.
 * Ordered by total (income first / biggest spend first). */
export function flowSeries(
	txns: Txn[],
	start: string,
	end: string,
	bucket: Bucket,
	keyOf: (t: Txn) => string | null | undefined,
	mode: 'signed' | 'spending' | 'income' = 'signed'
): StackedSeries {
	const labels: string[] = [];
	const indexOf = new Map<string, number>();
	for (const d of dateRange(start, end)) {
		const label = bucketLabel(d, bucket);
		if (!indexOf.has(label)) {
			indexOf.set(label, labels.length);
			labels.push(label);
		}
	}
	const byKey = new Map<string, number[]>();
	for (const t of flowPieces(txns)) {
		if (!t.category || t.internal) continue;
		if (t.categoryKind === 'transfer') continue;
		// Unknown categories (and older callers without kinds) use sign. Known
		// kinds retain their reversals: a refund reduces spending, never income.
		const kind =
			!t.categoryKind || t.categoryKind === 'unknown'
				? t.amount < 0
					? 'spending'
					: 'income'
				: t.categoryKind;
		if (mode !== 'signed' && kind !== mode) continue;
		if (t.date < start || t.date > end) continue;
		const key = keyOf(t);
		if (!key) continue;
		const i = indexOf.get(bucketLabel(t.date, bucket))!;
		let data = byKey.get(key);
		if (!data) {
			data = new Array<number>(labels.length).fill(0);
			byKey.set(key, data);
		}
		const amount = mode === 'spending' ? -t.amount : t.amount;
		data[i] = Math.round((data[i] + amount) * 100) / 100;
	}
	const series = [...byKey]
		.map(([key, data]) => ({ key, data, total: data.reduce((a, b) => a + b, 0) }))
		.sort((a, b) => b.total - a.total)
		.map(({ key, data }) => ({ key, data }));
	return { dates: labels, series };
}

export function flowsByCategory(
	txns: Txn[],
	start: string,
	end: string,
	bucket: Bucket
): StackedSeries {
	return flowSeries(txns, start, end, bucket, (t) => t.category);
}

/** Complete visible totals for annotations; an unavailable member is never zero. */
function completeTotals(s: StackedSeries): (number | null)[] {
	return s.dates.map((_, i) =>
		!s.series.length || s.series.some((row) => row.data[i] == null)
			? null
			: s.series.reduce((sum, row) => sum + row.data[i]!, 0)
	);
}

export function averageValue(s: StackedSeries): number | null {
	const totals = completeTotals(s);
	return !totals.length || totals.some((v) => v === null)
		? null
		: totals.reduce<number>((sum, v) => sum + v!, 0) / totals.length;
}

/** Daily history precedes the visible window. Flow means use the selected bucket's day count. */
export function rollingAverage(
	daily: StackedSeries,
	labels: string[],
	bucket: Bucket,
	start: string,
	end: string,
	scaleFlows = false
): (number | null)[] {
	const complete = completeTotals(daily);
	const totals = new Map(daily.dates.map((d, i) => [d, complete[i]]));
	const samples = new Map<string, string[]>();
	for (const d of daily.dates)
		if (d >= start && d <= end) {
			const label = bucketLabel(d, bucket);
			samples.set(label, [...(samples.get(label) ?? []), d]);
		}
	return labels.map((label) => {
		const days = samples.get(label);
		const last = days?.at(-1);
		if (!last || !daily.series.length) return null;
		const from = addDays(last, -13);
		const window = dateRange(from < daily.dates[0] ? daily.dates[0] : from, last);
		if (!window.length || window.some((d) => totals.get(d) == null)) return null;
		const mean = window.reduce((sum, d) => sum + totals.get(d)!, 0) / window.length;
		return mean * (scaleFlows ? days!.length : 1);
	});
}
