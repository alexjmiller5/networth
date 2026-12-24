import { describe, expect, it } from 'vitest';
import {
	accountFilter,
	ASSET_CLASSES,
	buildView,
	readControls,
	writeControls,
	clearControlParams,
	measureOf,
	setMeasure,
	toggleChoice,
	toggleHidden,
	totalLabels,
	pointsAt
} from './controls';
import { accountLabel } from './controls';
import type { CategoryKind } from './types';

it('labels a converted account by the dates shown without changing its identity', () => {
	const a = {
		id: 'card',
		name: 'Current card',
		bank: 'Bank',
		type: 'credit_card' as const,
		nameHistory: [{ name: 'Original card', until: '2026-02-10' }]
	};
	expect(accountLabel(a, '2026-02-09')).toBe('Original card');
	expect(accountLabel(a, '2026-02-10')).toBe('Current card');
	expect(accountLabel(a, '2026-02-01', '2026-03-01')).toBe('Original card / Current card');
});

it('filters open, closed, or both across the chart, overview, groupings, and totals', () => {
	const registry = [...accounts, { ...accounts[0], id: 'closed', closed: true }];
	const rows = [
		{ account_id: 'account-1', date: min, amount: 100 },
		{ account_id: 'account-1', date: max, amount: -30, category: 'Category 1' },
		{ account_id: 'closed', date: max, amount: -10, category: 'Category 1' }
	];
	for (const presentation of ['chart', 'overview'] as const) {
		for (const [accountStatuses, spending, balance] of [
			[['open'], 30, 70],
			[['closed'], 10, -10],
			[['open', 'closed'], 40, 60]
		] as const) {
			const s = state({
				presentation,
				accountStatuses: [...accountStatuses],
				cumulativeChoice: true
			});
			expect(buildView(rows, registry, categories, s).total).toBe(balance);
			for (const groupBy of ['account', 'bank', 'type', 'asset', 'category'] as const) {
				const v = buildView(rows, registry, categories, {
					...s,
					groupBy,
					measure: 'activity',
					flows: ['spending']
				});
				expect(v.total).toBe(spending);
				expect(v.summary.filter((r) => r.value !== null).reduce((n, r) => n + r.value!, 0)).toBe(
					spending
				);
			}
			const v = buildView(rows, registry, categories, s);
			expect(v.keys.includes('closed')).toBe(s.accountStatuses.includes('closed'));
			expect(v.keys.includes('account-1')).toBe(s.accountStatuses.includes('open'));
		}
	}
});

it('persists status selections, migrates old saves, and recovers invalid selections', () => {
	expect(restore('{"includeClosed":false}').accountStatuses).toEqual(['open']);
	expect(restore('{"includeClosed":true}').accountStatuses).toEqual(['open', 'closed']);
	for (const saved of ['{}', '{"accountStatuses":[]}', '{"accountStatuses":["invalid"]}']) {
		expect(restore(saved).accountStatuses).toEqual(['open', 'closed']);
	}
	let saved = '';
	const s = state({ accountStatuses: ['closed'] });
	writeControls(
		{
			setItem: (_key, value) => {
				saved = value;
			}
		},
		s
	);
	expect(restore(saved).accountStatuses).toEqual(['closed']);
});

it('separates internal transfers from activity while showing allocation changes in balances', () => {
	const registry = [
		accounts[0],
		{ id: 'invest', name: 'Portfolio', bank: 'Broker', type: 'brokerage' as const }
	];
	const rows = [
		{ account_id: 'account-1', date: min, amount: 100, synthetic: true },
		{ account_id: 'account-1', date: max, amount: -40, internal: true, category: 'Transfer' },
		{ account_id: 'invest', date: max, amount: 40, internal: true, category: 'Transfer' },
		{ account_id: 'account-1', date: max, amount: -5, category: 'Category 1' },
		{
			account_id: 'account-1',
			date: max,
			amount: 10,
			category: 'Income',
			categoryKind: 'income' as const
		}
	];
	const balances = state({ measure: 'balances', groupBy: 'asset' });
	expect(buildView(rows, registry, categories, balances).summary).toEqual([
		{ key: 'cash', value: 65 },
		{ key: 'investments', value: 40 }
	]);
	for (const groupBy of ['account', 'bank', 'type', 'asset', 'category'] as const) {
		const activity = state({ measure: 'activity', groupBy });
		expect(buildView(rows, registry, categories, activity).total).toBe(5);
		for (const assetClasses of [['cash'], ['investments'], ['cash', 'investments']] as const) {
			const s = { ...activity, assetClassFilter: [...assetClasses] };
			expect(buildView(rows, registry, categories, s).total).toBe(
				assetClasses.some((c) => c === 'cash') ? 5 : 0
			);
		}
	}
	expect(
		buildView(rows, registry, categories, { ...balances, assetClassFilter: ['cash'] }).total
	).toBe(65);
	expect(
		buildView(rows, registry, categories, { ...balances, assetClassFilter: ['investments'] }).total
	).toBe(40);
	expect(buildView(rows, registry, categories, balances).total).toBe(105);
	const missing = [
		{
			account_id: 'invest',
			status: 'investment-unvalued' as const,
			basis: 'none' as const,
			asOf: null,
			firstTransaction: max,
			lastTransaction: max,
			transactionCount: 1,
			reasons: ['Missing prices']
		}
	];
	expect(
		buildView(
			rows,
			registry,
			categories,
			{ ...balances, assetClassFilter: ['investments'] },
			missing
		).summary
	).toEqual([{ key: 'investments', value: null }]);
});

it('persists asset filters and restores the previous balance or activity interpretation', () => {
	expect(restore().measure).toBe('balances');
	expect(state({ flows: ['spending'] }).measure).toBe('activity');
	expect(state({ groupBy: 'category' }).measure).toBe('activity');
	expect(state({ assetClassFilter: [] }).assetClassFilter).toEqual([
		'cash',
		'investments',
		'deposits'
	]);
	const s = state({ measure: 'activity', assetClassFilter: ['investments'], groupBy: 'asset' });
	let saved = '';
	writeControls(
		{
			setItem: (_key, value) => {
				saved = value;
			}
		},
		s
	);
	expect(restore(saved)).toEqual(s);
});

it('filters bank ledgers separately from stored value, and preserves the selection', () => {
	const registry = [...accounts, { ...accounts[0], id: 'wallet', type: 'stored_value' as const }];
	const rows = registry.map((a) => ({ account_id: a.id, date: min, amount: 10 }));
	for (const [balanceSources, ids] of [
		[['accounts'], ['account-1']],
		[['rewards'], ['wallet']],
		[
			['accounts', 'rewards'],
			['account-1', 'wallet']
		]
	] as const) {
		const s = state({ balanceSources: [...balanceSources] });
		const view = buildView(rows, registry, categories, s);
		expect(view.accountIds).toEqual([...ids]);
		expect(view.total).toBe(ids.length * 10);
		let saved = '';
		writeControls(
			{
				setItem: (_key, value) => {
					saved = value;
				}
			},
			s
		);
		expect(restore(saved).balanceSources).toEqual([...balanceSources]);
	}
});

it('shows refundable deposits as their own asset class, outside activity and coverage', () => {
	const registry = [
		accounts[0],
		{ id: 'dep', name: 'Deposit', bank: 'Deposit', type: 'security_deposit' as const }
	];
	const rows = [
		{ account_id: 'account-1', date: min, amount: 100 },
		{ account_id: 'account-1', date: '2026-02-01', amount: -60, category: 'Category 1' },
		{ account_id: 'dep', date: '2026-02-01', amount: 60, internal: true },
		{ account_id: 'dep', date: '2026-03-01', amount: -60, internal: true },
		{ account_id: 'account-1', date: '2026-03-01', amount: 60, category: 'Category 1' }
	];
	const coverage = [
		{
			account_id: 'account-1',
			status: 'verified' as const,
			basis: 'money' as const,
			asOf: `${max}T00:00:00.000Z`,
			firstTransaction: min,
			lastTransaction: '2026-03-01',
			transactionCount: 3,
			reasons: []
		}
	];
	const at = (dateEnd: string, extra = {}) =>
		buildView(
			rows,
			registry,
			categories,
			state({
				presentation: 'overview',
				groupBy: 'asset',
				activePreset: '',
				dateStart: min,
				dateEnd,
				...extra
			}),
			coverage
		);
	expect(at('2026-02-15').summary).toEqual([
		{ key: 'cash', value: 40 },
		{ key: 'deposits', value: 60 }
	]);
	expect(at('2026-02-15').total).toBe(100);
	expect(at(max).summary).toEqual([
		{ key: 'cash', value: 100 },
		{ key: 'deposits', value: 0 }
	]);
	const cashOnly = at('2026-02-15', { assetClassFilter: ['cash', 'investments'] });
	expect(cashOnly.keys).toEqual(['cash']);
	expect(cashOnly.total).toBe(40);
	const activity = at(max, { measure: 'activity', flows: ['spending'] });
	expect(activity.applicable).toEqual(['cash']);
	expect(activity.uncategorized).toBe(0);
});

it('adds Deposits to legacy saves that selected every asset class, keeping narrowed ones', () => {
	expect(restore('{"assetClasses":["cash","investments"]}').assetClassFilter).toEqual([
		'cash',
		'investments',
		'deposits'
	]);
	expect(restore('{"assetClasses":["cash"]}').assetClassFilter).toEqual(['cash']);
	expect(restore('{}').assetClassFilter).toEqual(['cash', 'investments', 'deposits']);
	expect(state({ assetClassFilter: ['cash', 'investments'] }).assetClassFilter).toEqual([
		'cash',
		'investments'
	]);
});

it('shows missing balances as unavailable instead of zero in the overview', () => {
	const v = buildView([], accounts, categories, state({ presentation: 'overview' }), []);
	expect(v.summary).toEqual([{ key: 'account-1', value: null }]);
});

const min = '2026-01-01';
const max = '2026-03-31';
const restore = (saved: string | null = null) => readControls({ getItem: () => saved }, min, max);
const state = (saved: Partial<ReturnType<typeof restore>>) => restore(JSON.stringify(saved));
const accounts = [{ id: 'account-1', name: 'Account', bank: 'Bank', type: 'checking' as const }];
const categories = [
	{ id: 'one', name: 'Category 1', kind: 'spending' as const, icon: 'tabler:bolt', sort: 10 },
	{ id: 'two', name: 'Category 2', kind: 'spending' as const, icon: 'tabler:home', sort: 20 }
];

it('never calls a subtotal verified when it includes a carried plan NAV', () => {
	const plan = { id: 'plan', name: '401(k)', bank: 'Plan', type: '401k' as const };
	const valuation = (carried: boolean) => ({
		account_id: 'plan',
		start: max,
		end: max,
		values: [100],
		priceDates: [max],
		carried: [carried],
		gaps: []
	});
	const s = state({ measure: 'balances', activePreset: '', dateStart: min, dateEnd: max });
	const rows = [
		{ account_id: 'plan', date: max, amount: 100, qty: 1, ticker: 'FUND' },
		{ account_id: 'account-1', date: max, amount: 5 }
	];
	const view = (carried: boolean, hidden: string[] = []) =>
		buildView(
			rows,
			[plan, ...accounts],
			categories,
			{ ...s, hidden: { ...s.hidden, account: hidden } },
			[
				{
					account_id: 'account-1',
					status: 'verified',
					basis: 'money',
					asOf: max,
					firstTransaction: max,
					lastTransaction: max,
					transactionCount: 1,
					reasons: []
				}
			],
			[valuation(carried)]
		);
	expect(view(false).title).toBe('Verified balance subtotal');
	expect(view(true).title).toBe('Balance subtotal with carried NAV');
	expect(view(true).total).toBe(105);
	expect(view(true, ['plan']).title).toBe('Verified balance subtotal');
});

describe('control persistence', () => {
	it.each(['null', '[]', '{bad', '{"bucket":"bogus","hidden":{"account":4}}'])(
		'recovers corrupt save %s per field',
		(raw) => {
			expect(restore(raw)).toMatchObject({
				bucket: 'day',
				groupBy: 'account',
				kind: 'bar',
				dateStart: min,
				dateEnd: max,
				hidden: { account: [] }
			});
		}
	);
	it('restores saved preferences', () => {
		expect(
			state({
				bucket: 'month',
				groupBy: 'bank',
				hidden: { account: ['a'], bank: [], type: [], asset: [], category: [] }
			})
		).toMatchObject({
			bucket: 'month',
			groupBy: 'bank',
			dateStart: min,
			hidden: { account: ['a'] }
		});
	});
	it('removes every control parameter from existing links while preserving unrelated parameters', () => {
		const params = new URLSearchParams(
			'preset=7D&start=2026-01-01&end=2026-03-31&bucket=week&group=bank&chart=line&flows=spending&cum=1&hide=a&hide.account=[]&hide.bank=[]&hide.type=[]&hide.category=[]&keep=yes'
		);
		expect(clearControlParams(params).toString()).toBe('keep=yes');
		expect(params.get('preset')).toBe('7D');
		expect(clearControlParams(new URLSearchParams()).toString()).toBe('');
	});
	it('roundtrips every control and grouping through local storage', () => {
		const s = state({
			activePreset: '',
			dateStart: '2026-01-03',
			dateEnd: '2026-02-04',
			flows: ['income'],
			cumulativeChoice: false,
			kind: 'line'
		});
		s.hidden = {
			account: ['a'],
			bank: ['A, B & C'],
			type: ['checking'],
			asset: [],
			balance_type: ['liabilities'],
			category: ['Category 2'],
			trip: []
		};
		let saved = '';
		expect(
			writeControls(
				{
					setItem: (key, value) => {
						expect(key).toBe('networth-ui');
						saved = value;
					}
				},
				s
			)
		).toBe(true);
		expect(restore(saved)).toEqual(s);
	});
	it('reapplies a saved relative preset as new data arrives', () => {
		const saved = JSON.stringify({ activePreset: '7D', dateStart: min, dateEnd: max });
		expect(readControls({ getItem: () => saved }, min, '2026-04-05')).toMatchObject({
			activePreset: '7D',
			dateStart: '2026-03-30',
			dateEnd: '2026-04-05'
		});
	});
	it('survives denied or unavailable storage access', () => {
		expect(
			readControls(
				{
					getItem: () => {
						throw new Error('blocked');
					}
				},
				min,
				max
			)
		).toEqual(restore());
		expect(readControls(undefined, min, max)).toEqual(restore());
		expect(
			writeControls(
				{
					setItem: () => {
						throw new Error('blocked');
					}
				},
				restore()
			)
		).toBe(false);
		expect(writeControls(undefined, restore())).toBe(false);
	});
	it('does not erase other grouping selections and resets hiding the last applicable series', () => {
		const s = restore();
		s.hidden.bank = ['bank-1'];
		const hidden = toggleHidden(s.hidden, 'category', 'Category 1', ['Category 1']);
		expect(hidden).toMatchObject({ bank: ['bank-1'], category: [] });
	});
});

describe('page chart view', () => {
	it('counts omitted uncategorized pieces within dates, direction and account filters, never unknown catalog categories', () => {
		const registry = [...accounts, { ...accounts[0], id: 'account-2' }];
		const rows = [
			{ account_id: 'account-1', date: min, amount: -8 },
			{ account_id: 'account-2', date: min, amount: -4 },
			{ account_id: 'account-1', date: min, amount: 2 },
			{ account_id: 'account-1', date: '2025-12-31', amount: -2 },
			{ account_id: 'account-1', date: min, amount: -1, synthetic: true },
			{ account_id: 'account-1', date: min, amount: -1, excluded: true },
			{ account_id: 'account-1', date: min, amount: -1, internal: true },
			{
				account_id: 'account-1',
				date: min,
				amount: -1,
				category: 'Category 1',
				categoryKind: 'unknown' as const
			}
		];
		const selection = state({
			flows: ['spending'],
			hidden: { account: ['account-2'], bank: [], type: [], asset: [], category: [] }
		});
		expect(buildView(rows, registry, categories, selection).uncategorized).toBe(1);
		selection.groupBy = 'category';
		expect(buildView(rows, registry, categories, selection).uncategorized).toBe(2);
		selection.flows = ['income'];
		expect(buildView(rows, registry, categories, selection).uncategorized).toBe(1);
	});
	it('counts shares and friend-paid spending under every grouping while balances stay raw', () => {
		const txns = [
			{ account_id: 'account-1', date: min, amount: 100 },
			{
				account_id: 'account-1',
				date: '2026-02-01',
				amount: -60,
				shares: [{ amount: -20, date: '2026-02-01', category: 'Category 1' }]
			},
			{ account_id: '', date: '2026-02-02', amount: -5, category: 'Category 2', standalone: true }
		];
		const s = state({ flows: ['spending'], bucket: 'month' });
		const view = buildView(txns, accounts, categories, s);
		expect(view.total).toBe(25);
		expect(view.keys).toContain('friend-paid');
		expect(view.applicable).toContain('account-1');
		expect(buildView(txns, accounts, categories, restore()).total).toBe(40);
		s.groupBy = 'category';
		s.hidden.category = ['Category 2'];
		expect(buildView(txns, accounts, categories, s).total).toBe(20);
		expect(buildView(txns, accounts, categories, { ...s, cumulativeChoice: true }).total).toBe(20);
	});
	it('shows points-paid spending as its own rewards series and only with rewards selected', () => {
		const txns = [
			{ account_id: 'account-1', date: min, amount: 100 },
			{
				account_id: null,
				date: '2026-02-02',
				amount: -43.21,
				category: 'Category 1',
				standalone: true,
				fundedBy: 'points'
			}
		];
		const s = state({ flows: ['spending'], bucket: 'month' });
		const view = buildView(txns, accounts, categories, s);
		expect(view.keys).toContain('rewards-paid');
		expect(view.keys).not.toContain('friend-paid');
		expect(view.total).toBe(43.21);
		expect(
			buildView(txns, accounts, categories, { ...s, balanceSources: ['accounts'] }).total
		).toBe(0);
		expect(buildView(txns, accounts, categories, restore()).total).toBe(100);
		s.groupBy = 'category';
		expect(buildView(txns, accounts, categories, s).summary).toContainEqual({
			key: 'Category 1',
			value: 43.21
		});
	});
	it('keeps all catalog categories in canonical order, including those with no rows', () => {
		const catalog = Array.from({ length: 30 }, (_, i) => ({
			id: `c${i}`,
			name: `Category ${i}`,
			kind: 'spending' as const,
			icon: 'tabler:bolt',
			sort: i
		}));
		const s = state({ groupBy: 'category', flows: ['spending'] });
		const view = buildView(
			[{ account_id: 'account-1', date: min, amount: -3, category: 'Category 29' }],
			accounts,
			catalog.reverse(),
			s
		);
		expect(view.keys).toHaveLength(30);
		expect(view.keys[0]).toBe('Category 0');
		expect(view.keys.at(-1)).toBe('Category 29');
		expect(view.applicable).toEqual(['Category 29']);
	});
	it('uses the selected closing level or the sum of displayed bucket changes for the headline', () => {
		const rows = [
			{ account_id: 'account-1', date: '2025-12-31', amount: 100 },
			{ account_id: 'account-1', date: min, amount: -10 },
			{ account_id: 'account-1', date: '2026-02-01', amount: 20 }
		];
		expect(buildView(rows, accounts, categories, restore()).total).toBe(110);
		expect(buildView(rows, accounts, categories, state({ cumulativeChoice: false })).total).toBe(
			10
		);
	});
	it('keeps unverified and unvalued accounts out of balance totals while preserving their filter entries', () => {
		const accts = [accounts[0], { ...accounts[0], id: 'account-2' }];
		const rows = accts.map((a) => ({ account_id: a.id, date: min, amount: 100 }));
		const coverage = [
			{
				account_id: 'account-1',
				status: 'verified' as const,
				basis: 'money' as const,
				asOf: max,
				firstTransaction: min,
				lastTransaction: max,
				transactionCount: 1,
				reasons: []
			},
			{
				account_id: 'account-2',
				status: 'investment-unvalued' as const,
				basis: 'units' as const,
				asOf: max,
				firstTransaction: min,
				lastTransaction: max,
				transactionCount: 1,
				reasons: ['No valuation']
			}
		];
		const view = buildView(rows, accts, categories, restore(), coverage);
		expect(view.total).toBe(100);
		expect(view.keys).toEqual(['account-1', 'account-2']);
		expect(view.applicable).toEqual(['account-1']);
	});
	it('keeps valid zero balances selectable', () => {
		const rows = [
			{ account_id: 'account-1', date: min, amount: 100 },
			{ account_id: 'account-1', date: min, amount: -100 }
		];
		expect(buildView(rows, accounts, categories, restore()).applicable).toEqual(['account-1']);
	});
	it('shows only the most recent points snapshot no later than the selected date, without inventing a value', () => {
		const rows = [
			{ program: 'Program', points: 100, estValue: null, scrapedAt: '2026-01-02T12:00:00Z' },
			{ program: 'Program', points: 200, estValue: 2, scrapedAt: '2026-03-01T12:00:00Z' }
		];
		expect(pointsAt(rows, '2026-02-01')).toEqual([rows[0]]);
		expect(pointsAt(rows, '2026-01-01')).toEqual([]);
	});
});

it('shows verified closed zero only in current balance overview, never backfills chart history', () => {
	const registry = [
		{
			id: 'closed-investment',
			name: 'Closed investment',
			bank: 'Example',
			type: 'brokerage' as const,
			closed: true
		}
	];
	const coverage = [
		{
			account_id: 'closed-investment',
			status: 'verified-closed-zero' as const,
			basis: 'money' as const,
			currentBalance: 0 as const,
			asOf: '2026-01-03T00:00:00.000Z',
			firstTransaction: '2026-01-01',
			lastTransaction: '2026-01-02',
			transactionCount: 2,
			reasons: []
		}
	];
	const current = state({
		presentation: 'overview',
		dateStart: '2026-01-01',
		dateEnd: '2026-01-03'
	});
	expect(buildView([], registry, [], current, coverage).summary).toEqual([
		{ key: 'closed-investment', value: 0 }
	]);
	for (const patch of [
		{ presentation: 'chart' as const },
		{ dateEnd: '2026-01-02' },
		{ measure: 'activity' as const }
	]) {
		const v = buildView([], registry, [], { ...current, ...patch }, coverage);
		expect(v.data.series).toEqual([]);
		expect(v.summary[0].value).toBeNull();
	}
});

it('allows hiding cash while keeping a verified closed zero visible in Overview', () => {
	const registry = [
		...accounts,
		{
			id: 'closed',
			name: 'Closed investment',
			bank: 'Example',
			type: 'brokerage' as const,
			closed: true
		}
	];
	const coverage = [
		{
			account_id: 'account-1',
			status: 'verified' as const,
			basis: 'money' as const,
			asOf: max,
			firstTransaction: min,
			lastTransaction: min,
			transactionCount: 1,
			reasons: []
		},
		{
			account_id: 'closed',
			status: 'verified-closed-zero' as const,
			currentBalance: 0 as const,
			basis: 'money' as const,
			asOf: max,
			firstTransaction: min,
			lastTransaction: min,
			transactionCount: 1,
			reasons: []
		}
	];
	const current = state({ presentation: 'overview' });
	const v = buildView(
		[{ account_id: 'account-1', date: min, amount: 100 }],
		registry,
		[],
		current,
		coverage
	);
	expect(v.applicable).toContain('closed');
	expect(toggleHidden(current.hidden, 'account', 'account-1', v.applicable).account).toEqual([
		'account-1'
	]);
});

it('persists local amount concealment independently of filters and restores it before display', () => {
	expect(restore().hideAmounts).toBe(false);
	const c = state({ hideAmounts: true, accountStatuses: ['closed'] });
	let saved = '';
	writeControls(
		{
			setItem: (_key, value) => {
				saved = value;
			}
		},
		c
	);
	expect(restore(saved)).toMatchObject({ hideAmounts: true, accountStatuses: ['closed'] });
	expect(restore('{"hideAmounts":"true"}').hideAmounts).toBe(false);
});

describe('initial date horizon', () => {
	it('starts at 90 days while retaining an explicit saved longer preset', () => {
		const fresh = readControls(undefined, '2020-01-01', '2026-10-06');
		expect([fresh.activePreset, fresh.dateStart, fresh.dateEnd]).toEqual([
			'90D',
			'2026-07-09',
			'2026-10-06'
		]);
		const saved = readControls(
			{ getItem: () => JSON.stringify({ activePreset: 'ALL', bucket: 'month' }) },
			'2020-01-01',
			'2026-10-06'
		);
		expect([saved.activePreset, saved.dateStart, saved.bucket]).toEqual([
			'ALL',
			'2020-01-01',
			'month'
		]);
	});
});

describe('category drill-down', () => {
	const tree = [
		{ id: 'travel', name: 'Travel', kind: 'spending' as const, icon: 'tabler:luggage', sort: 10 },
		{
			id: 'airfare',
			name: 'Airfare',
			kind: 'spending' as const,
			icon: 'tabler:plane',
			sort: 12,
			parentId: 'travel'
		},
		{
			id: 'lodging',
			name: 'Accommodation',
			kind: 'spending' as const,
			icon: 'tabler:bed',
			sort: 16,
			parentId: 'travel'
		},
		{ id: 'dining', name: 'Dining', kind: 'spending' as const, icon: 'tabler:x', sort: 30 },
		{ id: 'jobs', name: 'Jobs', kind: 'income' as const, icon: 'tabler:briefcase', sort: 300 },
		{
			id: 'co',
			name: 'Employer',
			kind: 'income' as const,
			icon: 'tabler:building-bank',
			sort: 301,
			parentId: 'jobs'
		},
		{
			id: 'k',
			name: '401(k)',
			kind: 'income' as const,
			icon: 'tabler:pig-money',
			sort: 302,
			parentId: 'co'
		},
		{
			id: 'uni',
			name: 'University',
			kind: 'income' as const,
			icon: 'tabler:chalkboard',
			sort: 303,
			parentId: 'jobs'
		}
	];
	const row = (date: string, amount: number, category: string, kind = 'spending' as const) => ({
		account_id: 'account-1',
		date,
		amount,
		category,
		categoryKind: kind as 'spending' | 'income'
	});
	const rows = [
		row(min, -100, 'Airfare'),
		row('2026-02-01', -40, 'Accommodation'),
		row('2026-02-02', -7, 'Travel'),
		{
			account_id: 'account-1',
			date: '2026-02-03',
			amount: -60,
			shares: [{ amount: -25, category: 'Accommodation', categoryKind: 'spending' as const }]
		},
		row('2026-02-04', -12, 'Dining'),
		{ ...row('2026-02-05', 2000, 'Employer'), categoryKind: 'income' as const },
		{ ...row('2026-02-05', 300, '401(k)'), categoryKind: 'income' as const },
		{ ...row('2026-02-06', 150, 'University'), categoryKind: 'income' as const }
	];
	const view = (categoryNode: string, extra: Record<string, unknown> = {}) =>
		buildView(
			rows,
			accounts,
			tree,
			state({
				groupBy: 'category',
				activePreset: '',
				dateStart: min,
				dateEnd: max,
				categoryNode,
				...extra
			})
		);
	const value = (v: ReturnType<typeof view>, key: string) =>
		v.summary.find((r) => r.key === key)?.value;

	it('drills across and within categories by merchant with split shares, refunds and unknown sellers', () => {
		const result = (categoryNode: string) =>
			buildView(
				[
					{ ...row(min, -35, 'Airfare'), merchant: 'One', merchantId: 'm1' },
					{ ...row(min, 5, 'Airfare'), merchant: 'One', merchantId: 'm1' },
					{ ...row(min, -10, 'Dining'), merchant: 'One', merchantId: 'm1' },
					{
						...row(min, -40, 'Travel'),
						merchant: 'Two',
						merchantId: 'm2',
						shares: [{ amount: -7, category: 'Accommodation', categoryKind: 'spending' }]
					},
					row(min, -4, 'Travel')
				],
				accounts,
				tree,
				state({ groupBy: 'category', activePreset: '', dateStart: min, dateEnd: max, categoryNode })
			);
		expect(result('merchant:').merchantNames.get('merchant:m1')).toBe('One');
		expect(result('merchant:').total).toBe(-51);
		expect(value(result('merchant:'), 'merchant:m1')).toBe(-40);
		expect(result('merchant:travel').total).toBe(-41);
		expect(value(result('merchant:travel'), 'merchant:m2')).toBe(-7);
		expect(value(result('merchant:travel'), 'merchant:')).toBe(-4);
		expect(result('merchant:airfare').total).toBe(-30);
		expect(result('merchant:travel').drill.path.at(-1)?.id).toBe('merchant:travel');
		expect(result('merchant:missing').drill.path).toEqual([]);
	});

	it('rolls every child into its top-level parent', () => {
		const top = view('');
		expect(top.keys).toEqual(['Travel', 'Dining', 'Jobs']);
		expect(value(top, 'Travel')).toBe(-172);
		expect(value(top, 'Jobs')).toBe(2450);
		expect(top.total).toBe(2266);
	});

	it.each([
		['travel', 'Travel', ''],
		['jobs', 'Jobs', ''],
		['co', 'Employer', 'jobs']
	])('sums the breakdown of %s to its parent total', (node, parent, parentNode) => {
		const expected = value(view(parentNode), parent);
		const level = view(node);
		const sum = level.summary.reduce((s, r) => s + (r.value ?? 0), 0);
		expect(Math.round(sum * 100) / 100).toBe(expected);
		expect(level.total).toBe(expected);
	});

	it("shows a parent's own rows under their own key and nothing outside the parent", () => {
		const v = view('travel');
		expect(v.keys).toEqual(['Airfare', 'Accommodation', 'Travel (other)']);
		expect(value(v, 'Travel (other)')).toBe(-7);
		expect(value(v, 'Accommodation')).toBe(-65);
		expect(v.applicable).not.toContain('Dining');
		expect(v.title).toBe('Net flow · Travel');
		expect(v.drill.path.map((c) => c.id)).toEqual(['travel']);
		expect(view('co').title).toBe('Net flow · Jobs › Employer');
		expect(view('co').drill.path.map((c) => c.id)).toEqual(['jobs', 'co']);
	});

	it('marks the keys that have a breakdown', () => {
		expect(view('').drill.drillable).toEqual(['Travel', 'Jobs']);
		expect(view('jobs').drill.drillable).toEqual(['Employer']);
		expect(view('co').drill.drillable).toEqual([]);
	});

	it('falls back to the top level for an unknown node or one without children', () => {
		expect(view('nope').keys).toEqual(['Travel', 'Dining', 'Jobs']);
		expect(view('dining').drill.path).toEqual([]);
	});

	it('persists the drill node and drops a corrupt one', () => {
		expect(state({ categoryNode: 'travel' }).categoryNode).toBe('travel');
		expect(state({ categoryNode: 4 } as never).categoryNode).toBe('');
		expect(restore().categoryNode).toBe('');
	});

	it('leaves account groupings untouched by a saved drill node', () => {
		const v = view('travel', { groupBy: 'account', measure: 'activity' });
		expect(v.keys).toEqual(['account-1']);
		expect(v.total).toBe(2266);
		expect(v.title).toBe('Net flow');
	});
});

describe('consolidated controls', () => {
	it('toggles a multi-choice in canonical order and snaps an empty selection back to all', () => {
		expect(toggleChoice(['cash'], 'deposits', ASSET_CLASSES)).toEqual(['cash', 'deposits']);
		expect(toggleChoice(['deposits'], 'cash', ASSET_CLASSES)).toEqual(['cash', 'deposits']);
		expect(toggleChoice(['cash', 'investments'], 'cash', ASSET_CLASSES)).toEqual(['investments']);
		expect(toggleChoice(['cash'], 'cash', ASSET_CLASSES)).toEqual(ASSET_CLASSES);
	});

	it('reads one measure from the saved balance/activity choice and flow directions', () => {
		expect(measureOf(restore())).toBe('balances');
		expect(measureOf(state({ measure: 'activity' }))).toBe('net');
		expect(measureOf(state({ flows: ['spending'] }))).toBe('spending');
		expect(measureOf(state({ measure: 'activity', flows: ['income'] }))).toBe('income');
		expect(measureOf(state({ measure: 'balances', flows: ['income'] }))).toBe('balances');
	});

	it('sets a measure without touching unrelated controls, leaving category grouping for balances', () => {
		const s = state({ groupBy: 'category', flows: ['spending'], bucket: 'week' });
		expect(setMeasure(s, 'balances')).toEqual({ measure: 'balances', groupBy: 'account' });
		expect(setMeasure(s, 'net')).toEqual({ measure: 'activity', flows: ['spending', 'income'] });
		expect(setMeasure(s, 'income')).toEqual({ measure: 'activity', flows: ['income'] });
		expect(setMeasure(state({ groupBy: 'bank' }), 'balances')).toEqual({ measure: 'balances' });
		for (const m of ['balances', 'net', 'spending', 'income'] as const)
			expect(measureOf({ ...s, ...setMeasure(s, m) })).toBe(m);
	});

	it('names the per-bucket and running choices for levels and for flows', () => {
		expect(totalLabels(false, 'month')).toEqual({
			bucket: 'Change per month',
			cumulative: 'Closing balance'
		});
		expect(totalLabels(true, 'week')).toEqual({ bucket: 'Per week', cumulative: 'Running total' });
		expect(totalLabels(true, 'day').bucket).toBe('Per day');
	});

	it('summarizes the account filter by naming only the narrowed choices', () => {
		expect(accountFilter(restore())).toEqual({ label: 'All accounts', narrowed: false });
		expect(accountFilter(state({ accountStatuses: ['open'] }))).toEqual({
			label: 'Open',
			narrowed: true
		});
		expect(accountFilter(state({ assetClassFilter: ['cash', 'deposits'] })).label).toBe(
			'Cash & deposits'
		);
		expect(
			accountFilter(
				state({
					accountStatuses: ['closed'],
					assetClassFilter: ['investments'],
					balanceSources: ['rewards']
				})
			).label
		).toBe('Closed · Investments · Wallets & rewards');
	});

	describe('categories follow the selected flow', () => {
		const catalog = [
			{ id: 'food', name: 'Food', kind: 'spending' as const, icon: 'tabler:x', sort: 1 },
			{ id: 'pay', name: 'Pay', kind: 'income' as const, icon: 'tabler:x', sort: 2 },
			{ id: 'move', name: 'Move', kind: 'transfer' as const, icon: 'tabler:x', sort: 3 },
			{ id: 'unsure', name: 'Unsure', kind: 'unknown' as const, icon: 'tabler:x', sort: 4 },
			{ id: 'jobs', name: 'Jobs', kind: 'income' as const, icon: 'tabler:x', sort: 5 },
			{
				id: 'boss',
				name: 'Boss',
				kind: 'income' as const,
				icon: 'tabler:x',
				sort: 6,
				parentId: 'jobs'
			},
			{ id: 'home', name: 'Home', kind: 'spending' as const, icon: 'tabler:x', sort: 7 },
			{
				id: 'sold',
				name: 'Sold furniture',
				kind: 'income' as const,
				icon: 'tabler:x',
				sort: 8,
				parentId: 'home'
			}
		];
		const view = (flows: ('spending' | 'income')[], extra: Record<string, unknown> = {}) =>
			buildView(
				[],
				accounts,
				catalog,
				state({ groupBy: 'category', measure: 'activity', flows, ...extra })
			);

		it.each([
			[['spending'], ['Food', 'Unsure', 'Home']],
			[['income'], ['Pay', 'Unsure', 'Jobs', 'Home']],
			[
				['spending', 'income'],
				['Food', 'Pay', 'Unsure', 'Jobs', 'Home']
			]
		] as const)('lists for %j only categories that can carry it', (flows, keys) => {
			expect(view([...flows]).keys).toEqual(keys);
			expect(view([...flows], { presentation: 'overview' }).summary.map((r) => r.key)).toEqual(
				keys
			);
		});

		it('opens the top level when the open category cannot carry the flow', () => {
			expect(view(['spending'], { categoryNode: 'jobs' }).drill.path).toEqual([]);
			expect(view(['income'], { categoryNode: 'jobs' }).keys).toEqual(['Boss']);
			expect(view(['income'], { categoryNode: 'home' }).keys).toEqual(['Sold furniture']);
			expect(view(['spending'], { categoryNode: 'home' }).keys).toEqual([]);
		});

		it("lists a parent's own rows only under a flow its own kind carries", () => {
			const rows = [
				{ account_id: 'account-1', date: min, amount: -5, category: 'Home' },
				{ account_id: 'account-1', date: min, amount: 20, category: 'Sold furniture' }
			].map((r) => ({
				...r,
				categoryKind: (r.category === 'Home' ? 'spending' : 'income') as CategoryKind
			}));
			const at = (flows: ('spending' | 'income')[]) =>
				buildView(
					rows,
					accounts,
					catalog,
					state({ groupBy: 'category', flows, categoryNode: 'home' })
				);
			expect(at(['spending']).keys).toEqual(['Home (other)']);
			expect(at(['income']).keys).toEqual(['Sold furniture']);
			expect(at(['spending', 'income']).keys).toEqual(['Sold furniture', 'Home (other)']);
		});
	});
});

it('discovers runtime income categories and reconciles their filters in every period', () => {
	const catalog = [
		...categories,
		{
			id: 'runtime-income',
			name: 'Runtime income',
			kind: 'income' as const,
			icon: 'tabler:coin',
			sort: 30
		},
		{
			id: 'runtime-bonus',
			name: 'Runtime bonus',
			kind: 'income' as const,
			icon: 'tabler:coin',
			sort: 31,
			parentId: 'runtime-income'
		}
	];
	const rows = [
		{
			account_id: 'account-1',
			date: min,
			amount: 120,
			category: 'Runtime bonus',
			categoryKind: 'income' as const
		},
		{
			account_id: 'account-1',
			date: max,
			amount: -20,
			category: 'Runtime income',
			categoryKind: 'income' as const
		},
		{ account_id: 'account-1', date: max, amount: 900 },
		{
			account_id: 'account-1',
			date: max,
			amount: 500,
			internal: true,
			category: 'Runtime income',
			categoryKind: 'income' as const
		}
	];
	for (const bucket of ['day', 'week', 'month', 'year'] as const) {
		for (const presentation of ['chart', 'overview'] as const) {
			const selection = state({
				measure: 'activity',
				groupBy: 'category',
				flows: ['income'],
				bucket,
				presentation,
				activePreset: '',
				dateStart: min,
				dateEnd: max,
				cumulativeChoice: false
			});
			const view = buildView(rows, accounts, catalog, selection);
			expect(view.keys).toContain('Runtime income');
			expect(view.drill.drillable).toContain('Runtime income');
			expect(view.total).toBe(100);
			expect(view.summary.reduce((sum, row) => sum + (row.value ?? 0), 0)).toBe(100);
			expect(view.uncategorized).toBe(1);
			const empty = buildView(rows, accounts, catalog, { ...selection, dateStart: max });
			expect(empty.total).toBe(-20);
			expect(empty.uncategorized).toBe(1);
		}
	}
	expect(rows[2]).not.toHaveProperty('category');
});

it('filters owned flow pieces while preserving refunds, dates, review queue and raw balances', () => {
	const rows = [
		{
			account_id: 'account-1',
			date: min,
			amount: -100,
			name: 'Synthetic shop',
			category: 'Category 1',
			shares: [
				{ date: max, amount: -30, category: 'Category 1', categoryKind: 'spending' as const }
			]
		},
		{
			account_id: 'account-1',
			date: max,
			amount: 5,
			name: 'Synthetic shop',
			category: 'Category 1',
			categoryKind: 'spending' as const
		},
		{ account_id: 'account-1', date: max, amount: -8, name: 'Other shop', category: 'Category 1' },
		{ account_id: 'account-1', date: max, amount: -7, name: 'Synthetic shop' }
	];
	for (const bucket of ['day', 'week', 'month', 'year'] as const) {
		const selection = state({
			activePreset: '',
			dateStart: max,
			dateEnd: max,
			measure: 'activity',
			flows: ['spending'],
			bucket,
			cumulativeChoice: false,
			txnFilter: { field: 'name', operator: 'contains', value: 'synthetic' }
		});
		const view = buildView(rows, accounts, categories, selection);
		expect(view.total).toBe(25);
		expect(view.uncategorized).toBe(1);
		expect(
			buildView(rows, accounts, categories, {
				...selection,
				measure: 'balances',
				cumulativeChoice: true
			}).total
		).toBe(-110);
	}
	const selection = state({
		measure: 'activity',
		flows: ['spending'],
		txnFilter: { field: 'amount', operator: 'min', value: '-50' }
	});
	expect(buildView(rows, accounts, categories, selection).total).toBe(33);
	expect(restore(JSON.stringify(selection)).txnFilter).toEqual(selection.txnFilter);
});

it('does not subtract refundable principal twice when applying transaction filters', () => {
	const rows = [
		{ account_id: 'account-1', date: max, amount: -100, principal: -70, category: 'Category 1' }
	];
	expect(
		buildView(rows, accounts, categories, state({ measure: 'activity', flows: ['spending'] })).total
	).toBe(30);
});

it('composes context and review filters with every grouping and overview without recategorizing', () => {
	const rows = [
		{
			account_id: 'account-1',
			date: max,
			amount: -100,
			group: 'parent',
			shares: [
				{ amount: -30, category: 'Category 1', group: 'owned', categoryKind: 'spending' as const }
			]
		},
		{
			account_id: 'account-1',
			date: max,
			amount: -20,
			group: 'owned',
			category: 'Category 2',
			reviewed_at: '2026-03-31T00:00:00.000Z'
		},
		{ account_id: 'account-1', date: max, amount: -7, group: 'owned' }
	];
	for (const groupBy of ['account', 'bank', 'type', 'asset', 'category'] as const) {
		for (const presentation of ['chart', 'overview'] as const) {
			const selection = state({
				groupBy,
				presentation,
				measure: 'activity',
				flows: ['spending'],
				txnFilter: { field: 'group', operator: 'equals', value: 'owned' }
			});
			const view = buildView(rows, accounts, categories, selection);
			expect(view.total).toBe(50);
			expect(view.summary.reduce((n, r) => n + (r.value ?? 0), 0)).toBe(50);
			expect(view.uncategorized).toBe(1);
			const reviewed = buildView(rows, accounts, categories, {
				...selection,
				txnFilter: { field: 'reviewed_at', operator: 'present', value: '' }
			});
			expect(reviewed.total).toBe(20);
			expect(reviewed.uncategorized).toBe(0);
		}
	}
	expect(rows[2]).not.toHaveProperty('category');
});

it('reconciles By trip with the same flows through every period and overview', () => {
	const rows = [
		{
			source: 'bank',
			source_id: 'one',
			account_id: 'account-1',
			date: '2026-01-03',
			amount: -30,
			category: 'Category 1',
			categoryKind: 'spending' as const
		},
		{
			source: 'bank',
			source_id: 'refund',
			account_id: 'account-1',
			date: '2026-01-04',
			amount: 5,
			category: 'Category 1',
			categoryKind: 'spending' as const
		},
		{
			source: 'bank',
			source_id: 'split',
			account_id: 'account-1',
			date: min,
			amount: -100,
			shares: [
				{
					share_id: 'owned',
					date: '2026-01-03',
					amount: -10,
					category: 'Category 1',
					categoryKind: 'spending' as const
				}
			]
		},
		{
			account_id: 'account-1',
			date: '2026-01-03',
			amount: -900,
			internal: true,
			category: 'Category 1'
		},
		{ account_id: 'account-1', date: '2026-01-03', amount: -7 }
	];
	const tripData = {
		trips: [
			{ id: 't1', name: 'Trip one', intervals: [{ start: min, end: '2026-01-03' }] },
			{ id: 't2', name: 'Trip two', intervals: [{ start: '2026-01-03', end: max }] }
		],
		settlements: {}
	};
	for (const bucket of ['day', 'week', 'month', 'year'] as const)
		for (const presentation of ['chart', 'overview'] as const) {
			const selection = state({
				groupBy: 'trip',
				bucket,
				presentation,
				measure: 'activity',
				flows: ['spending'],
				activePreset: '',
				dateStart: min,
				dateEnd: max,
				cumulativeChoice: false
			});
			const view = buildView(rows, accounts, categories, selection, undefined, [], tripData);
			expect(view.total).toBe(35);
			expect(view.summary.reduce((n, r) => n + (r.value ?? 0), 0)).toBe(35);
			expect(view.tripReviews).toHaveLength(2);
			expect(view.tripReviews.map((r) => r.reference)).toContain('share:owned');
			expect(view.uncategorized).toBe(1);
		}
	expect(setMeasure(state({ groupBy: 'trip' }), 'balances')).toMatchObject({
		groupBy: 'account',
		measure: 'balances'
	});
});

it('conceals raw trip review names, notes and memos while preserving dates and exact identities', () => {
	const data = {
		trips: [
			{ id: 'a', name: 'Trip A', intervals: [{ start: min, end: max }] },
			{ id: 'b', name: 'Trip B', intervals: [{ start: min, end: max }] }
		],
		settlements: {}
	};
	for (const field of ['name', 'note', 'memo'] as const) {
		const rows = [
			{
				source: 'bank',
				source_id: 'expense',
				account_id: 'account-1',
				date: min,
				amount: -12,
				category: 'Category 1',
				categoryKind: 'spending' as const,
				[field]: 'Synthetic merchant 12.00 EUR'
			}
		];
		const selection = state({ groupBy: 'trip', flows: ['spending'] });
		const visible = buildView(rows, accounts, categories, selection, undefined, [], data);
		const hidden = buildView(
			rows,
			accounts,
			categories,
			{ ...selection, hideAmounts: true },
			undefined,
			[],
			data
		);
		expect(visible.tripReviews[0].description).toBe('Synthetic merchant 12.00 EUR');
		expect(hidden.tripReviews[0].description).toBe('Transaction');
		expect(hidden.tripReviews[0]).toMatchObject({
			date: min,
			reference: 'txn:bank:expense',
			candidates: visible.tripReviews[0].candidates
		});
		expect(hidden.total).toBe(visible.total);
		expect(rows[0][field]).toBe('Synthetic merchant 12.00 EUR');
	}
});

it('keeps assigned dated shares and refunds in their own periods without promoting excluded expenses', () => {
	const rows = [
		{
			source: 'bank',
			source_id: 'parent',
			account_id: 'account-1',
			date: min,
			amount: -100,
			shares: [
				{
					share_id: 'owned',
					date: max,
					amount: -20,
					category: 'Category 1',
					categoryKind: 'spending' as const
				}
			]
		},
		{
			source: 'bank',
			source_id: 'refund',
			account_id: 'account-1',
			date: max,
			amount: 5,
			category: 'Category 1',
			categoryKind: 'spending' as const
		},
		{
			source: 'bank',
			source_id: 'excluded',
			account_id: 'account-1',
			date: max,
			amount: -999,
			excluded: true,
			category: 'Category 1'
		}
	];
	const data = {
		trips: [{ id: 'a', name: 'A', intervals: [{ start: min, end: min }] }],
		settlements: {},
		assignments: [
			{
				id: 'share-row',
				piece_kind: 'share' as const,
				txn_source: null,
				txn_source_id: null,
				share_id: 'owned',
				trip_id: 'a'
			},
			{
				id: 'refund-row',
				piece_kind: 'txn' as const,
				txn_source: 'bank',
				txn_source_id: 'refund',
				share_id: null,
				trip_id: 'a'
			},
			{
				id: 'excluded-row',
				piece_kind: 'txn' as const,
				txn_source: 'bank',
				txn_source_id: 'excluded',
				share_id: null,
				trip_id: 'a'
			}
		]
	};
	for (const bucket of ['day', 'week', 'month', 'year'] as const) {
		const selection = state({
			groupBy: 'trip',
			bucket,
			measure: 'activity',
			flows: ['spending'],
			activePreset: '',
			dateStart: max,
			dateEnd: max,
			cumulativeChoice: false
		});
		const view = buildView(rows, accounts, categories, selection, undefined, [], data);
		expect(view.total).toBe(15);
		expect(view.summary.find((r) => r.key === 'trip:id:a')?.value).toBe(15);
		expect(view.tripReviews).toEqual([]);
		const earlier = buildView(
			rows,
			accounts,
			categories,
			{ ...selection, dateStart: min, dateEnd: min },
			undefined,
			[],
			data
		);
		expect(earlier.total).toBe(0);
	}
});

it('reports stale assigned piece identities independently of date and account filters', () => {
	const assignment = (source_id: string) => ({
		id: source_id,
		piece_kind: 'txn' as const,
		txn_source: 'bank',
		txn_source_id: source_id,
		share_id: null,
		trip_id: 'a'
	});
	const rows = [
		{
			source: 'bank',
			source_id: 'eligible',
			account_id: 'account-1',
			date: min,
			amount: -10,
			category: 'Category 1'
		},
		{
			source: 'bank',
			source_id: 'excluded',
			account_id: 'account-1',
			date: min,
			amount: -20,
			category: 'Category 1',
			excluded: true
		}
	];
	const data = {
		trips: [{ id: 'a', name: 'A', intervals: [] }],
		settlements: {},
		assignments: [assignment('eligible'), assignment('excluded'), assignment('deleted')]
	};
	const view = buildView(
		rows,
		accounts,
		categories,
		state({
			groupBy: 'trip',
			flows: ['spending'],
			accountStatuses: ['closed'],
			activePreset: '',
			dateStart: max,
			dateEnd: max
		}),
		undefined,
		[],
		data
	);
	expect(view.staleTripAssignments.map((a) => a.txn_source_id)).toEqual(['excluded', 'deleted']);
	expect(view.total).toBe(0);
});

it('does not offer a parent expense reference as a definitive identity for an old split snapshot', () => {
	const rows = [
		{
			source: 'bank',
			source_id: 'parent',
			account_id: 'account-1',
			date: min,
			amount: -30,
			shares: [{ date: min, amount: -10, category: 'Category 1' }]
		}
	];
	const data = {
		trips: [
			{ id: 'a', name: 'A', intervals: [{ start: min, end: max }] },
			{ id: 'b', name: 'B', intervals: [{ start: min, end: max }] }
		],
		settlements: {}
	};
	const view = buildView(
		rows,
		accounts,
		categories,
		state({ groupBy: 'trip', flows: ['spending'] }),
		undefined,
		[],
		data
	);
	expect(view.tripReviews[0].reference).toBe('Share reference unavailable');
});

it('keeps trip-unavailable money distinct from unassigned and respects trip series filters', () => {
	const rows = [
		{
			source: 'bank',
			source_id: 'x',
			account_id: 'account-1',
			date: min,
			amount: -10,
			category: 'Category 1',
			categoryKind: 'spending' as const
		}
	];
	const selection = state({ groupBy: 'trip', flows: ['spending'] });
	const missing = buildView(rows, accounts, categories, selection);
	expect(missing.total).toBe(10);
	expect(missing.keys).toContain('trip:unavailable');
	expect(missing.tripReviews).toEqual([]);
	const data = {
		trips: [
			{ id: 'a', name: 'A', intervals: [{ start: min, end: max }] },
			{ id: 'b', name: 'B', intervals: [{ start: min, end: max }] }
		],
		settlements: {}
	};
	const filtered = buildView(
		[...rows, { ...rows[0], source_id: 'refund', date: max, amount: 2 }],
		accounts,
		categories,
		{ ...selection, hidden: { ...selection.hidden, trip: ['trip:ambiguous'] } },
		undefined,
		[],
		{ ...data, settlements: { 'bank:refund': ['a'] } }
	);
	expect(filtered.total).toBe(-2);
	expect(filtered.tripReviews).toEqual([]);
});
it('groups accountless owned shares with their trips while keeping source filters intact', () => {
	const rows = [
		{
			standalone: true,
			share_id: 'friend',
			account_id: null,
			date: min,
			amount: -4,
			category: 'Category 1'
		},
		{
			standalone: true,
			fundedBy: 'points',
			source: 'rewards',
			source_id: 'valuation',
			account_id: null,
			date: min,
			amount: -6,
			category: 'Category 1'
		}
	];
	const data = {
		trips: [{ id: 'a', name: 'A', intervals: [{ start: min, end: max }] }],
		settlements: {}
	};
	expect(
		buildView(
			rows,
			accounts,
			categories,
			state({ groupBy: 'trip', flows: ['spending'] }),
			undefined,
			[],
			data
		).total
	).toBe(10);
	expect(
		buildView(
			rows,
			accounts,
			categories,
			state({ groupBy: 'trip', flows: ['spending'], balanceSources: ['accounts'] }),
			undefined,
			[],
			data
		).total
	).toBe(4);
	expect(
		buildView(
			rows,
			accounts,
			categories,
			state({ groupBy: 'trip', flows: ['spending'], balanceSources: ['rewards'] }),
			undefined,
			[],
			data
		).total
	).toBe(6);
});

it('drops parent support income from flow views only when the toggle is on', () => {
	const catalog = [
		...categories,
		{
			id: 'parents-support',
			name: "Parents' support",
			kind: 'income' as const,
			icon: 'tabler:home',
			sort: 90
		},
		{
			id: 'parents-support-rent',
			name: 'Rent support',
			kind: 'income' as const,
			icon: 'tabler:home',
			sort: 91,
			parentId: 'parents-support'
		},
		{ id: 'rent', name: 'Rent', kind: 'spending' as const, icon: 'tabler:home', sort: 92 }
	];
	const rows = [
		{ account_id: 'account-1', date: min, amount: 1000, category: 'Rent support' },
		{ account_id: 'account-1', date: min, amount: 50, category: "Parents' support" },
		{ account_id: 'account-1', date: min, amount: -1000, category: 'Rent' }
	];
	const s = state({ measure: 'activity', flows: ['spending', 'income'] });
	expect(buildView(rows, accounts, catalog, s).total).toBe(50);
	expect(buildView(rows, accounts, catalog, { ...s, excludeParentSupport: true }).total).toBe(
		-1000
	);
	expect(
		buildView(rows, accounts, catalog, { ...s, flows: ['spending'], excludeParentSupport: true })
			.total
	).toBe(1000);
	// Balances keep the real ledger effect.
	expect(
		buildView(rows, accounts, catalog, {
			...state({ cumulativeChoice: true }),
			excludeParentSupport: true
		}).total
	).toBe(50);
});

it('persists the parent support toggle', () => {
	const store = new Map<string, string>();
	const storage = {
		getItem: (k: string) => store.get(k) ?? null,
		setItem: (k: string, v: string) => void store.set(k, v)
	};
	expect(readControls(storage, min, max).excludeParentSupport).toBe(false);
	writeControls(storage, { ...readControls(storage, min, max), excludeParentSupport: true });
	expect(readControls(storage, min, max).excludeParentSupport).toBe(true);
});

it('persists the percent scale and a valid tax definition, dropping a malformed one', () => {
	const tax = { incomeIds: ['pay'], taxIds: ['levy'], refundIds: [], excludeIds: [] };
	expect(state({}).scale).toBe('amount');
	expect(state({}).taxLens).toBeNull();
	const saved = state({ scale: 'percent', taxLens: tax, taxOnly: true });
	expect([saved.scale, saved.taxLens, saved.taxOnly]).toEqual(['percent', tax, true]);
	const broken = restore(JSON.stringify({ taxLens: { incomeIds: [] }, taxOnly: true }));
	expect([broken.taxLens, broken.taxOnly]).toEqual([null, false]);
});

it('narrows flows to taxable income and taxes and reports the yearly rate', () => {
	const kinds = { Pay: 'income', Gift: 'income', Levy: 'spending', Food: 'spending' } as const;
	const catalog = Object.entries(kinds).map(([name, kind], sort) => ({
		id: name.toLowerCase(),
		name,
		kind,
		icon: 'tabler:tag',
		sort
	}));
	const rows = Object.keys(kinds).map((name, i) => ({
		account_id: 'account-1',
		date: min,
		amount: [1000, 300, -200, -50][i],
		category: name,
		categoryKind: kinds[name as keyof typeof kinds]
	}));
	const s = state({
		measure: 'activity',
		groupBy: 'category',
		bucket: 'year',
		taxLens: { incomeIds: ['pay'], taxIds: ['levy'], refundIds: [], excludeIds: [] },
		taxOnly: true
	});
	const view = buildView(rows, accounts, catalog, s);
	expect(view.data.series.map((x) => x.key).sort()).toEqual(['Levy', 'Pay']);
	expect(view.total).toBe(800);
	expect(view.taxYears).toEqual([
		{ year: min.slice(0, 4), income: 1000, taxes: 200, refunds: 0, rate: 0.2 }
	]);
	const off = buildView(rows, accounts, catalog, { ...s, taxOnly: false });
	expect([off.total, off.taxYears]).toEqual([1050, undefined]);
	expect(buildView(rows, accounts, catalog, { ...s, bucket: 'month' }).taxYears).toBeUndefined();
	// Balances keep every ledger row.
	expect(
		buildView(rows, accounts, catalog, { ...s, measure: 'balances', groupBy: 'account' }).total
	).toBe(1050);
});

it('rules cover every category and merchant combination, a category takes its subcategories, and rules persist', () => {
	const rows = [
		{
			account_id: 'account-1',
			date: max,
			amount: -10,
			category: 'Category 1',
			merchant: 'Shop A',
			merchantId: 'm-a'
		},
		{
			account_id: 'account-1',
			date: max,
			amount: -20,
			category: 'Category 1',
			merchant: 'Shop B',
			merchantId: 'm-b'
		},
		{ account_id: 'account-1', date: max, amount: -40, category: 'Category 1' },
		{
			account_id: 'account-1',
			date: max,
			amount: -80,
			category: 'Category 2',
			merchant: 'Shop A',
			merchantId: 'm-a'
		},
		{
			account_id: 'account-1',
			date: '2025-06-01',
			amount: -1,
			category: 'Category 2',
			merchant: 'Old',
			merchantId: 'm-old'
		}
	];
	const base: Parameters<typeof state>[0] = {
		measure: 'activity',
		flows: ['spending'],
		groupBy: 'category',
		activePreset: '',
		dateStart: min,
		dateEnd: max
	};
	const tree = [
		...categories,
		{
			id: 'sub',
			name: 'Sub 1',
			kind: 'spending' as const,
			icon: 'tabler:bolt',
			sort: 15,
			parentId: 'one'
		}
	];
	rows[2] = { ...rows[2], category: 'Sub 1' };
	const total = (rules: unknown[], join = 'and') =>
		buildView(rows, accounts, tree, state({ ...base, txnRules: { join, rules } as never })).total;
	const rule = (field: string, operator: string, values: string[] = []) => ({
		field,
		operator,
		value: '',
		values
	});
	const all = buildView(rows, accounts, tree, state(base));
	expect(all.total).toBe(150);
	expect(all.filterValues.merchant).toEqual(['Old', 'Shop A', 'Shop B']);
	// Category options come in tree order with their depth, ancestors included.
	expect(all.filterValues.category).toEqual(['Category 1', 'Sub 1', 'Category 2']);
	expect(all.categoryDepth).toEqual({ 'Category 1': 0, 'Sub 1': 1, 'Category 2': 0 });
	// A category takes its subcategories: whole Category 1 minus Shop B is 10 + 40.
	expect(
		total([rule('category', 'any', ['Category 1']), rule('merchant', 'none', ['Shop B'])])
	).toBe(50);
	expect(total([rule('category', 'none', ['Category 1'])])).toBe(80);
	expect(total([rule('category', 'any', ['Sub 1'])])).toBe(40);
	// Only unassigned merchants.
	expect(total([rule('merchant', 'missing')])).toBe(40);
	// Two merchants from two categories via an Or of groups.
	const rules = state({
		...base,
		txnRules: {
			join: 'or',
			rules: [
				{
					join: 'and',
					rules: [rule('category', 'any', ['Category 1']), rule('merchant', 'any', ['Shop B'])]
				},
				{
					join: 'and',
					rules: [rule('category', 'any', ['Category 2']), rule('merchant', 'any', ['Shop A'])]
				}
			]
		} as never
	});
	expect(buildView(rows, accounts, tree, rules).total).toBe(100);
	expect(restore(JSON.stringify(rules)).txnRules).toEqual(rules.txnRules);
	// Bogus saved rules are dropped, not trusted.
	expect(
		restore(JSON.stringify({ txnRules: { join: 'x', rules: [{ field: 'nope' }, 4] } })).txnRules
	).toEqual({ join: 'and', rules: [] });
});
