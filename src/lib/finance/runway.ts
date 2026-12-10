import { categoryTree, isCategoryId, lineage } from './categoryTree';
import { addDays, isDate } from './presets';
import { flowPieces } from './series';
import type { Category, Txn } from './types';

export interface RunwayPreset {
	categoryIds: string[];
	insuranceCategoryId?: string;
	/** Available cash and additional taxable holdings are disjoint dollar amounts. */
	cash?: number;
	taxable?: number;
	balanceDate?: string;
}

function isMoney(value: unknown): value is number {
	if (typeof value !== 'number' || value < 0) return false;
	const cents = Math.round(value * 100);
	return Number.isSafeInteger(cents) && Math.abs(value * 100 - cents) < 0.000001;
}

export function parseRunwayPreset(value: unknown): RunwayPreset | null {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const data = value as RunwayPreset;
	if (
		Object.keys(data).some(
			(key) =>
				!['categoryIds', 'insuranceCategoryId', 'cash', 'taxable', 'balanceDate'].includes(key)
		) ||
		!Array.isArray(data.categoryIds) ||
		!data.categoryIds.length ||
		data.categoryIds.length > 100 ||
		!data.categoryIds.every(isCategoryId) ||
		new Set(data.categoryIds).size !== data.categoryIds.length ||
		(data.insuranceCategoryId !== undefined && !isCategoryId(data.insuranceCategoryId)) ||
		(data.cash !== undefined && !isMoney(data.cash)) ||
		(data.taxable !== undefined && !isMoney(data.taxable)) ||
		(data.balanceDate !== undefined && !isDate(data.balanceDate)) ||
		((data.cash !== undefined || data.taxable !== undefined) && data.balanceDate === undefined)
	)
		return null;
	return data;
}

export function runwayBaseline(
	txns: Txn[],
	categories: Category[],
	categoryIds: string[],
	insuranceCategoryId: string | undefined,
	asOf: string
) {
	if (!isDate(asOf)) return null;
	const tree = categoryTree(categories);
	if (!categoryIds.length || categoryIds.some((id) => tree.byId.get(id)?.kind !== 'spending'))
		return null;
	if (insuranceCategoryId && tree.byId.get(insuranceCategoryId)?.kind !== 'spending') return null;

	const [year, month] = asOf.split('-').map(Number);
	const startOfMonth = (offset: number) =>
		new Date(Date.UTC(year, month - 1 + offset, 1)).toISOString().slice(0, 10);
	const start = startOfMonth(-3);
	const end = addDays(startOfMonth(0), -1);
	const observed = new Set<string>();
	const selected = new Set(categoryIds);
	const ancestry = new Map(
		categories.map((category) => [
			category.name,
			lineage(tree, category.id).map((ancestor) => ancestor.id)
		])
	);
	let ledger = 0;
	let replacement = 0;
	let ledgerInsurance = 0;
	let replacementInsurance = 0;

	for (const piece of flowPieces(txns)) {
		if (piece.date < start || piece.date > end || piece.categoryKind !== 'spending') continue;
		observed.add(piece.date.slice(0, 7));
		const ancestors = ancestry.get(piece.category ?? '');
		if (!ancestors?.some((id) => selected.has(id))) continue;
		const cents = -Math.round(piece.amount * 100);
		const insurance = insuranceCategoryId && ancestors.includes(insuranceCategoryId);
		replacement += cents;
		if (insurance) replacementInsurance += cents;
		if (!piece.benefitPaid && !piece.fundedBy) {
			ledger += cents;
			if (insurance) ledgerInsurance += cents;
		}
	}

	return {
		start,
		end,
		ledgerPerMonth: ledger / 300,
		replacementPerMonth: replacement / 300,
		ledgerInsurancePerMonth: ledgerInsurance / 300,
		replacementInsurancePerMonth: replacementInsurance / 300,
		missingMonths: [-3, -2, -1]
			.map((offset) => startOfMonth(offset).slice(0, 7))
			.filter((month) => !observed.has(month))
	};
}

export function runwayMonthlyCost(
	historical: number,
	historicalInsurance: number,
	rent: number | undefined,
	insurance: number | undefined
): number | null {
	if ((rent !== undefined && !isMoney(rent)) || (insurance !== undefined && !isMoney(insurance)))
		return null;
	return historical + (rent ?? 0) + (insurance === undefined ? 0 : insurance - historicalInsurance);
}

export function runwayMonths(
	funds: number | undefined,
	reserve: number | undefined,
	monthlyCost: number,
	additionalFunds = 0
): number | null {
	if (
		!isMoney(funds) ||
		!isMoney(additionalFunds) ||
		(reserve !== undefined && !isMoney(reserve)) ||
		monthlyCost <= 0 ||
		!Number.isFinite(monthlyCost)
	)
		return null;
	return Math.max(0, funds + additionalFunds - (reserve ?? 0)) / monthlyCost;
}
