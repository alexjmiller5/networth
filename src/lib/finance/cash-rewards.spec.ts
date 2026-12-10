import { expect, it } from 'vitest';
import { cashRewardRate, cashRewardSeries, datedCashRewards } from './cash-rewards';

it('admits USD cashback and BofA travel-credit points, while keeping ordinary points separate', () => {
	const card = { account_id: 'card', provider: 'Bank of America', label: 'BofA Travel Rewards' };
	const points = { role: 'redeemable', unit: 'points', currency: null } as const;
	expect(cashRewardRate(card, points)).toBe(0.01);
	expect(cashRewardRate({ ...card, label: 'Different points program' }, points)).toBeNull();
	expect(cashRewardRate(card, { role: 'cash_reward', unit: 'USD', currency: 'USD' })).toBe(1);
});

it('plots regular rewards on the purchase date and named bonuses on their posting date', () => {
	const entries = datedCashRewards(
		'cash',
		1,
		{
			units_delta: '7',
			event_date: '2030-01-02',
			posted_date: '2030-01-04',
			details: {
				base_bonus: [
					{ kind: 'base', units: '4', native_label: null },
					{ kind: 'bonus', units: '3', native_label: 'Category bonus' }
				]
			}
		},
		'2030-01-01'
	);
	expect(entries).toEqual([
		{ componentId: 'cash', kind: 'regular', date: '2030-01-01', amount: 4 },
		{ componentId: 'cash', kind: 'bonus', date: '2030-01-04', amount: 3 }
	]);
});

it('stacks selected cash accounts and leaves unobserved dates unavailable', () => {
	expect(
		cashRewardSeries(
			[
				{ componentId: 'one', kind: 'regular', date: '2030-01-01', amount: 2 },
				{ componentId: 'two', kind: 'regular', date: '2030-01-01', amount: 3 },
				{ componentId: 'two', kind: 'bonus', date: '2030-01-02', amount: 7 },
				{ componentId: 'excluded', kind: 'regular', date: '2030-01-01', amount: 100 }
			],
			['one', 'two'],
			'2030-01-01',
			'2030-01-02',
			'day'
		)
	).toEqual({
		dates: ['2030-01-01', '2030-01-02'],
		series: [
			{ key: 'regular', data: [5, null] },
			{ key: 'bonus', data: [null, 7] }
		]
	});
});
