import { expect, it } from 'vitest';
import { matchesTransaction, type TransactionFilter } from './transactionFilter';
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
