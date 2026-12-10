import { describe, expect, it } from 'vitest';
import { cashbackBars, cashbackShare, purchaseCashbackSeries } from './cashback';
import { flowPieces } from './series';
import type { Txn } from './types';

const purchase: Txn = {
	source: 'bank',
	source_id: 'purchase',
	name: 'Example store',
	account_id: 'card',
	date: '2030-01-08',
	amount: -100,
	category: 'Travel',
	categoryKind: 'spending',
	shares: [{ amount: -50, category: 'Travel', categoryKind: 'spending', principal: -10 }]
};
const observations = [
	{ source: 'bank', sourceId: 'purchase', componentId: 'cash', date: '2030-01-08', amount: 3 }
];

describe('purchase cashback bars', () => {
	it('uses the original purchase rate and applies it only to the plotted share of spend', () => {
		const bars = cashbackBars(flowPieces([purchase]), [purchase], observations, {
			start: '2030-01-01',
			end: '2030-01-15',
			bucket: 'week',
			keyOf: (t) => t.category
		});
		expect(bars.get('Travel')?.get('2030-01-07')).toEqual([
			{ label: 'Example store', cashback: 1.2, rate: 0.03 }
		]);
	});

	it('omits unknown cashback and purchases outside the visible date range', () => {
		const bars = cashbackBars(flowPieces([purchase]), [purchase], [], {
			start: '2030-01-01',
			end: '2030-01-02',
			bucket: 'week',
			keyOf: (t) => t.category
		});
		expect(bars.size).toBe(0);
	});

	it('clips the geometry when refunds make a spending bar smaller than its cashback', () => {
		expect(cashbackShare(3, -50)).toBe(0.06);
		expect(cashbackShare(3, -2)).toBe(1);
		expect(cashbackShare(3, 0)).toBe(0);
	});
});

it('reconstructs reward bars from the original purchase day, cash component and amount', () => {
	const recorded = [
		{ ...observations[0], componentId: 'cash', date: '2030-01-08' },
		{ ...observations[0], sourceId: 'second', componentId: 'cash', amount: 4, date: '2030-01-10' },
		{ ...observations[0], sourceId: 'third', componentId: 'other', amount: 10, date: '2030-01-10' }
	];
	expect(purchaseCashbackSeries(recorded, 'cash', '2030-01-07', '2030-01-14', 'week')).toEqual({
		dates: ['2030-01-07', '2030-01-14'],
		series: [{ key: 'cashback', data: [7, null] }]
	});
});
