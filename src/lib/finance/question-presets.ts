import {
	ACCOUNT_STATUSES,
	ASSET_CLASSES,
	BALANCE_SOURCES,
	GROUPS,
	measureOf,
	setMeasure,
	type Controls,
	type Measure
} from './controls';
import { isCategoryId } from './categoryTree';
import { isDate, PRESET_LABELS, type PresetLabel } from './presets';
import { parseRunwayPreset, type RunwayPreset } from './runway';

const measures: Measure[] = ['balances', 'net', 'spending', 'income'];
const buckets: Controls['bucket'][] = ['day', 'week', 'month', 'year'];
const filterKeys = [
	'measure',
	'groupBy',
	'activePreset',
	'bucket',
	'dateStart',
	'dateEnd',
	'review',
	'metric',
	'options'
];

export type QuestionPreset = {
	id: string;
	name: string;
	description: string;
	measure: Measure;
	groupBy: Controls['groupBy'];
	activePreset: PresetLabel | '';
	bucket: Controls['bucket'];
	dateStart?: string;
	dateEnd?: string;
	review?: 'unreviewed';
	options?: { excludeCategoryId: string };
	runway?: RunwayPreset;
	dashboard?: { order: number; centsPerPoint?: number };
};

export function parseQuestionPreset(row: Record<string, unknown>): QuestionPreset | null {
	if (
		row.deleted_at != null ||
		row.schema_version !== 1 ||
		typeof row.id !== 'string' ||
		typeof row.name !== 'string' ||
		!row.name.trim() ||
		typeof row.filters !== 'string'
	)
		return null;
	let value: unknown;
	try {
		value = JSON.parse(row.filters);
	} catch {
		return null;
	}
	if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
	const { metric, options, ...f } = value as QuestionPreset & { metric?: string };
	if (metric === 'dashboard') {
		const dashboard = options as QuestionPreset['dashboard'];
		const reward = (f.measure as string) === 'rewards';
		if (
			Object.keys(f).some((key) => !['measure', 'groupBy', 'bucket'].includes(key)) ||
			!buckets.includes(f.bucket) ||
			!dashboard ||
			!Number.isSafeInteger(dashboard.order) ||
			dashboard.order < 1 ||
			Object.keys(dashboard).some((key) => !['order', 'centsPerPoint'].includes(key))
		)
			return null;
		if (reward) {
			const cents = dashboard.centsPerPoint;
			if (
				typeof cents !== 'number' ||
				!Number.isFinite(cents) ||
				cents <= 0 ||
				f.groupBy !== undefined
			)
				return null;
		} else if (
			dashboard.centsPerPoint !== undefined ||
			!GROUPS.includes(f.groupBy) ||
			(f.measure !== 'spending' && f.measure !== 'balances') ||
			(f.measure === 'balances' && ['category', 'trip'].includes(f.groupBy))
		)
			return null;
		return {
			id: row.id,
			name: row.name.trim(),
			description: typeof row.description === 'string' ? row.description : '',
			measure: reward ? 'balances' : f.measure,
			groupBy: reward ? 'account' : f.groupBy,
			bucket: f.bucket,
			activePreset: '',
			dashboard
		};
	}
	if (
		Object.keys(value).some((key) => !filterKeys.includes(key)) ||
		(metric !== undefined && metric !== 'runway') ||
		!measures.includes(f.measure) ||
		!GROUPS.includes(f.groupBy) ||
		!buckets.includes(f.bucket) ||
		(f.review !== undefined && (f.review !== 'unreviewed' || f.measure !== 'spending')) ||
		(f.measure === 'balances' && (f.groupBy === 'trip' || f.groupBy === 'category')) ||
		(f.activePreset !== '' && !PRESET_LABELS.includes(f.activePreset))
	)
		return null;
	const runway = metric === 'runway' ? parseRunwayPreset(options) : null;
	if (metric === 'runway' && (!runway || f.measure !== 'spending' || f.review)) return null;
	if (
		metric === undefined &&
		options !== undefined &&
		(f.measure !== 'spending' ||
			!options ||
			typeof options !== 'object' ||
			Array.isArray(options) ||
			Object.keys(options).length !== 1 ||
			!isCategoryId(options.excludeCategoryId))
	)
		return null;
	if (
		f.activePreset === '' &&
		(!isDate(f.dateStart) || !isDate(f.dateEnd) || f.dateStart > f.dateEnd)
	)
		return null;
	if (f.activePreset !== '' && (f.dateStart !== undefined || f.dateEnd !== undefined)) return null;
	return {
		...f,
		...(runway ? { runway } : { options }),
		id: row.id,
		name: row.name.trim(),
		description: typeof row.description === 'string' ? row.description : ''
	};
}

export function applyQuestionPreset(preset: QuestionPreset, controls: Controls): Controls {
	const centsPerPoint = preset.dashboard?.centsPerPoint;
	if (centsPerPoint !== undefined) {
		return {
			...controls,
			chartData: 'rewards',
			bucket: preset.bucket,
			rewardFilters: {
				...controls.rewardFilters,
				measure: 'balances',
				centsPerPoint,
				hidden: { ...controls.rewardFilters.hidden, balances: [] }
			}
		};
	}
	return {
		...controls,
		...setMeasure(preset, preset.measure),
		groupBy: preset.groupBy,
		balanceGroup: undefined,
		...(preset.dashboard ? { chartData: 'money' as const, presentation: 'chart' as const } : {}),
		...(preset.dashboard && preset.measure === 'balances'
			? { flows: ['spending', 'income'] as Controls['flows'] }
			: {}),
		activePreset: preset.dashboard ? controls.activePreset : preset.activePreset,
		dateStart: preset.dateStart ?? controls.dateStart,
		dateEnd: preset.dateEnd ?? controls.dateEnd,
		bucket: preset.bucket,
		cumulativeChoice: null,
		accountStatuses: [...ACCOUNT_STATUSES],
		assetClassFilter: [...ASSET_CLASSES],
		balanceSources: [...BALANCE_SOURCES],
		categoryNode: '',
		excludedCategoryId: preset.options?.excludeCategoryId,
		hidden: { ...controls.hidden, [preset.groupBy]: [] },
		txnRules: { join: 'and', rules: [] },
		txnFilter:
			preset.review === 'unreviewed'
				? { field: 'reviewed_at', operator: 'missing', value: '' }
				: { field: 'name', operator: 'contains', value: '' }
	};
}

export function questionIsActive(preset: QuestionPreset, controls: Controls): boolean {
	return (
		measureOf(controls) === preset.measure &&
		controls.groupBy === preset.groupBy &&
		controls.activePreset === preset.activePreset &&
		(preset.activePreset !== '' ||
			(controls.dateStart === preset.dateStart && controls.dateEnd === preset.dateEnd)) &&
		controls.bucket === preset.bucket &&
		controls.cumulativeChoice === null &&
		controls.accountStatuses.length === ACCOUNT_STATUSES.length &&
		controls.assetClassFilter.length === ASSET_CLASSES.length &&
		controls.balanceSources.length === BALANCE_SOURCES.length &&
		!controls.categoryNode &&
		controls.excludedCategoryId === preset.options?.excludeCategoryId &&
		!controls.hidden[preset.groupBy]?.length &&
		!controls.txnFilter.value &&
		!controls.txnFilter.values?.length &&
		!controls.txnRules.rules.length &&
		(preset.review === 'unreviewed'
			? controls.txnFilter.field === 'reviewed_at' && controls.txnFilter.operator === 'missing'
			: !['present', 'missing'].includes(controls.txnFilter.operator))
	);
}
