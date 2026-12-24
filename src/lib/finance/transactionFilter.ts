import type { Account, Txn } from './types';

export const TRANSACTION_FIELDS = {
	account: 'Account',
	bank: 'Bank',
	name: 'Description',
	payee: 'Payee',
	merchant: 'Merchant',
	platform: 'Ordering platform',
	fulfillment: 'Fulfillment',
	memo: 'Memo',
	bank_category: 'Bank category',
	origin: 'Share origin',
	counterparty: 'Counterparty ID',
	note: 'Note',
	group: 'Expense group',
	reviewed_at: 'Ledger review confirmed at',
	source: 'Source',
	source_id: 'Source record',
	account_id: 'Account ID',
	category: 'Category',
	categoryKind: 'Category kind',
	status: 'Status',
	date: 'Activity date',
	posted_date: 'Posted date',
	scraped_at: 'Captured at',
	amount: 'Signed owned amount',
	qty: 'Ledger quantity',
	ticker: 'Ticker',
	pps: 'Price per share',
	rewards: 'Rewards',
	points: 'Points',
	fundedBy: 'Funded by'
} as const;
export const FILTER_OPERATORS = {
	any: 'Is',
	none: 'Is not',
	contains: 'Contains',
	equals: 'Equals',
	min: 'At least',
	max: 'At most',
	missing: 'Is empty',
	present: 'Is not empty'
} as const;
export interface TransactionFilter {
	field: keyof typeof TRANSACTION_FIELDS;
	operator: keyof typeof FILTER_OPERATORS;
	value: string;
	/** Picked values for is any of / is none of. */
	values?: string[];
}
/** Notion-style rule list: rules and nested groups joined by one And/Or. */
export interface FilterGroup {
	join: 'and' | 'or';
	rules: (TransactionFilter | FilterGroup)[];
}
export const isGroup = (r: TransactionFilter | FilterGroup): r is FilterGroup => 'rules' in r;
/** Fields whose values are picked from a list rather than typed. */
export const LIST_FIELDS = [
	'account',
	'bank',
	'merchant',
	'category',
	'platform',
	'fulfillment',
	'bank_category',
	'source',
	'status',
	'group',
	'categoryKind',
	'payee'
] as const;
export type FilterContext = {
	accounts?: Map<string, Account>;
	/** Root-first names from a category's top-level ancestor down to itself. */
	categoryLineage?: (name: string) => string[];
};
export function fieldValue(
	row: Txn,
	field: TransactionFilter['field'],
	ctx: FilterContext = {}
): unknown {
	if (field === 'account')
		return row.standalone ? undefined : ctx.accounts?.get(row.account_id ?? '')?.name;
	if (field === 'bank')
		return row.standalone ? undefined : ctx.accounts?.get(row.account_id ?? '')?.bank;
	return row[field as keyof Txn];
}
/** A rule that constrains nothing (no value yet) is left out of its group's join. */
export function ruleActive(r: TransactionFilter | FilterGroup): boolean {
	if (isGroup(r)) return r.rules.some(ruleActive);
	if (r.operator === 'missing' || r.operator === 'present') return true;
	if (r.operator === 'any' || r.operator === 'none') return !!r.values?.length;
	return !!r.value.trim();
}
export function matchesGroup(row: Txn, group: FilterGroup, ctx: FilterContext = {}): boolean {
	const live = group.rules.filter(ruleActive);
	if (!live.length) return true;
	const one = (r: TransactionFilter | FilterGroup) =>
		isGroup(r) ? matchesGroup(row, r, ctx) : matchesTransaction(row, r, ctx);
	return group.join === 'or' ? live.some(one) : live.every(one);
}
export function matchesTransaction(
	row: Txn,
	filter: TransactionFilter,
	ctx: FilterContext = {}
): boolean {
	const value = fieldValue(row, filter.field, ctx);
	const missing = value == null || value === '';
	if (filter.operator === 'missing') return missing;
	if (filter.operator === 'present') return !missing;
	if (filter.operator === 'any' || filter.operator === 'none') {
		if (!filter.values?.length) return true;
		// A category rule takes the rows of its subcategories too.
		const names =
			filter.field === 'category' && !missing && ctx.categoryLineage
				? ctx.categoryLineage(String(value))
				: [missing ? '' : String(value)];
		const hit = names.some((n) => filter.values!.includes(n));
		return filter.operator === 'any' ? hit : !hit;
	}
	if (!filter.value.trim()) return true;
	if (missing) return false;
	if (filter.operator === 'min' || filter.operator === 'max') {
		const threshold = Number(filter.value);
		return (
			typeof value === 'number' &&
			Number.isFinite(threshold) &&
			(filter.operator === 'min' ? value >= threshold : value <= threshold)
		);
	}
	if (filter.operator === 'equals' && typeof value === 'number')
		return Number.isFinite(Number(filter.value)) && value === Number(filter.value);
	const actual = String(value).toLocaleLowerCase();
	const wanted = filter.value.toLocaleLowerCase();
	return filter.operator === 'equals' ? actual === wanted : actual.includes(wanted);
}
