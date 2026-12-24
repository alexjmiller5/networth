// The tax lens: taxable income beside taxes paid or withheld. Which categories play which
// role is the owner's definition (a saved view carries it), never this repository's.
import { categoryTree, isCategoryId, lineage, type CategoryTree } from './categoryTree';
import { flowPieces } from './series';
import type { Category, Txn } from './types';

/** Catalog ids per role. An id covers its subtree; the nearest listed ancestor decides. */
export interface TaxLens {
	incomeIds: string[];
	taxIds: string[];
	refundIds: string[];
	excludeIds: string[];
}
export type TaxRole = 'income' | 'tax' | 'refund';

export function parseTaxLens(value: unknown): TaxLens | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const ids = (v: unknown) =>
		v === undefined ? [] : Array.isArray(v) && v.length <= 100 && v.every(isCategoryId) ? v : null;
	const data = value as Record<string, unknown>;
	const [incomeIds, taxIds, refundIds, excludeIds] = [
		ids(data.incomeIds),
		ids(data.taxIds),
		ids(data.refundIds),
		ids(data.excludeIds)
	];
	if (!incomeIds?.length || !taxIds?.length || !refundIds || !excludeIds) return null;
	return { incomeIds, taxIds, refundIds, excludeIds };
}

export function taxRole(tree: CategoryTree, lens: TaxLens, name?: string): TaxRole | undefined {
	const category = tree.byName.get(name ?? '');
	for (const { id } of category ? lineage(tree, category.id).reverse() : []) {
		if (lens.excludeIds.includes(id)) return undefined;
		if (lens.taxIds.includes(id)) return 'tax';
		if (lens.refundIds.includes(id)) return 'refund';
		if (lens.incomeIds.includes(id)) return 'income';
	}
	return undefined;
}

/** Cash basis by calendar year of the selected dates: a refund counts in the year it arrives.
 * The rate is unavailable, never zero or negative, without taxable income or recorded taxes. */
export function taxYears(
	txns: Txn[],
	categories: Category[],
	lens: TaxLens,
	start: string,
	end: string
) {
	const tree = categoryTree(categories);
	const years = new Map<string, { income: number; taxes: number; refunds: number }>();
	for (const t of flowPieces(txns)) {
		const role = taxRole(tree, lens, t.category);
		if (!role || t.date < start || t.date > end) continue;
		const year = t.date.slice(0, 4);
		const y = years.get(year) ?? { income: 0, taxes: 0, refunds: 0 };
		years.set(year, y);
		if (role === 'income') y.income += t.amount;
		else if (role === 'tax') y.taxes -= t.amount;
		else y.refunds += t.amount;
	}
	const cents = (v: number) => Math.round(v * 100) / 100;
	return [...years]
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([year, y]) => ({
			year,
			income: cents(y.income),
			taxes: cents(y.taxes),
			refunds: cents(y.refunds),
			rate:
				y.income > 0 && y.taxes > 0
					? Math.round(((y.taxes - y.refunds) / y.income) * 10000) / 10000
					: null
		}));
}
