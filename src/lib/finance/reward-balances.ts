import type { Rewards } from './rewards';
import { bucketLabel, dateRange, type Bucket, type StackedSeries } from './series';

type Observation = { asOf: string; captured: boolean; amount: number };

export function rewardBalanceChart(
	rewards: Rewards | undefined,
	start: string,
	end: string,
	bucket: Bucket,
	centsPerPoint: number
) {
	const dates = [...new Set(dateRange(start, end).map((date) => bucketLabel(date, bucket)))];
	const units = (rewards?.programs ?? [])
		.flatMap((program) =>
			program.components
				.filter((component) =>
					component.currency === 'USD'
						? ['redeemable', 'cash_reward'].includes(component.role)
						: component.currency === null && component.role === 'redeemable'
				)
				.map((component) => ({ program, component }))
		)
		.sort((a, b) => a.component.id.localeCompare(b.component.id));
	const observations = new Map<string, Map<string, Observation>>();
	const series = units.map(({ component }) => {
		const byBucket = new Map<string, Observation>();
		for (const group of component.balanceHistory ?? component.balanceGroups) {
			const row = group.selected;
			if (!row || group.basis !== 'available' || row.period_start) continue;
			const sourceDate = row.source_date ?? row.source_as_of;
			const asOf = sourceDate ?? row.scraped_at;
			const date = asOf.slice(0, 10);
			if (date < start || date > end) continue;
			const label = bucketLabel(date, bucket);
			const prior = byBucket.get(label);
			const captured = sourceDate === null;
			if (
				!prior ||
				(prior.captured && !captured) ||
				(prior.captured === captured && asOf > prior.asOf)
			) {
				byBucket.set(label, { asOf, captured, amount: Number(row.exact_amount) });
			}
		}
		observations.set(component.id, byBucket);
		const scale = component.currency === 'USD' ? 1 : centsPerPoint / 100;
		return {
			key: component.id,
			data: dates.map((date) => {
				const observation = byBucket.get(date);
				return observation ? observation.amount * scale : null;
			})
		};
	});
	const data: StackedSeries = { dates, series };
	return { units, observations, data };
}
