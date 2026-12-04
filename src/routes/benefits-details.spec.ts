import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const dashboard = source('./+page.svelte');
const standalone = source('./benefits/+page.svelte');

describe('Benefits details entry points', () => {
	it('opens below the primary chart and mounts the detail only after opening', () => {
		const disclosure = dashboard.match(
			/<details\b[^>]*id="benefits-details"[\s\S]*?<\/details>/
		)?.[0];
		expect(disclosure).toBeDefined();
		expect(dashboard.indexOf('id="benefits-details"')).toBeGreaterThan(
			dashboard.indexOf('<BalanceChart')
		);
		expect(disclosure).toMatch(/if \(event.currentTarget.open\) benefitsRequested = true/);
		expect(disclosure?.split('{#if benefitsRequested}')[1]?.split('{/if}')[0]).toContain(
			'<BenefitDetails'
		);
		expect(disclosure).toContain('hideAmounts={controls.hideAmounts}');
		expect(dashboard).toContain('href="/benefits"');
	});

	it('keeps the standalone route on the same view and device privacy setting', () => {
		expect(standalone).toMatch(/<BenefitDetails\s+{data}\s+{hideAmounts}\s+{toggleAmounts}/);
		expect(standalone).toContain('readBenefitPrivacy(storage)');
		expect(standalone).toContain('writeBenefitPrivacy(storage, hideAmounts)');
		expect(standalone).toContain('reconnectHref="/benefits?online=1"');
		expect(source('./benefits/+page.ts')).toContain('await loadBenefits(fetch)');
	});
});
