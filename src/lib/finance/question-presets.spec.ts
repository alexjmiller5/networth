import { expect, it } from 'vitest';
import { readControls, measureOf } from './controls';
import { applyQuestionPreset, parseQuestionPreset } from './question-presets';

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
