import { describe, expect, it } from 'vitest';
import { statementReturn, type Rewards } from './rewards';
import type { PeriodEarning } from './reward-periods';

const period = (id: string, start: string, endExclusive: string, earned: string, spend: string) =>
	({
		id,
		start,
		endExclusive,
		closing: start,
		earned,
		spend,
		rate: '0.01',
		reason: null,
		parts: { base: null, bonus: null, other: null }
	}) satisfies PeriodEarning;

function program(
	account_id: string,
	periods: PeriodEarning[],
	value: string | null = null
): Rewards['programs'][number] {
	const component = {
		role: value ? 'redeemable' : 'cash_reward',
		currency: value ? null : 'USD',
		statements: { currency: 'USD', status: 'available', periods }
	};
	return {
		account_id,
		value: value ? { value_per_unit: value, revision: 1 } : null,
		components: [component]
	} as Rewards['programs'][number];
}

describe('statement return headline', () => {
	it('weights by matched purchases and drops cut-off periods and unselected cards', () => {
		const data = [
			program('a', [
				period('cut', '2030-01-01', '2030-01-11', '20', '100'),
				period('a1', '2030-01-11', '2030-01-21', '5', '100'),
				period('a2', '2030-01-21', '2030-02-01', '15', '900')
			]),
			program('b', [period('b1', '2030-01-11', '2030-02-01', '50', '50')])
		];
		expect(statementReturn(data, ['a', 'missing'], '2030-01-10', '2030-01-31')).toMatchObject({
			earned: '20',
			spend: '1000',
			rate: '0.02',
			estimated: false,
			cards: 1,
			periods: 2,
			covered: [
				{ accountId: 'a', start: '2030-01-11', end: '2030-01-20' },
				{ accountId: 'a', start: '2030-01-21', end: '2030-01-31' }
			]
		});
	});

	it('drops overlapping statements on one card and keeps configured point estimates explicit', () => {
		const data = [
			program('a', [
				period('a1', '2030-01-10', '2030-01-20', '4', '80'),
				period('a2', '2030-01-18', '2030-01-22', '5', '100')
			]),
			program('b', [period('b1', '2030-01-15', '2030-01-23', '450', '100')], '0.01')
		];
		expect(statementReturn(data, ['a', 'b'], '2030-01-10', '2030-01-31')).toMatchObject({
			earned: '4.5',
			spend: '100',
			rate: '0.045',
			estimated: true,
			cards: 1,
			periods: 1
		});
		expect(statementReturn(data, ['a'], '2030-01-10', '2030-01-31')).toBeNull();
	});
});

it('uses the purchase denominator only for whole statements whose bonus treatment is supported', () => {
	const statements = [
		{ ...period('known', '2030-01-01', '2030-02-01', '50', '100'), purchaseEarned: '5' },
		{
			...period('no-purchase-earned', '2030-02-01', '2030-03-01', '30', '100'),
			purchaseEarned: '0'
		},
		{ ...period('ambiguous', '2030-03-01', '2030-04-01', '20', '800'), purchaseEarned: null },
		period('cached', '2030-04-01', '2030-05-01', '10', '200')
	];
	const data = [program('a', statements)];
	expect(statementReturn(data, ['a'], '2030-01-01', '2030-04-30', 'purchase')).toMatchObject({
		earned: '5',
		spend: '200',
		rate: '0.025',
		periods: 2
	});
	expect(statementReturn(data, ['a'], '2030-01-01', '2030-04-30')).toMatchObject({
		earned: '110',
		spend: '1200',
		periods: 4
	});
	expect(statementReturn(data, ['a'], '2030-03-01', '2030-04-30', 'purchase')).toBeNull();
});
