import { render } from 'svelte/server';
import BenefitDetails from '$lib/components/BenefitDetails.svelte';
import { expect, it } from 'vitest';

it.each([
	['fsa', 'Flexible spending'],
	['lsa', 'Lifestyle spending account'],
	['retiree_health', 'Conditional retiree health'],
	['commuter', 'Commuter benefits']
] as const)('renders the correct label for a %s plan in the shared view', (kind, label) => {
	const { body } = render(BenefitDetails, {
		props: {
			hideAmounts: true,
			data: {
				savedAt: null,
				plans: [
					{
						id: 'synthetic-plan',
						name: 'Example plan',
						provider: 'Example provider',
						native_plan_id: null,
						status: 'active',
						currency: 'USD',
						kind,
						years: []
					}
				]
			}
		}
	});
	expect(body.match(/[^>]+ · USD/)?.[0]).toBe(`${label} · USD`);
});
