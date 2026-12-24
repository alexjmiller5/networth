import { isCashbackRedemption } from './trips';
import { cashbackBars, type PurchaseCashback } from './cashback';
import {
	assignmentMatches,
	tripFor,
	tripKey,
	tripLabel,
	AMBIGUOUS_TRIP,
	UNASSIGNED_TRIP,
	UNAVAILABLE_TRIP,
	type TripData
} from './trips';
import {
	matchesTransaction,
	matchesGroup,
	fieldValue,
	LIST_FIELDS,
	type FilterGroup,
	TRANSACTION_FIELDS,
	FILTER_OPERATORS,
	type TransactionFilter
} from './transactionFilter';
import type {
	Account,
	AccountCoverage,
	AssetClass,
	Category,
	CategoryKind,
	GroupBy,
	Txn
} from './types';
import type { AccountValuation } from './valuation';
import { parseTaxLens, taxRole, taxYears, type TaxLens } from './tax';
import { addDays, clampRange, getPresetRange, PRESET_LABELS, type PresetLabel } from './presets';
import {
	categoryTree,
	drillKey,
	isCategoryId,
	levelKeys,
	lineage,
	ownerOf,
	type CategoryTree
} from './categoryTree';
import {
	accumulate,
	accountGroup,
	balanceType,
	BALANCE_TYPE_LABELS,
	type BalanceType,
	assetClass,
	bucketize,
	deriveBalances,
	differentiate,
	flowPieces,
	flowSeries,
	groupSeries,
	netTotals,
	rollingAverage,
	type StackedSeries,
	type Bucket
} from './series';

export const STORAGE_KEY = 'networth-ui';
export const GROUPS = [
	'account',
	'bank',
	'type',
	'asset',
	'balance_type',
	'category',
	'trip'
] as const;
export const FRIEND_PAID = 'friend-paid';
export const REWARDS_PAID = 'rewards-paid';
export const BENEFITS_PAID = 'benefits-paid';
export const ASSET_CLASSES: AssetClass[] = ['cash', 'investments', 'deposits'];
export const ACCOUNT_STATUSES = ['open', 'closed'] as const;
/** Catalog root of money from parents; the toggle removes it and its children. */
export const PARENT_SUPPORT_ID = 'parents-support';
export const BALANCE_SOURCES = ['accounts', 'rewards'] as const;
/** The dashboard's one vocabulary for account filters, shared by menus and summaries. */
export const STATUS_LABELS = { open: 'Open', closed: 'Closed' } as const;
export const CLASS_LABELS: Record<AssetClass, string> = {
	cash: 'Cash',
	investments: 'Investments',
	deposits: 'Deposits'
};
export const SOURCE_LABELS = {
	accounts: 'Bank & investment accounts',
	rewards: 'Wallets & rewards'
} as const;
/** One measure choice: balances, or a flow direction (net = spending and income). */
export type Measure = 'balances' | 'net' | 'spending' | 'income';
export const REWARD_MEASURES = ['purchases', 'activity', 'statements', 'rate', 'balances'] as const;
export type RewardMeasure = (typeof REWARD_MEASURES)[number];
export interface RewardFilters {
	centsPerPoint?: number;
	cashAccounts: string[] | null;
	component: string | null;
	measure: RewardMeasure;
	lens: 'units' | 'dollars';
	hidden: Record<RewardMeasure, string[]>;
}
export interface Controls {
	showCashback: boolean;
	chartData: 'money' | 'rewards';
	rewardFilters: RewardFilters;
	hideAmounts: boolean;
	showAverage: boolean;
	showMarkers: boolean;
	txnFilter: TransactionFilter;
	/** Further rules joined with txnFilter (the root group's first rule). */
	txnRules: FilterGroup;
	presentation: 'chart' | 'overview';
	accountStatuses: ('open' | 'closed')[];
	assetClassFilter: AssetClass[];
	balanceSources: ('accounts' | 'rewards')[];
	measure: 'balances' | 'activity';
	activePreset: PresetLabel | '';
	dateStart: string;
	dateEnd: string;
	bucket: Bucket;
	groupBy: GroupBy;
	balanceGroup?: BalanceType;
	kind: 'bar' | 'area' | 'line';
	flows: ('spending' | 'income')[];
	cumulativeChoice: boolean | null;
	hidden: Record<Exclude<GroupBy, 'trip' | 'balance_type'>, string[]> & {
		trip?: string[];
		balance_type?: string[];
	};
	/** Open category in the category drill-down ('' = top level): a catalog id,
	 * checked against the live tree when the view is built. */
	categoryNode: string;
	excludedCategoryId?: string;
	/** Drop Parents' support income (and its children) from flow views. */
	excludeParentSupport: boolean;
	/** Plot each bucket as shares of its total instead of amounts; tooltips carry both. */
	scale: 'amount' | 'percent';
	/** Owner-defined tax roles; a saved view supplies them. */
	taxLens: TaxLens | null;
	/** Narrow flow views to taxable income and taxes. Needs a tax definition. */
	taxOnly: boolean;
}
const record = (v: unknown): Record<string, unknown> =>
	v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
function restoreGroup(v: unknown, depth: number): FilterGroup {
	const g = record(v);
	const rules = Array.isArray(g.rules) ? g.rules : [];
	return {
		join: g.join === 'or' ? 'or' : 'and',
		rules: rules.flatMap((r): FilterGroup['rules'] => {
			const x = record(r);
			if ('rules' in x) return depth < 3 ? [restoreGroup(x, depth + 1)] : [];
			if (!Object.hasOwn(TRANSACTION_FIELDS, String(x.field))) return [];
			if (!Object.hasOwn(FILTER_OPERATORS, String(x.operator))) return [];
			return [
				{
					field: x.field as TransactionFilter['field'],
					operator: x.operator as TransactionFilter['operator'],
					value: typeof x.value === 'string' ? x.value : '',
					values: strings(x.values)
				}
			];
		})
	};
}
const strings = (v: unknown): string[] =>
	Array.isArray(v) && v.every((s) => typeof s === 'string') ? [...new Set(v)] : [];
const parse = (raw: string | null): unknown => {
	try {
		return JSON.parse(raw ?? '{}');
	} catch {
		return null;
	}
};
const choice = <T extends string>(saved: unknown, choices: readonly T[], fallback: T): T =>
	choices.includes(saved as T) ? (saved as T) : fallback;
const PARAMS = [
	'preset',
	'start',
	'end',
	'bucket',
	'group',
	'chart',
	'flows',
	'cum',
	'hide',
	...GROUPS.map((g) => `hide.${g}`)
];

/** Remove dashboard state from existing links without disturbing other URL parameters. */
export function clearControlParams(params: URLSearchParams): URLSearchParams {
	const clean = new URLSearchParams(params);
	for (const key of PARAMS) clean.delete(key);
	return clean;
}

export function readControls(
	storage: Pick<Storage, 'getItem'> | undefined,
	min: string,
	max: string
): Controls {
	let saved: Record<string, unknown> = {};
	try {
		saved = record(parse(storage?.getItem(STORAGE_KEY) ?? null));
	} catch {
		/* Storage may be disabled. */
	}
	const groupBy = choice(saved.groupBy, GROUPS, 'account');
	const activePreset = choice(saved.activePreset, [...PRESET_LABELS, ''], '90D');
	const custom = activePreset === '';
	const range = custom
		? clampRange(saved.dateStart, saved.dateEnd, min, max)
		: getPresetRange(activePreset as PresetLabel, min, max);
	const validFlows = (v: unknown): v is Controls['flows'] =>
		Array.isArray(v) && v.length > 0 && v.every((f) => f === 'spending' || f === 'income');
	const flows = validFlows(saved.flows)
		? [...new Set(saved.flows)]
		: (['spending', 'income'] as Controls['flows']);
	const accountStatuses = strings(saved.accountStatuses).filter(
		(s): s is 'open' | 'closed' => s === 'open' || s === 'closed'
	);
	const classes = (v: unknown) =>
		strings(v).filter((s): s is AssetClass => ASSET_CLASSES.includes(s as AssetClass));
	// Older saves predate Deposits: their full selection meant every class.
	const legacy = classes(saved.assetClasses);
	const assetClassFilter = classes(saved.assetClassFilter).length
		? classes(saved.assetClassFilter)
		: legacy.length && !(legacy.includes('cash') && legacy.includes('investments'))
			? legacy
			: ASSET_CLASSES;
	const balanceSources = strings(saved.balanceSources).filter(
		(s): s is 'accounts' | 'rewards' => s === 'accounts' || s === 'rewards'
	);
	const savedHidden = record(saved.hidden);
	const hidden = Object.fromEntries(
		GROUPS.map((g) => [g, strings(savedHidden[g])])
	) as Controls['hidden'];
	if (!('hidden' in saved)) hidden[groupBy] = strings(saved.excluded);
	const filter = record(saved.txnFilter);
	const reward = record(saved.rewardFilters);
	const taxLens = parseTaxLens(saved.taxLens);
	const rewardHidden = record(reward.hidden);
	return {
		showCashback: saved.showCashback === true,
		chartData: choice(saved.chartData, ['money', 'rewards'], 'money'),
		rewardFilters: {
			centsPerPoint:
				typeof reward.centsPerPoint === 'number' &&
				Number.isFinite(reward.centsPerPoint) &&
				reward.centsPerPoint > 0
					? reward.centsPerPoint
					: undefined,
			cashAccounts: Array.isArray(reward.cashAccounts) ? strings(reward.cashAccounts) : null,
			component: typeof reward.component === 'string' ? reward.component : null,
			measure: choice(reward.measure, REWARD_MEASURES, 'purchases'),
			lens: choice(reward.lens, ['units', 'dollars'], 'units'),
			hidden: {
				purchases: strings(rewardHidden.purchases).filter(
					(key) => key === 'regular' || key === 'bonus'
				),
				activity: strings(rewardHidden.activity),
				statements: strings(rewardHidden.statements),
				rate: strings(rewardHidden.rate),
				balances: strings(rewardHidden.balances)
			}
		},
		txnFilter: {
			field: choice(
				filter.field,
				Object.keys(TRANSACTION_FIELDS) as TransactionFilter['field'][],
				'name'
			),
			operator: choice(
				filter.operator,
				Object.keys(FILTER_OPERATORS) as TransactionFilter['operator'][],
				'contains'
			),
			value: typeof filter.value === 'string' ? filter.value : '',
			values: strings(filter.values)
		},
		txnRules: restoreGroup(saved.txnRules, 0),
		hideAmounts: saved.hideAmounts === true,
		excludeParentSupport: saved.excludeParentSupport === true,
		scale: choice(saved.scale, ['amount', 'percent'], 'amount'),
		taxLens,
		taxOnly: !!taxLens && saved.taxOnly === true,
		showAverage: saved.showAverage === true,
		showMarkers: saved.showMarkers !== false,
		presentation: choice(saved.presentation, ['chart', 'overview'], 'chart'),
		accountStatuses: accountStatuses.length
			? accountStatuses
			: saved.includeClosed === false
				? ['open']
				: ['open', 'closed'],
		assetClassFilter,
		balanceSources: balanceSources.length ? balanceSources : ['accounts', 'rewards'],
		measure:
			groupBy === 'category' || groupBy === 'trip'
				? 'activity'
				: choice(
						saved.measure,
						['balances', 'activity'],
						flows.length === 1 ? 'activity' : 'balances'
					),
		activePreset: custom ? '' : activePreset,
		dateStart: range.start,
		dateEnd: range.end,
		bucket: choice(saved.bucket, ['day', 'week', 'month', 'year'], 'day'),
		groupBy,
		balanceGroup:
			typeof saved.balanceGroup === 'string' &&
			Object.hasOwn(BALANCE_TYPE_LABELS, saved.balanceGroup)
				? (saved.balanceGroup as BalanceType)
				: undefined,
		kind: choice(saved.kind, ['bar', 'area', 'line'], 'bar'),
		flows,
		cumulativeChoice: typeof saved.cumulativeChoice === 'boolean' ? saved.cumulativeChoice : null,
		hidden,
		categoryNode: typeof saved.categoryNode === 'string' ? saved.categoryNode : '',
		excludedCategoryId: isCategoryId(saved.excludedCategoryId)
			? saved.excludedCategoryId
			: undefined
	};
}

export function writeControls(
	storage: Pick<Storage, 'setItem'> | undefined,
	state: Controls
): boolean {
	if (!storage) return false;
	try {
		storage.setItem(STORAGE_KEY, JSON.stringify(state));
		return true;
	} catch {
		return false;
	}
}

/** Toggle one choice of a multiselect, kept in canonical order; an empty selection means all. */
export function toggleChoice<T>(selected: readonly T[], item: T, all: readonly T[]): T[] {
	const next = all.filter((a) => (a === item ? !selected.includes(a) : selected.includes(a)));
	return next.length ? next : [...all];
}

export function measureOf(state: Pick<Controls, 'measure' | 'flows'>): Measure {
	if (state.measure === 'balances') return 'balances';
	return state.flows.length === 1 ? state.flows[0] : 'net';
}

/** The control changes one measure choice makes; balances cannot group by category. */
export function setMeasure(
	state: Pick<Controls, 'groupBy'>,
	measure: Measure
): Partial<Pick<Controls, 'measure' | 'flows' | 'groupBy'>> {
	if (measure === 'balances')
		return state.groupBy === 'category' || state.groupBy === 'trip'
			? { measure: 'balances', groupBy: 'account' }
			: { measure: 'balances' };
	return {
		measure: 'activity',
		flows: measure === 'net' ? ['spending', 'income'] : [measure]
	};
}

/** Category and trip grouping require a flow. Compatible grouping changes keep the measure. */
export function selectDashboardGroup(state: Controls, groupBy: GroupBy): Controls {
	const requiresFlow = groupBy === 'category' || groupBy === 'trip';
	return {
		...state,
		...(requiresFlow && state.measure === 'balances' ? setMeasure(state, 'net') : {}),
		groupBy
	};
}

/** Names for the per-bucket and running-total choices: levels change, flows add up. */
export function totalLabels(isFlow: boolean, bucket: Bucket) {
	return isFlow
		? { bucket: `Per ${bucket}`, cumulative: 'Running total' }
		: { bucket: `Change per ${bucket}`, cumulative: 'Closing balance' };
}

/** Trigger summary for the account filter: only the narrowed choices are named. */
export function accountFilter(
	state: Pick<Controls, 'accountStatuses' | 'assetClassFilter' | 'balanceSources'>
) {
	const parts: string[] = [];
	if (state.accountStatuses.length < ACCOUNT_STATUSES.length)
		parts.push(STATUS_LABELS[state.accountStatuses[0]]);
	if (state.assetClassFilter.length < ASSET_CLASSES.length)
		parts.push(
			state.assetClassFilter
				.map((c, i) => (i ? CLASS_LABELS[c].toLowerCase() : CLASS_LABELS[c]))
				.join(' & ')
		);
	if (state.balanceSources.length < BALANCE_SOURCES.length)
		parts.push(SOURCE_LABELS[state.balanceSources[0]]);
	return { label: parts.length ? parts.join(' · ') : 'All accounts', narrowed: parts.length > 0 };
}

/** Whether any category in `id`'s subtree can carry the flow (transfers never do). */
function carries(tree: CategoryTree, id: string, kinds: Set<CategoryKind>): boolean {
	const seen = new Set<string>();
	const walk = (c: Category): boolean => {
		if (seen.has(c.id)) return false;
		seen.add(c.id);
		return kinds.has(c.kind) || (tree.children.get(c.id) ?? []).some(walk);
	};
	const category = tree.byId.get(id);
	return !!category && walk(category);
}

export function toggleHidden(
	hidden: Controls['hidden'],
	group: GroupBy,
	key: string,
	applicable: string[]
): Controls['hidden'] {
	const current = hidden[group] ?? [];
	let next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
	if (applicable.length && applicable.every((k) => next.includes(k)))
		next = next.filter((k) => !applicable.includes(k));
	return { ...hidden, [group]: next };
}

/** The chart, headline, dropdown and legend all consume the same view. */
export function buildView(
	txns: Txn[],
	accounts: Account[],
	categories: Category[],
	state: Controls,
	coverage?: AccountCoverage[],
	valuations: AccountValuation[] = [],
	tripData?: TripData,
	purchaseCashback?: PurchaseCashback[]
) {
	const ledger = txns;
	const ownedPieces =
		state.groupBy === 'trip' && tripData?.assignments?.length
			? flowPieces(txns).filter((t) => t.category && t.categoryKind !== 'transfer')
			: [];
	const staleTripAssignments =
		state.groupBy === 'trip'
			? (tripData?.assignments ?? []).filter(
					(a) => a.trip_id !== null && !ownedPieces.some((t) => assignmentMatches(a, t))
				)
			: [];
	accounts = accounts.filter(
		(a) =>
			state.accountStatuses.includes(a.closed ? 'closed' : 'open') &&
			state.assetClassFilter.includes(assetClass(a)) &&
			state.balanceSources.includes(a.type === 'stored_value' ? 'rewards' : 'accounts') &&
			(state.measure !== 'balances' || !state.balanceGroup || balanceType(a) === state.balanceGroup)
	);
	const ids = new Set(accounts.map((a) => a.id));
	txns = txns.filter((t) =>
		t.standalone
			? state.accountStatuses.includes('open') &&
				state.assetClassFilter.includes('cash') &&
				state.balanceSources.includes(t.fundedBy || t.benefitPaid ? 'rewards' : 'accounts')
			: ids.has(t.account_id ?? '')
	);
	const { groupBy, bucket, dateStart: start, dateEnd: end } = state;
	const mode = state.flows.length === 1 ? state.flows[0] : 'signed';
	const isFlow = state.measure === 'activity' || groupBy === 'category' || groupBy === 'trip';
	const tree = categoryTree(categories);
	const excludedId = isFlow && mode === 'spending' ? state.excludedCategoryId : undefined;
	const excludedRoot = excludedId ? tree.byId.get(excludedId) : undefined;
	const excludedCategory = excludedRoot?.kind === 'spending' ? excludedRoot : undefined;
	const categoryExclusionUnavailable = !!excludedId && !excludedCategory;
	const excludedCategoryIds = new Set(
		excludedCategory
			? categories
					.filter((c) => lineage(tree, c.id).some((ancestor) => ancestor.id === excludedId))
					.map((c) => c.id)
			: []
	);
	const supportIds = new Set(
		state.excludeParentSupport
			? categories
					.filter((c) => lineage(tree, c.id).some((a) => a.id === PARENT_SUPPORT_ID))
					.map((c) => c.id)
			: []
	);
	const taxLens = isFlow && state.taxOnly ? state.taxLens : null;
	const filterCtx = {
		accounts: new Map(accounts.map((a) => [a.id, a])),
		categoryLineage: (name: string) => {
			const c = tree.byName.get(name);
			return c ? lineage(tree, c.id).map((x) => x.name) : [name];
		}
	};
	// Rule value pickers list what the unfiltered flow ledger holds.
	const filterValues: Record<string, string[]> = {};
	const categoryDepth: Record<string, number> = {};
	if (isFlow) {
		const seen = Object.fromEntries(LIST_FIELDS.map((f) => [f, new Set<string>()]));
		for (const t of flowPieces(txns))
			for (const f of LIST_FIELDS) {
				const v = fieldValue(t, f, filterCtx);
				if (v != null && v !== '') seen[f].add(String(v));
			}
		for (const f of LIST_FIELDS) filterValues[f] = [...seen[f]].sort((a, b) => a.localeCompare(b));
		// Categories list in catalog tree order, ancestors of used ones included.
		const used = new Set([...seen.category].flatMap(filterCtx.categoryLineage));
		const walk = (parent: string, depth: number): string[] =>
			(tree.children.get(parent) ?? []).flatMap((c) => {
				if (!used.has(c.name)) return [];
				categoryDepth[c.name] = depth;
				return [c.name, ...walk(c.id, depth + 1)];
			});
		const ordered = walk('', 0);
		filterValues.category = [
			...ordered,
			...filterValues.category.filter((n) => !(n in categoryDepth))
		];
	}
	// Filter owned pieces after splitting, never remove raw ledger balance effects.
	if (isFlow)
		txns = flowPieces(txns)
			.filter(
				(t) =>
					!categoryExclusionUnavailable &&
					(!taxLens || !t.category || taxRole(tree, taxLens, t.category)) &&
					!supportIds.has(tree.byName.get(t.category ?? '')?.id ?? '') &&
					(!excludedCategory ||
						!excludedCategoryIds.has(tree.byName.get(t.category ?? '')?.id ?? '')) &&
					matchesGroup(
						t,
						{ join: state.txnRules.join, rules: [state.txnFilter, ...state.txnRules.rules] },
						filterCtx
					)
			)
			.map((t) => ({ ...t, principal: undefined }));

	const cumulative = state.presentation === 'overview' || (state.cumulativeChoice ?? !isFlow);
	const accountOf = new Map(accounts.map((a) => [a.id, a]));
	// Grouped by category, rows roll up to the open node's children (top level: roots).
	// Only categories whose kind the selected flow can carry are listed or opened.
	const kinds = new Set<CategoryKind>(
		mode === 'signed' ? ['spending', 'income', 'unknown'] : [mode, 'unknown']
	);
	const categoryScopes =
		groupBy === 'category'
			? [...tree.children.keys()]
					.filter((id) => id && !excludedCategoryIds.has(id) && carries(tree, id, kinds))
					.map((id) => ({
						id,
						label: lineage(tree, id)
							.map((category) => category.name)
							.join(' › ')
					}))
					.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
			: [];
	const merchantNames = new Map<string, string>();
	// A merchant is a second dimension. Offer it at every populated level, including leaves.
	if (groupBy === 'category') {
		const parents = new Set<string>();
		for (const t of flowPieces(ledger)) {
			const c = tree.byName.get(t.category ?? '');
			if (t.merchant && t.merchantId && c && kinds.has(c.kind) && !excludedCategoryIds.has(c.id)) {
				merchantNames.set('merchant:' + t.merchantId, t.merchant);
				for (const parent of lineage(tree, c.id)) parents.add(parent.id);
			}
		}
		if (parents.size) {
			categoryScopes.push({ id: 'merchant:', label: 'All merchants' });
			for (const id of parents) {
				const label = lineage(tree, id)
					.map((c) => c.name)
					.join(' › ');
				categoryScopes.push({ id: 'merchant:' + id, label: label + ' › Merchants' });
			}
			categoryScopes.sort((a, b) => a.label.localeCompare(b.label));
		}
	}
	const node = categoryScopes.some(({ id }) => id === state.categoryNode) ? state.categoryNode : '';
	const merchantMode = node.startsWith('merchant:');
	const scope = merchantMode ? node.slice('merchant:'.length) : node;
	const path = scope ? lineage(tree, scope) : [];
	if (merchantMode)
		path.push({
			id: node,
			name: scope ? 'Merchants' : 'All merchants',
			kind: 'spending',
			sort: 0,
			icon: 'tabler:building-store'
		});
	const tripOf = (txn: Txn) => {
		const category = tree.byName.get(txn.category ?? '');
		const root = category ? lineage(tree, category.id)[0]?.name : undefined;
		return tripFor(
			txn,
			tripData,
			!isCashbackRedemption(txn) && root !== 'Jobs' && root !== 'Gifts'
		);
	};
	const keyOf = (t: Txn) => {
		if (groupBy === 'trip') return tripOf(t).key;
		if (merchantMode) {
			const c = tree.byName.get(t.category ?? '');
			if (!c || (scope && !lineage(tree, c.id).some((a) => a.id === scope))) return undefined;
			return 'merchant:' + (t.merchantId ?? '');
		}
		if (groupBy === 'category') return t.category && drillKey(tree, node, t.category);
		if (t.standalone)
			return t.benefitPaid ? BENEFITS_PAID : t.fundedBy ? REWARDS_PAID : FRIEND_PAID;
		const account = accountOf.get(t.account_id ?? '');
		return account ? accountGroup(account, groupBy) : undefined;
	};
	// Deposits are evidenced principal, not reconciled ledgers, so they have no coverage row.
	// Investments chart their market valuation, unavailable days included as gaps.
	const valued = new Set(valuations.map((v) => v.account_id));
	const verified = coverage
		? accounts.filter(
				(a) =>
					assetClass(a) === 'deposits' ||
					valued.has(a.id) ||
					coverage.some(
						(c) => c.account_id === a.id && c.status === 'verified' && c.basis === 'money'
					)
			)
		: accounts;
	const makeBase = (from: string, to: string, unit: Bucket): StackedSeries => {
		if (isFlow) return flowSeries(txns, from, to, unit, keyOf, mode);
		const levels = bucketize(
			groupSeries(
				deriveBalances(txns, verified, from, to, undefined, valuations),
				verified,
				groupBy
			),
			unit
		);
		if (cumulative) return levels;
		const before = addDays(from, -1);
		const initial = groupSeries(
			deriveBalances(txns, verified, before, before, undefined, valuations),
			verified,
			groupBy
		);
		return differentiate(levels, new Map(initial.series.map((s) => [s.key, s.data[0]])));
	};
	const base = makeBase(start, end, bucket);
	const registry =
		groupBy === 'trip'
			? [
					...(tripData?.trips ?? []).map((t) => tripKey(t.id)),
					UNASSIGNED_TRIP,
					AMBIGUOUS_TRIP,
					...(!tripData || tripData.unavailable ? [UNAVAILABLE_TRIP] : [])
				]
			: groupBy === 'category'
				? merchantMode
					? []
					: levelKeys(
							tree,
							node,
							new Set(flowPieces(txns).flatMap((t) => (t.category ? [t.category] : [])))
						).filter((k) => {
							// A parent's own key holds only its own rows, so only its own kind counts.
							const c = tree.byName.get(ownerOf(k))!;
							return (
								!excludedCategoryIds.has(c.id) &&
								(k === c.name ? carries(tree, c.id, kinds) : kinds.has(c.kind))
							);
						})
				: [
						...new Set(
							[...accounts]
								.sort((a, b) => a.id.localeCompare(b.id))
								.map((a) => accountGroup(a, groupBy))
						)
					];
	if (groupBy !== 'category' && groupBy !== 'trip') {
		if (txns.some((t) => t.standalone && !t.fundedBy && !t.benefitPaid)) registry.push(FRIEND_PAID);
		if (txns.some((t) => t.fundedBy)) registry.push(REWARDS_PAID);
		if (txns.some((t) => t.benefitPaid)) registry.push(BENEFITS_PAID);
	}
	const keys = [
		...new Set([
			...(categoryExclusionUnavailable ? [] : registry),
			...base.series
				.map((s) => s.key)
				.filter((k) => !registry.includes(k))
				.sort()
		])
	];
	const currentZeros = new Set<string>();
	// A flat closed account has a current value without implying historical prices.
	if (!isFlow && state.presentation === 'overview') {
		for (const account of accounts) {
			const checkpoint = coverage?.find((c) => c.account_id === account.id);
			if (
				account.closed &&
				checkpoint?.status === 'verified-closed-zero' &&
				checkpoint.currentBalance === 0 &&
				checkpoint.asOf &&
				end >= checkpoint.asOf.slice(0, 10)
			) {
				const key = accountGroup(account, groupBy);
				currentZeros.add(key);
			}
		}
	}
	const applicable = [...new Set([...base.series.map((s) => s.key), ...currentZeros])];
	const requested = state.hidden[groupBy] ?? [];
	const hidden =
		applicable.length && applicable.every((k) => requested.includes(k))
			? requested.filter((k) => !applicable.includes(k))
			: requested;
	let data = { ...base, series: base.series.filter((s) => !hidden.includes(s.key)) };
	if (isFlow && cumulative) data = accumulate(data);
	let average: (number | null)[] = [];
	if (state.showAverage && state.presentation === 'chart' && state.kind === 'bar') {
		const first =
			[
				...txns.flatMap((t) => [
					t.date,
					...(t.shares ?? []).map((s) => s.date).filter((d): d is string => !!d)
				]),
				...valuations.map((v) => v.start)
			].sort()[0] ?? start;
		const from =
			isFlow && cumulative ? start : addDays(start, -13) > first ? addDays(start, -13) : first;
		const visible = new Set(data.series.map((s) => s.key));
		let daily = makeBase(from, end, 'day');
		daily = { ...daily, series: daily.series.filter((s) => visible.has(s.key)) };
		if (isFlow && cumulative) daily = accumulate(daily);
		average = rollingAverage(daily, data.dates, bucket, start, end, !cumulative);
	}

	const totals = netTotals(data);
	const total = cumulative
		? (totals.at(-1) ?? 0)
		: Math.round(totals.reduce((sum, v) => sum + v, 0) * 100) / 100;
	const values = new Map<string, number | null>(
		data.series.map((s) => [
			s.key,
			cumulative
				? (s.data.at(-1) ?? null)
				: s.data.some((v) => v === null)
					? null
					: Math.round(s.data.reduce((n: number, v) => n + v!, 0) * 100) / 100
		])
	);
	for (const key of currentZeros) if (!values.has(key)) values.set(key, 0);
	const summary = keys
		.filter(
			(key) => !hidden.includes(key) && (isFlow || (key !== FRIEND_PAID && key !== REWARDS_PAID))
		)
		.map((key) => ({ key, value: values.get(key) ?? null }));
	// A carried plan NAV still counts, but the subtotal is then no longer all verified.
	const carried = valuations.some((v) => {
		const account = accountOf.get(v.account_id);
		const i = Math.round((Date.parse(end) - Date.parse(v.start)) / 86_400_000);
		return (
			account &&
			!hidden.includes(accountGroup(account, groupBy)) &&
			v.values[i] != null &&
			v.carried[i]
		);
	});
	const flowTitle = !isFlow
		? cumulative
			? carried
				? 'Balance subtotal with carried NAV'
				: 'Verified balance subtotal'
			: carried
				? 'Balance change with carried NAV'
				: 'Verified balance change'
		: mode === 'spending'
			? excludedCategory
				? `Spending excluding ${excludedCategory.name}`
				: 'Spending'
			: mode === 'income'
				? 'Income'
				: 'Net flow';
	const title =
		groupBy === 'trip'
			? flowTitle + ' · By trip'
			: path.length
				? `${flowTitle} · ${path.map((c) => c.name).join(' › ')}`
				: flowTitle;
	const drillable = keys.filter((k) => {
		const c = tree.byName.get(k);
		return !!c && tree.children.has(c.id);
	});
	const uncategorized = flowPieces(txns).filter((t) => {
		if (t.category || t.date < start || t.date > end || t.categoryKind === 'transfer') return false;
		const kind =
			!t.categoryKind || t.categoryKind === 'unknown'
				? t.amount < 0
					? 'spending'
					: 'income'
				: t.categoryKind;
		if (mode !== 'signed' && kind !== mode) return false;
		if (groupBy === 'category') return true;
		const key = keyOf(t);
		return !!key && !hidden.includes(key);
	}).length;
	const tripReviews =
		groupBy === 'trip'
			? txns.flatMap((t) => {
					if (
						!t.category ||
						t.categoryKind === 'transfer' ||
						t.date < start ||
						t.date > end ||
						hidden.includes(AMBIGUOUS_TRIP)
					)
						return [];
					const kind =
						!t.categoryKind || t.categoryKind === 'unknown'
							? t.amount < 0
								? 'spending'
								: 'income'
							: t.categoryKind;
					if (mode !== 'signed' && kind !== mode) return [];
					const result = tripOf(t);
					if (result.key !== AMBIGUOUS_TRIP) return [];
					return [
						{
							reference: t.share_id
								? 'share:' + t.share_id
								: t.share_id === null
									? 'Share reference unavailable'
									: t.source && t.source_id
										? 'txn:' + t.source + ':' + t.source_id
										: 'Reference unavailable',
							date: t.date,
							description: state.hideAmounts
								? 'Transaction'
								: t.name || t.note || t.memo || 'Transaction',
							amount: mode === 'spending' ? -t.amount : t.amount,
							reason: result.reason,
							candidates: result.candidates.map((id) => ({
								id,
								name: tripLabel(tripKey(id), tripData)
							}))
						}
					];
				})
			: [];
	const visibleSeries = new Set(data.series.map((series) => series.key));
	const cashback =
		purchaseCashback && isFlow && mode !== 'income' && !cumulative
			? cashbackBars(txns, ledger, purchaseCashback, {
					start,
					end,
					bucket,
					keyOf: (txn) => {
						const key = keyOf(txn);
						return key && visibleSeries.has(key) ? key : undefined;
					}
				})
			: undefined;
	return {
		taxYears:
			taxLens && bucket === 'year' ? taxYears(txns, categories, taxLens, start, end) : undefined,
		cashback,
		categoryExclusionUnavailable,
		merchantNames,
		categoryScopes,
		filterValues,
		categoryDepth,
		excludedCategory,
		tripReviews,
		staleTripAssignments,
		average,
		data,
		keys,
		applicable,
		hidden,
		isFlow,
		cumulative,
		total,
		title,
		uncategorized,
		summary,
		accountIds: accounts.map((a) => a.id),
		drill: { path, drillable: groupBy === 'category' ? drillable : [] }
	};
}

/** Names follow the account's real effective dates, not when metadata was edited. */
export function accountLabel(account: Account, start: string, end = start): string {
	let since = '';
	const names: string[] = [];
	for (const previous of account.nameHistory ?? []) {
		if (start < previous.until && end >= since) names.push(previous.name);
		since = previous.until;
	}
	if (end >= since) names.push(account.name);
	return [...new Set(names)].join(' / ');
}

export function pointsAt<T extends { program: string; scrapedAt?: string }>(
	rows: T[],
	end: string
): T[] {
	const latest = new Map<string, T>();
	for (const row of rows) {
		if (!row.scrapedAt || row.scrapedAt.slice(0, 10) > end) continue;
		const previous = latest.get(row.program);
		if (!previous || (previous.scrapedAt ?? '') < row.scrapedAt) latest.set(row.program, row);
	}
	return [...latest.values()].sort((a, b) => a.program.localeCompare(b.program));
}
