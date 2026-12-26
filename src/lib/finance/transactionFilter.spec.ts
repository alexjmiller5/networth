import { expect, it } from 'vitest';
import {
	countRules,
	describeGroup,
	freshRule,
	matchesGroup,
	matchesTransaction,
	operatorsFor,
	rootGroup,
	valueKind,
	type FilterGroup,
	type TransactionFilter
} from './transactionFilter';
import type { Txn } from './types';
const row: Txn = {
	account_id: 'a',
	date: '2026-01-01',
	amount: -12.5,
	name: 'Synthetic shop',
	payee: 'Merchant',
	memo: 'Receipt',
	bank_category: 'Retail',
	note: 'Shared meal',
	group: 'story-1',
	reviewed_at: '2026-01-02T00:00:00.000Z',
	pps: 2.5
};
it('filters catalog text, exact identities, signed numbers and explicit missing values', () => {
	expect(matchesTransaction(row, { field: 'name', operator: 'contains', value: 'SHOP' })).toBe(
		true
	);
	expect(matchesTransaction(row, { field: 'group', operator: 'equals', value: 'story' })).toBe(
		false
	);
	expect(matchesTransaction(row, { field: 'group', operator: 'equals', value: 'story-1' })).toBe(
		true
	);
	expect(matchesTransaction(row, { field: 'amount', operator: 'min', value: '-13' })).toBe(true);
	expect(matchesTransaction(row, { field: 'amount', operator: 'max', value: '-13' })).toBe(false);
	expect(matchesTransaction(row, { field: 'amount', operator: 'min', value: 'bad' })).toBe(false);
	expect(matchesTransaction(row, { field: 'reviewed_at', operator: 'missing', value: '' })).toBe(
		false
	);
	expect(
		matchesTransaction(
			{ ...row, reviewed_at: undefined },
			{ field: 'reviewed_at', operator: 'missing', value: '' }
		)
	).toBe(true);
	expect(
		matchesTransaction({ ...row, amount: 0 }, { field: 'amount', operator: 'missing', value: '' })
	).toBe(false);
	expect(matchesTransaction(row, { field: 'name', operator: 'contains', value: '' })).toBe(true);
});

it('compares numeric equality by value and does not confuse unreviewed with uncategorized', () => {
	expect(matchesTransaction(row, { field: 'pps', operator: 'equals', value: '2.50' })).toBe(true);
	expect(
		matchesTransaction(
			{ ...row, category: 'Reviewed category', reviewed_at: undefined },
			{ field: 'reviewed_at', operator: 'missing', value: '' }
		)
	).toBe(true);
	expect(
		matchesTransaction(
			{ ...row, category: 'Reviewed category', reviewed_at: undefined },
			{ field: 'category', operator: 'missing', value: '' }
		)
	).toBe(false);
});

it('joins rules Notion-style: list operators, account/bank lookup, and/or groups, inactive rules ignored', async () => {
	const { matchesGroup } = await import('./transactionFilter');
	const accounts = new Map([
		['a', { id: 'a', bank: 'Bank One', name: 'Cash Card', type: 'credit' } as never],
		['b', { id: 'b', bank: 'Bank Two', name: 'Travel Card', type: 'credit' } as never]
	]);
	const ctx = { accounts };
	const cash: Txn = { ...row, account_id: 'a', category: 'Cashback', merchant: 'Shop A' };
	const travel: Txn = { ...row, account_id: 'b', category: 'Dining', merchant: undefined };
	const acct = (values: string[], operator: 'any' | 'none' = 'any') =>
		({ field: 'account', operator, value: '', values }) as const;
	const cat = (values: string[]) =>
		({ field: 'category', operator: 'any', value: '', values }) as const;
	const empty = { field: 'name', operator: 'contains', value: '' } as const;
	const and = { join: 'and' as const, rules: [acct(['Cash Card']), cat(['Cashback'])] };
	expect(matchesGroup(cash, and, ctx)).toBe(true);
	expect(matchesGroup(travel, and, ctx)).toBe(false);
	const or = { join: 'or' as const, rules: [empty, acct(['Cash Card']), cat(['Dining'])] };
	expect(matchesGroup(travel, or, ctx)).toBe(true);
	expect(matchesGroup({ ...travel, category: 'Rent' }, or, ctx)).toBe(false);
	expect(matchesGroup(travel, { join: 'and', rules: [acct(['Cash Card'], 'none')] }, ctx)).toBe(
		true
	);
	const bank: TransactionFilter = {
		field: 'bank',
		operator: 'any',
		value: '',
		values: ['Bank Two']
	};
	const nested = {
		join: 'and' as const,
		rules: [bank, { join: 'or' as const, rules: [cat(['Rent']), cat(['Dining'])] }]
	};
	expect(matchesGroup(travel, nested, ctx)).toBe(true);
	expect(matchesGroup(cash, nested, ctx)).toBe(false);
	// Missing merchant matches the empty value; a group with only blank rules passes everything.
	expect(
		matchesGroup(travel, {
			join: 'and',
			rules: [{ field: 'merchant', operator: 'any', value: '', values: [''] }]
		})
	).toBe(true);
	expect(matchesGroup(cash, { join: 'or', rules: [empty, acct([])] }, ctx)).toBe(true);
	// A category rule also matches rows filed under its subcategories.
	const lineage = { categoryLineage: (n: string) => (n === 'Dining' ? ['Food', 'Dining'] : [n]) };
	expect(matchesGroup(travel, { join: 'and', rules: [cat(['Food'])] }, lineage)).toBe(true);
	expect(matchesGroup(cash, { join: 'and', rules: [cat(['Food'])] }, lineage)).toBe(false);
	expect(
		matchesGroup(
			travel,
			{
				join: 'and',
				rules: [{ field: 'category', operator: 'none', value: '', values: ['Food'] }]
			},
			lineage
		)
	).toBe(false);
	expect(
		matchesGroup({ ...cash, standalone: true }, { join: 'and', rules: [acct(['Cash Card'])] }, ctx)
	).toBe(false);
});

it('expresses the named filter cases in one rule tree', () => {
	const accounts = new Map([
		['a', { id: 'a', bank: 'Bank One', name: 'Cash Card', type: 'credit' } as never],
		['b', { id: 'b', bank: 'Bank Two', name: 'Travel Card', type: 'credit' } as never]
	]);
	const ctx = { accounts };
	const txn = (account_id: string, category: string, merchant?: string): Txn => ({
		...row,
		account_id,
		category,
		merchant
	});
	const rule = (field: TransactionFilter['field'], operator: string, values: string[] = []) =>
		({ field, operator, value: '', values }) as TransactionFilter;
	const all = (...rules: FilterGroup['rules']): FilterGroup => ({ join: 'and', rules });
	const any = (...rules: FilterGroup['rules']): FilterGroup => ({ join: 'or', rules });
	const rows = [
		txn('a', 'Dining', 'Shop A'),
		txn('a', 'Dining', 'Shop B'),
		txn('b', 'Travel', 'Shop C'),
		txn('b', 'Travel', 'Shop D'),
		txn('b', 'Cashback'),
		txn('a', 'Cashback')
	];
	const pick = (g: FilterGroup) =>
		rows.flatMap((r, i) => (matchesGroup(r, g, ctx) ? [i] : [])).join();
	// Two merchants from two different categories.
	expect(
		pick(
			any(
				all(rule('category', 'any', ['Dining']), rule('merchant', 'any', ['Shop B'])),
				all(rule('category', 'any', ['Travel']), rule('merchant', 'any', ['Shop C']))
			)
		)
	).toBe('1,2');
	// A whole category minus one merchant.
	expect(pick(all(rule('category', 'any', ['Dining']), rule('merchant', 'none', ['Shop A'])))).toBe(
		'1'
	);
	// Every row with no merchant.
	expect(pick(all(rule('merchant', 'missing')))).toBe('4,5');
	// One bank's card AND cashback.
	expect(pick(all(rule('bank', 'any', ['Bank One']), rule('category', 'any', ['Cashback'])))).toBe(
		'5'
	);
	// A nested Any group inside the top-level All.
	expect(
		pick(
			all(
				rule('bank', 'any', ['Bank Two']),
				any(rule('merchant', 'missing'), rule('merchant', 'any', ['Shop D']))
			)
		)
	).toBe('3,4');
});

it('folds the single saved rule into the root group without changing what matches', () => {
	const blank: TransactionFilter = { field: 'name', operator: 'contains', value: '' };
	const memo: TransactionFilter = { field: 'memo', operator: 'contains', value: 'rec' };
	const note: TransactionFilter = { field: 'note', operator: 'contains', value: 'zzz' };
	expect(rootGroup(blank, { join: 'or', rules: [] })).toEqual({ join: 'or', rules: [] });
	expect(rootGroup(blank, { join: 'or', rules: [note] })).toEqual({ join: 'or', rules: [note] });
	// The saved rule comes first and keeps the saved join.
	const or = rootGroup(memo, { join: 'or', rules: [note] });
	expect(or).toEqual({ join: 'or', rules: [memo, note] });
	expect(matchesGroup(row, or)).toBe(true);
	expect(matchesGroup(row, rootGroup(memo, { join: 'and', rules: [note] }))).toBe(false);
	// An empty-check rule has no value yet still constrains.
	const unreviewed: TransactionFilter = { field: 'reviewed_at', operator: 'missing', value: '' };
	expect(rootGroup(unreviewed, { join: 'and', rules: [] }).rules).toEqual([unreviewed]);
});

it('compares date fields by calendar day', () => {
	const on = (field: TransactionFilter['field'], operator: string, value: string) =>
		matchesTransaction(row, { field, operator, value } as TransactionFilter);
	expect(on('date', 'min', '2026-01-01')).toBe(true);
	expect(on('date', 'min', '2026-01-02')).toBe(false);
	expect(on('date', 'max', '2026-01-01')).toBe(true);
	expect(on('date', 'max', '2025-12-31')).toBe(false);
	// A timestamp matches the day it falls on; a full saved timestamp still matches exactly.
	expect(on('reviewed_at', 'equals', '2026-01-02')).toBe(true);
	expect(on('reviewed_at', 'equals', '2026-01-03')).toBe(false);
	expect(on('reviewed_at', 'equals', '2026-01-02T00:00:00.000Z')).toBe(true);
	expect(on('reviewed_at', 'max', '2026-01-02')).toBe(true);
	expect(on('reviewed_at', 'max', '2026-01-01')).toBe(false);
	// Text fields never compare by order.
	expect(on('name', 'min', 'A')).toBe(false);
});

it('offers the operators and value control each field kind supports', () => {
	const ops = (f: TransactionFilter['field']) => operatorsFor(f).join();
	expect(ops('category')).toBe('any,none,contains,missing,present');
	expect(ops('memo')).toBe('contains,equals,missing,present');
	expect(ops('amount')).toBe('equals,min,max,missing,present');
	expect(ops('date')).toBe('equals,min,max,missing,present');
	const kind = (field: TransactionFilter['field'], operator: string) =>
		valueKind({ field, operator, value: '' } as TransactionFilter);
	expect(kind('merchant', 'any')).toBe('list');
	expect(kind('merchant', 'none')).toBe('list');
	expect(kind('merchant', 'contains')).toBe('text');
	expect(kind('merchant', 'missing')).toBe('none');
	expect(kind('amount', 'present')).toBe('none');
	expect(kind('amount', 'min')).toBe('number');
	expect(kind('posted_date', 'max')).toBe('date');
	// A saved text match on a date keeps its text box.
	expect(kind('date', 'contains')).toBe('text');
	expect(kind('memo', 'equals')).toBe('text');
	expect(kind('category', 'equals')).toBe('text');
	expect(freshRule('amount').operator).toBe('equals');
	expect(freshRule('date').operator).toBe('equals');
	expect(freshRule('bank')).toEqual({ field: 'bank', operator: 'any', value: '', values: [] });
	expect(freshRule('memo').operator).toBe('contains');
});

it('counts and describes the active rules in plain language', () => {
	const g: FilterGroup = {
		join: 'and',
		rules: [
			{ field: 'category', operator: 'any', value: '', values: ['Dining', 'Travel', 'Rent'] },
			{ field: 'memo', operator: 'contains', value: '' },
			{
				join: 'or',
				rules: [
					{ field: 'merchant', operator: 'missing', value: '' },
					{ field: 'amount', operator: 'min', value: '20' },
					{ field: 'date', operator: 'max', value: '2026-01-31' },
					{ join: 'and', rules: [] }
				]
			}
		]
	};
	expect(countRules(g)).toBe(4);
	expect(describeGroup(g)).toBe(
		'Category is Dining, Travel or Rent and (Merchant is empty or Signed owned amount at least 20 or Activity date on or before 2026-01-31)'
	);
	// A group with one live rule needs no parentheses.
	expect(
		describeGroup({
			join: 'and',
			rules: [g.rules[0], { join: 'or', rules: [g.rules[1], g.rules[0]] }]
		})
	).toBe('Category is Dining, Travel or Rent and Category is Dining, Travel or Rent');
	expect(countRules({ join: 'and', rules: [] })).toBe(0);
	expect(describeGroup({ join: 'and', rules: [] })).toBe('');
	expect(
		describeGroup({
			join: 'or',
			rules: [{ field: 'bank', operator: 'none', value: '', values: ['Bank One'] }]
		})
	).toBe('Bank is not Bank One');
});
