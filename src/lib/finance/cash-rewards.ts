import { isDate } from './presets';
import { sumRewardAmounts } from './reward-periods';
import type { Rewards } from './rewards';
import { bucketLabel, dateRange, type Bucket, type StackedSeries } from './series';

type Program = Rewards['programs'][number];
type Component = Program['components'][number];
type Event = Component['events'][number];

export interface CashRewardEntry {
	componentId: string;
	kind: 'regular' | 'bonus';
	date: string;
	amount: number;
}

export function cashRewardRate(
	program: Pick<Program, 'account_id' | 'provider' | 'label'>,
	component: Pick<Component, 'role' | 'unit' | 'currency'>
): number | null {
	if (!program.account_id) return null;
	if (component.role === 'cash_reward' && component.currency === 'USD') return 1;
	// The issuer values Travel Rewards points at one cent toward eligible travel or dining.
	if (
		program.provider === 'Bank of America' &&
		/^(?:bofa |bank of america )?travel rewards$/i.test(program.label.trim()) &&
		component.role === 'redeemable' &&
		component.unit === 'points' &&
		component.currency === null
	)
		return 0.01;
	return null;
}

export function datedCashRewards(
	componentId: string,
	rate: number,
	event: Pick<Event, 'units_delta' | 'event_date' | 'posted_date' | 'details'>,
	purchaseDate?: string
): CashRewardEntry[] {
	if (event.units_delta === null) return [];
	const total = Number(event.units_delta);
	if (!Number.isFinite(total) || total < 0) return [];
	const parts = event.details?.base_bonus ?? [];
	const bonusParts = parts.filter((part) => part.kind === 'bonus');
	const split =
		parts.length > 0 &&
		parts.every((part) => part.units !== null && Number(part.units) >= 0) &&
		Number(sumRewardAmounts(parts.map((part) => part.units!))) === total;
	const bonus = split ? Number(sumRewardAmounts(bonusParts.map((part) => part.units!))) : 0;
	const awardDate = event.posted_date ?? event.event_date;
	const entries: CashRewardEntry[] = [];
	if (purchaseDate && (bonus < total || total === 0))
		entries.push({
			componentId,
			kind: 'regular',
			amount: (total - bonus) * rate,
			date: purchaseDate
		});
	// Purchase-less events need an explicitly itemized award. A statement total is excluded upstream.
	if (awardDate && bonus > 0 && (purchaseDate || bonus === total))
		entries.push({ componentId, kind: 'bonus', amount: bonus * rate, date: awardDate });
	return entries;
}

export function cashRewardSeries(
	entries: CashRewardEntry[],
	componentIds: string[],
	start: string,
	end: string,
	bucket: Bucket
): StackedSeries {
	const dates = [...new Set(dateRange(start, end).map((date) => bucketLabel(date, bucket)))];
	const index = new Map(dates.map((date, i) => [date, i]));
	const selected = new Set(componentIds);
	const regular = dates.map((): number | null => null);
	const bonus = dates.map((): number | null => null);
	for (const entry of entries) {
		if (
			!selected.has(entry.componentId) ||
			!isDate(entry.date) ||
			entry.date < start ||
			entry.date > end
		)
			continue;
		const i = index.get(bucketLabel(entry.date, bucket));
		if (i === undefined) continue;
		const values = entry.kind === 'bonus' ? bonus : regular;
		values[i] = (values[i] ?? 0) + entry.amount;
	}
	return {
		dates,
		series: [
			{ key: 'regular', data: regular },
			{ key: 'bonus', data: bonus }
		]
	};
}
