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
const NUMERIC_FIELDS = ['amount', 'qty', 'pps', 'rewards', 'points'];
const DATE_FIELDS = ['date', 'posted_date', 'scraped_at', 'reviewed_at'];
const isDate = (f: string) => DATE_FIELDS.includes(f);
export type FieldKind = 'list' | 'number' | 'date' | 'text';
export const fieldKind = (f: TransactionFilter['field']): FieldKind =>
	(LIST_FIELDS as readonly string[]).includes(f)
		? 'list'
		: NUMERIC_FIELDS.includes(f)
			? 'number'
			: isDate(f)
				? 'date'
				: 'text';
const KIND_OPERATORS: Record<FieldKind, TransactionFilter['operator'][]> = {
	list: ['any', 'none', 'contains', 'missing', 'present'],
	number: ['equals', 'min', 'max', 'missing', 'present'],
	date: ['equals', 'min', 'max', 'missing', 'present'],
	text: ['contains', 'equals', 'missing', 'present']
};
export const operatorsFor = (f: TransactionFilter['field']) => KIND_OPERATORS[fieldKind(f)];
/** Operator wording for a field: dates read as days, not thresholds. */
export const operatorLabel = (f: TransactionFilter['field'], op: TransactionFilter['operator']) =>
	(isDate(f) && { equals: 'Is', min: 'On or after', max: 'On or before' }[op as string]) ||
	FILTER_OPERATORS[op];
/** Which value control a rule takes; a saved operator outside its field's list keeps a text box. */
export function valueKind(r: TransactionFilter): 'none' | 'list' | 'number' | 'date' | 'text' {
	if (r.operator === 'missing' || r.operator === 'present') return 'none';
	if (r.operator === 'any' || r.operator === 'none') return 'list';
	const kind = fieldKind(r.field);
	return r.operator === 'contains' || kind === 'list' ? 'text' : kind;
}
export const freshRule = (field: TransactionFilter['field'] = 'category'): TransactionFilter => ({
	field,
	operator: operatorsFor(field)[0],
	value: '',
	values: []
});
/** The whole filter as one group: the single saved rule, when it constrains, leads the rules. */
export const rootGroup = (filter: TransactionFilter, rules: FilterGroup): FilterGroup => ({
	join: rules.join,
	rules: ruleActive(filter) ? [filter, ...rules.rules] : rules.rules
});
export const countRules = (g: FilterGroup): number =>
	g.rules.reduce((n, r) => n + (isGroup(r) ? countRules(r) : +ruleActive(r)), 0);
/** One plain-language line for the active rules; nested groups are parenthesized. */
export function describeGroup(g: FilterGroup, nested = false): string {
	const parts = g.rules.filter(ruleActive).map((r) => {
		if (isGroup(r)) return describeGroup(r, true);
		const op = operatorLabel(r.field, r.operator).toLocaleLowerCase();
		const value =
			r.operator === 'any' || r.operator === 'none'
				? r.values!.join(', ').replace(/, ([^,]*)$/, ' or $1')
				: r.value;
		return [TRANSACTION_FIELDS[r.field], op, valueKind(r) === 'none' ? '' : value]
			.filter(Boolean)
			.join(' ');
	});
	const text = parts.join(g.join === 'or' ? ' or ' : ' and ');
	return nested && parts.length > 1 ? `(${text})` : text;
}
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
	const day = isDate(filter.field) ? String(value).slice(0, 10) : null;
	if (filter.operator === 'min' || filter.operator === 'max') {
		if (day) return filter.operator === 'min' ? day >= filter.value : day <= filter.value;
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
	return filter.operator === 'equals'
		? actual === wanted || day === wanted
		: actual.includes(wanted);
}
