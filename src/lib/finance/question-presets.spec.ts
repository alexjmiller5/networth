import { expect, it } from 'vitest';
import { readControls, measureOf, buildView } from './controls';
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
