import { expect, it } from 'vitest';
import { parseTaxLens, taxRole, taxYears } from './tax';
import { categoryTree } from './categoryTree';
import type { Category } from './types';

const category = (id: string, kind: Category['kind'], parentId?: string): Category => ({
	id,
	name: id.toUpperCase(),
	kind,
	icon: 'tabler:tag',
	sort: 0,
	...(parentId ? { parentId } : {})
});
const categories = [
	category('work', 'income'),
	category('work-pay', 'income', 'work'),
	category('work-match', 'income', 'work'),
	category('gift', 'income'),
	category('levy', 'spending'),
	category('levy-withheld', 'spending', 'levy'),
	category('levy-back', 'income'),
	category('food', 'spending')
];
const lens = {
	incomeIds: ['work'],
	taxIds: ['levy'],
	refundIds: ['levy-back'],
	excludeIds: ['work-match']
};

it('accepts only complete, well-formed tax definitions', () => {
	expect(parseTaxLens(lens)).toEqual(lens);
	expect(parseTaxLens({ incomeIds: ['work'], taxIds: ['levy'] })).toEqual({
		incomeIds: ['work'],
		taxIds: ['levy'],
		refundIds: [],
		excludeIds: []
	});
	for (const bad of [
		null,
		[],
		{ incomeIds: [], taxIds: ['levy'] },
		{ incomeIds: ['work'], taxIds: [] },
		{ incomeIds: ['Not An Id'], taxIds: ['levy'] },
		{ incomeIds: 'work', taxIds: ['levy'] }
	])
		expect(parseTaxLens(bad)).toBeNull();
});

it('gives a category the role of its nearest listed ancestor', () => {
	const tree = categoryTree(categories);
	const role = (name?: string) => taxRole(tree, lens, name);
	expect(role('WORK')).toBe('income');
	expect(role('WORK-PAY')).toBe('income');
	expect(role('WORK-MATCH')).toBeUndefined();
	expect(role('LEVY-WITHHELD')).toBe('tax');
	expect(role('LEVY-BACK')).toBe('refund');
	expect(role('GIFT')).toBeUndefined();
	expect(role('missing')).toBeUndefined();
	expect(role(undefined)).toBeUndefined();
});

it('reports each year taxes less refunds over taxable income, unavailable without income or taxes', () => {
	const row = (date: string, amount: number, name: string) => ({
		account_id: 'a',
		date,
		amount,
		category: name
	});
	const rows = [
		row('2025-03-01', 1000, 'WORK-PAY'),
		row('2025-03-01', 500, 'WORK-MATCH'),
		row('2025-03-01', 900, 'GIFT'),
		row('2025-03-01', -250, 'LEVY-WITHHELD'),
		row('2025-06-01', -50, 'LEVY'),
		row('2025-06-01', -80, 'FOOD'),
		row('2026-02-01', 100, 'LEVY-BACK'),
		row('2026-02-01', -20, 'LEVY'),
		row('2027-01-01', 400, 'WORK')
	];
	// Income with only a refund recorded has no rate: nothing says what was withheld.
	expect(
		taxYears(
			[row('2024-01-01', 500, 'WORK'), row('2024-02-01', 40, 'LEVY-BACK')],
			categories,
			lens,
			'2024-01-01',
			'2024-12-31'
		)[0].rate
	).toBeNull();
	expect(taxYears(rows, categories, lens, '2025-01-01', '2026-12-31')).toEqual([
		{ year: '2025', income: 1000, taxes: 300, refunds: 0, rate: 0.3 },
		{ year: '2026', income: 0, taxes: 20, refunds: 100, rate: null }
	]);
});
