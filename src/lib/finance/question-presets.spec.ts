import { expect, it } from 'vitest';
import { readControls, measureOf, buildView, selectDashboardGroup } from './controls';
import { formatMoney } from './display';
import { applyQuestionPreset, parseQuestionPreset, questionIsActive } from './question-presets';

const row = {
	id: '89dcef49-3e39-41be-8b70-c2c5f824e8fa',
	name: 'Spending by trip',
	description: 'See owned spending by trip.',
	schema_version: 1,
	filters: JSON.stringify({
		measure: 'spending',
		groupBy: 'trip',
		activePreset: '90D',
		bucket: 'month'
	}),
	deleted_at: null
};

it('applies a stored question to the current financial controls', () => {
	const preset = parseQuestionPreset(row);
	expect(preset?.name).toBe(row.name);
	expect(preset?.description).toBe(row.description);
	const controls = readControls(undefined, '2025-01-01', '2025-06-30');
	controls.hideAmounts = true;
	controls.balanceSources = ['rewards'];
	const result = applyQuestionPreset(preset!, controls);
	expect(measureOf(result)).toBe('spending');
	expect(result.groupBy).toBe('trip');
	expect(result.activePreset).toBe('90D');
	expect(result.bucket).toBe('month');
	expect(result.balanceSources).toEqual(['accounts', 'rewards']);
	expect(result.hideAmounts).toBe(true);
});

it('fails closed for deleted, incompatible, or privacy-changing saved questions', () => {
	expect(parseQuestionPreset({ ...row, deleted_at: '2026-12-01' })).toBeNull();
	expect(parseQuestionPreset({ ...row, schema_version: 2 })).toBeNull();
	expect(
		parseQuestionPreset({ ...row, filters: '{"measure":"spending","hideAmounts":false}' })
	).toBeNull();
	expect(
		parseQuestionPreset({
			...row,
			filters: '{"measure":"balances","groupBy":"trip","activePreset":"90D","bucket":"month"}'
		})
	).toBeNull();
});

it('shows only categorized spending still awaiting review in an unreviewed spending question', () => {
	const preset = parseQuestionPreset({
		...row,
		filters: JSON.stringify({
			measure: 'spending',
			groupBy: 'account',
			activePreset: '90D',
			bucket: 'month',
			review: 'unreviewed'
		})
	});
	expect(preset).not.toBeNull();
	const controls = readControls(undefined, '2026-01-01', '2026-03-31');
	controls.hideAmounts = true;
	const applied = applyQuestionPreset(preset!, controls);
	expect(applied.txnFilter).toEqual({ field: 'reviewed_at', operator: 'missing', value: '' });
	expect(applied.hideAmounts).toBe(true);
	expect(questionIsActive(preset!, applied)).toBe(true);
	expect(
		questionIsActive(preset!, {
			...applied,
			txnFilter: { field: 'reviewed_at', operator: 'present', value: '' }
		})
	).toBe(false);
	expect(
		questionIsActive(preset!, {
			...applied,
			txnFilter: { field: 'memo', operator: 'missing', value: '' }
		})
	).toBe(false);

	const account = { id: 'account', bank: 'Example', name: 'Checking', type: 'checking' as const };
	const transaction = { account_id: account.id, date: '2026-03-24' };
	const view = buildView(
		[
			{ ...transaction, amount: -65, category: 'Dining', categoryKind: 'spending' },
			{
				...transaction,
				amount: -90,
				category: 'Dining',
				categoryKind: 'spending',
				reviewed_at: '2026-03-25T00:00:00.000Z'
			},
			{ ...transaction, amount: -14 },
			{ ...transaction, amount: 17, category: 'Interest', categoryKind: 'income' },
			{ ...transaction, amount: -200, category: 'Transfer', categoryKind: 'transfer' },
			{
				...transaction,
				amount: -140,
				shares: [{ amount: -25, category: 'Dining', categoryKind: 'spending' }]
			}
		],
		[account],
		[],
		applied
	);
	expect(view.total).toBe(90);
	expect(view.uncategorized).toBe(1);

	const wrongMeasure = parseQuestionPreset({
		...row,
		filters: JSON.stringify({
			measure: 'balances',
			groupBy: 'account',
			activePreset: '90D',
			bucket: 'month',
			review: 'unreviewed'
		})
	});
	expect(wrongMeasure).toBeNull();
});

const nonRentFilters = {
	measure: 'spending',
	groupBy: 'category',
	activePreset: '',
	dateStart: '2026-01-10',
	dateEnd: '2026-02-10',
	bucket: 'month',
	options: { excludeCategoryId: 'housing-lease' }
};

const savedQuestion = (filters: Record<string, unknown>) =>
	parseQuestionPreset({ ...row, filters: JSON.stringify(filters) });

it('accepts only the supported v1 spending exclusion option', () => {
	expect(savedQuestion(nonRentFilters)?.options).toEqual(nonRentFilters.options);
	for (const options of [
		null,
		[],
		{},
		{ excludeCategoryId: 'Housing Lease' },
		{ excludeCategoryId: '' },
		{ excludeCategoryId: 'housing-lease', hideAmounts: false }
	]) {
		expect(savedQuestion({ ...nonRentFilters, options })).toBeNull();
	}
	expect(savedQuestion({ ...nonRentFilters, measure: 'income' })).toBeNull();
});

it('uses the same owned non-rent amounts for the chart, Overview and headline', () => {
	const preset = savedQuestion(nonRentFilters)!;
	const controls = readControls(undefined, '2026-01-01', '2026-03-31');
	controls.hideAmounts = true;
	const applied = applyQuestionPreset(preset, controls);
	expect(applied.hideAmounts).toBe(true);
	expect(questionIsActive(preset, applied)).toBe(true);
	expect(questionIsActive(preset, { ...applied, bucket: 'week' })).toBe(false);
	expect(questionIsActive(preset, { ...applied, excludedCategoryId: undefined })).toBe(false);
	expect(questionIsActive(preset, { ...applied, presentation: 'overview' })).toBe(true);

	const spend = { kind: 'spending' as const, sort: 1, icon: 'tabler:coin' };
	const categories = [
		{ ...spend, id: 'housing-lease', name: 'Lease' },
		{ ...spend, id: 'sublet', name: 'Sublet', parentId: 'housing-lease' },
		{ ...spend, id: 'short-sublet', name: 'Short sublet', parentId: 'sublet' },
		{ ...spend, id: 'food', name: 'Food' },
		{ ...spend, id: 'transport', name: 'Transport' }
	];
	const account = { id: 'account', bank: 'Example', name: 'Checking', type: 'checking' as const };
	const txn = { account_id: account.id, date: '2026-01-09', categoryKind: 'spending' as const };
	const txns = [
		{
			...txn,
			amount: -190,
			shares: [
				{ ...txn, amount: -100, date: '2026-01-10', category: 'Short sublet' },
				{ ...txn, amount: -40, date: '2026-01-10', category: 'Food' },
				{ ...txn, amount: -30, date: '2026-02-10', category: 'Transport' },
				{ ...txn, amount: -20, date: '2026-02-11', category: 'Food' }
			]
		},
		{ ...txn, date: '2026-01-31', amount: 5, category: 'Food' },
		{ ...txn, date: '2026-02-01', amount: 25, category: 'Lease' },
		{ ...txn, date: '2026-02-02', amount: -5, category: 'Transport', principal: -2 },
		{ ...txn, date: '2026-02-03', amount: -75, category: 'Sublet' },
		{ ...txn, date: '2026-02-04', amount: -10, category: 'Food', excluded: true },
		{ ...txn, date: '2026-02-05', amount: -9 }
	];
	const chart = buildView(txns, [account], categories, applied);
	const overview = buildView(txns, [account], categories, { ...applied, presentation: 'overview' });
	expect(chart.data.series).toEqual([
		{ key: 'Food', data: [35, 0] },
		{ key: 'Transport', data: [0, 33] }
	]);
	expect(chart.keys).toEqual(['Food', 'Transport']);
	expect(chart.uncategorized).toBe(1);
	expect(overview.summary).toEqual([
		{ key: 'Food', value: 35 },
		{ key: 'Transport', value: 33 }
	]);
	expect(chart.total).toBe(68);
	expect(chart.title).toBe('Spending excluding Lease');
	expect(formatMoney(chart.total, applied.hideAmounts)).toBe('Hidden');
	expect(
		readControls({ getItem: () => JSON.stringify(applied) }, '2026-01-01', '2026-03-31')
			.excludedCategoryId
	).toBe('housing-lease');
	expect(overview.total).toBe(68);

	const filtered = {
		...applied,
		dateStart: '2026-02-01',
		txnFilter: { field: 'category', operator: 'equals', value: 'Transport' } as const
	};
	expect(questionIsActive(preset, filtered)).toBe(false);
	expect(buildView(txns, [account], categories, filtered).total).toBe(33);
	expect(
		buildView(txns, [account], categories, {
			...applied,
			hidden: { ...applied.hidden, category: ['Transport'] }
		}).total
	).toBe(35);
	expect(
		buildView(txns, [account], categories, { ...applied, accountStatuses: ['closed'] }).total
	).toBe(0);

	const missing = buildView(txns, [account], categories.slice(1), applied);
	expect(missing.categoryExclusionUnavailable).toBe(true);
	expect(missing.data.series).toEqual([]);
	expect(missing.summary).toEqual([]);
	expect(
		buildView(txns, [account], categories.slice(1), { ...applied, presentation: 'overview' })
			.categoryExclusionUnavailable
	).toBe(true);

	const standard = savedQuestion({ ...nonRentFilters, options: undefined })!;
	const replacement = applyQuestionPreset(standard, applied);
	expect(replacement.excludedCategoryId).toBeUndefined();
	expect(questionIsActive(standard, replacement)).toBe(true);
	expect(buildView(txns, [account], categories, replacement).total).toBe(218);
});

it('reads a runway scenario from the supported question payload and rejects unreviewed combinations', () => {
	const filters = {
		measure: 'spending',
		groupBy: 'category',
		activePreset: '90D',
		bucket: 'month',
		metric: 'runway',
		options: { categoryIds: ['food'], cash: 400, balanceDate: '2026-02-01' }
	};
	expect(savedQuestion(filters)?.runway).toEqual(filters.options);
	expect(
		savedQuestion({ ...filters, options: { ...filters.options, balanceDate: '' } })
	).toBeNull();
	expect(savedQuestion({ ...filters, review: 'unreviewed' })).toBeNull();
	expect(savedQuestion({ ...filters, metric: 'unknown' })).toBeNull();
});

it('applies Soma quick presets without changing dates or device privacy', () => {
	const controls = readControls(undefined, '2025-01-01', '2025-06-30');
	controls.hideAmounts = true;
	controls.activePreset = '';
	const parse = (filters: object) =>
		parseQuestionPreset({ ...row, filters: JSON.stringify(filters) });
	const spending = parse({
		metric: 'dashboard',
		measure: 'spending',
		groupBy: 'category',
		bucket: 'month',
		options: { order: 2 }
	});
	expect(spending?.dashboard?.order).toBe(2);
	const byAccount = selectDashboardGroup(applyQuestionPreset(spending!, controls), 'account');
	expect(measureOf(byAccount)).toBe('spending');
	expect(byAccount).toMatchObject({
		groupBy: 'account',
		bucket: 'month',
		activePreset: '',
		dateStart: controls.dateStart,
		dateEnd: controls.dateEnd,
		hideAmounts: true
	});
	const rewards = parse({
		metric: 'dashboard',
		measure: 'rewards',
		bucket: 'month',
		options: { order: 3, centsPerPoint: 1 }
	});
	expect(applyQuestionPreset(rewards!, byAccount)).toMatchObject({
		chartData: 'rewards',
		rewardFilters: { measure: 'balances', centsPerPoint: 1 }
	});
	expect(
		parse({ measure: 'rewards', groupBy: 'account', bucket: 'month', activePreset: '90D' })
	).toBeNull();
	expect(
		parse({
			metric: 'dashboard',
			measure: 'rewards',
			bucket: 'month',
			options: { order: 3, centsPerPoint: -1 }
		})
	).toBeNull();
	const balances = parse({
		metric: 'dashboard',
		measure: 'balances',
		groupBy: 'balance_type',
		bucket: 'month',
		options: { order: 1 }
	});
	const closing = applyQuestionPreset(balances!, byAccount);
	expect(measureOf(selectDashboardGroup(closing, 'category'))).toBe('net');
	expect(closing).toMatchObject({
		chartData: 'money',
		measure: 'balances',
		groupBy: 'balance_type'
	});
});
