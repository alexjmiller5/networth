import { bucketLabel, dateRange, type Bucket, type StackedSeries } from './series';
import type { Txn } from './types';

export interface PurchaseCashback {
	source: string;
	sourceId: string;
	componentId: string;
	date: string;
	amount: number;
}

interface BarPurchase {
	label: string;
	cashback: number;
	rate: number;
}

export type CashbackBars = Map<string, Map<string, BarPurchase[]>>;

const transactionKey = (source: string, id: string) => `${source}:${id}`;
const txnKey = (txn: Txn) =>
	txn.source && txn.source_id ? transactionKey(txn.source, txn.source_id) : '';

/** Apply recorded rates to the owned purchase amounts that survived the chart filters. */
export function cashbackBars(
	pieces: Txn[],
	ledger: Txn[],
	observations: PurchaseCashback[],
	{
		start,
		end,
		bucket,
		keyOf
	}: {
		start: string;
		end: string;
		bucket: Bucket;
		keyOf: (txn: Txn) => string | null | undefined;
	}
): CashbackBars {
	const recorded = new Map<string, number>();
	for (const observation of observations) {
		const key = transactionKey(observation.source, observation.sourceId);
		recorded.set(key, (recorded.get(key) ?? 0) + observation.amount);
	}
	const purchases = new Map(
		ledger.filter((t) => recorded.has(txnKey(t))).map((t) => [txnKey(t), t])
	);
	const groups = new Map<string, Map<string, Map<string, BarPurchase>>>();
	for (const piece of pieces) {
		if (
			piece.amount >= 0 ||
			!piece.category ||
			piece.date < start ||
			piece.date > end ||
			piece.categoryKind === 'transfer' ||
			piece.categoryKind === 'income'
		)
			continue;
		const id = txnKey(piece);
		const original = purchases.get(id);
		if (!original || original.amount >= 0) continue;
		const series = keyOf(piece);
		if (!series) continue;
		const rate = recorded.get(id)! / -original.amount;
		const date = bucketLabel(piece.date, bucket);
		const buckets = groups.get(series) ?? new Map();
		const bar = buckets.get(date) ?? new Map();
		const previous = bar.get(id);
		bar.set(id, {
			label: original.name || original.payee || 'Purchase',
			cashback: (previous?.cashback ?? 0) + rate * -piece.amount,
			rate
		});
		buckets.set(date, bar);
		groups.set(series, buckets);
	}
	return new Map(
		[...groups].map(([series, buckets]) => [
			series,
			new Map([...buckets].map(([date, bar]) => [date, [...bar.values()]]))
		])
	);
}

export function cashbackShare(cashback: number, bar: number): number {
	return bar === 0 ? 0 : Math.min(1, cashback / Math.abs(bar));
}

export function purchaseCashbackSeries(
	purchases: PurchaseCashback[],
	componentId: string,
	start: string,
	end: string,
	bucket: Bucket
): StackedSeries {
	const dates = [...new Set(dateRange(start, end).map((date) => bucketLabel(date, bucket)))];
	const totals = new Map<string, number>();
	for (const purchase of purchases) {
		if (
			purchase.componentId !== componentId ||
			!purchase.date ||
			purchase.date < start ||
			purchase.date > end
		)
			continue;
		const day = bucketLabel(purchase.date, bucket);
		totals.set(day, (totals.get(day) ?? 0) + purchase.amount);
	}
	return {
		dates,
		series: [{ key: 'cashback', data: dates.map((date) => totals.get(date) ?? null) }]
	};
}
