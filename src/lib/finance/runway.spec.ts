import { expect, it } from 'vitest';
import { runwayBaseline, runwayMonths, parseRunwayPreset, runwayMonthlyCost } from './runway';
import type { Category, Txn } from './types';

const category = (id: string, name: string, parentId?: string): Category => ({
	id,
	name,
	parentId,
	kind: 'spending',
	icon: 'tabler:coin',
	sort: 1
});
const categories = [
	category('food', 'Food'),
	category('market', 'Market', 'food'),
	category('insurance', 'Coverage'),
	category('other', 'Other')
];
const purchase = (date: string, amount: number, category = 'Market'): Txn => ({
	account_id: 'example',
	date,
	amount,
	category,
	categoryKind: 'spending'
});
const rows: Txn[] = [
	purchase('2025-10-31', -10000),
	{
		...purchase('2025-11-01', -100),
		shares: [{ amount: -30, category: 'Market', categoryKind: 'spending' }]
	},
	purchase('2025-11-20', 10),
	purchase('2025-12-10', -30, 'Coverage'),
	{ ...purchase('2025-12-10', -18, 'Coverage'), benefitPaid: true },
	{ ...purchase('2026-01-31', -15), fundedBy: 'points' },
	purchase('2026-02-01', -20000),
	{ ...purchase('2026-01-15', -100), excluded: true }
];

it('uses three full calendar months, owned purchases and refunds without double counting selected descendants', () => {
	expect(
		runwayBaseline(rows, categories, ['food', 'market', 'insurance'], 'insurance', '2026-02-10')
	).toEqual({
		start: '2025-11-01',
		end: '2026-01-31',
		ledgerPerMonth: 50 / 3,
		replacementPerMonth: 83 / 3,
		ledgerInsurancePerMonth: 10,
		replacementInsurancePerMonth: 16,
		missingMonths: []
	});
});

it('distinguishes a month without spending evidence from a recorded month with no selected expenses', () => {
	const data = [purchase('2026-01-02', -3, 'Other'), purchase('2026-02-01', -8)];
	expect(runwayBaseline(data, categories, ['food'], 'insurance', '2026-02-02')).toMatchObject({
		ledgerPerMonth: 0,
		missingMonths: ['2025-11', '2025-12']
	});
	expect(runwayBaseline(data, categories, ['missing'], 'insurance', '2026-02-02')).toBeNull();
	expect(runwayBaseline(data, categories, [], 'insurance', '2026-02-02')).toBeNull();
});

it('applies reserves once and returns unknown for unavailable funds or nonpositive monthly costs', () => {
	expect(runwayMonths(900, 300, 100)).toBe(6);
	expect(runwayMonths(900, 300, 100, 400)).toBe(10);
	expect(runwayMonths(900.001, 300, 100, 400.009)).toBeNull();
	expect(runwayMonths(100, 300, 100)).toBe(0);
	expect(runwayMonths(undefined, undefined, 100)).toBeNull();
	expect(runwayMonths(100, undefined, 0)).toBeNull();
});

it('validates dated cash and additional taxable funds without assuming missing funds are zero', () => {
	const config = {
		categoryIds: ['food'],
		insuranceCategoryId: 'insurance',
		cash: 300,
		taxable: 100,
		balanceDate: '2026-02-02'
	};
	expect(parseRunwayPreset(config)).toEqual(config);
	expect(parseRunwayPreset({ categoryIds: ['food'] })).toEqual({ categoryIds: ['food'] });
	for (const invalid of [
		{ ...config, balanceDate: undefined },
		{ ...config, cash: -1 },
		{ ...config, taxable: 1.001 },
		{ ...config, categoryIds: ['food', 'food'] },
		{ ...config, hideAmounts: true }
	])
		expect(parseRunwayPreset(invalid)).toBeNull();
});

it('replaces historical insurance and adds future rent without treating an explicit zero as missing', () => {
	expect(runwayMonthlyCost(350, 50, 125, undefined)).toBe(475);
	expect(runwayMonthlyCost(350, 50, 125, 80)).toBe(505);
	expect(runwayMonthlyCost(350, 50, undefined, 0)).toBe(300);
	expect(runwayMonthlyCost(350, 50, 0, -1)).toBeNull();
});
