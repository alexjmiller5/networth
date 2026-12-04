import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The page has no DOM test environment. Check that the existing options expose
// their contextual descriptions through the menu's accessible item attributes.
const page = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
const accounts = page.split('aria-label={`Accounts:')[1].split('</DropdownMenu.Root>')[0];
const series = page.split('aria-label="Series"')[1].split('</DropdownMenu.Root>')[0];

describe('chart terminology', () => {
	it('explains the Investments asset filter in its existing checkbox item', () => {
		const option = accounts.split('{#each ASSET_CLASSES as asset (asset)}')[1].split('{/each}')[0];
		expect(option).toContain(
			"aria-describedby={asset === 'investments' ? 'investments-description'"
		);
		expect(option).toContain('textValue={CLASS_LABELS[asset]}');
		expect(option).toContain('id="investments-description"');
		expect(option).toContain('Brokerage, IRA, and 401(k) accounts.');
		expect(option).toMatch(
			/Balances use available market values\. Missing\s+values appear as gaps\./
		);
	});

	it('explains the Friend-paid series where its actual option is shown', () => {
		const option = series.split('{#each filterKeys as key (key)}')[1].split('{/each}')[0];
		expect(option).toContain("aria-describedby={friendPaid ? 'friend-paid-description'");
		expect(option).toContain('textValue={label}');
		expect(option).toContain("key === FRIEND_PAID && groupBy !== 'category' && groupBy !== 'trip'");
		expect(option).toContain('id="friend-paid-description"');
		expect(option).toMatch(
			/Your share of an expense someone else paid, with no linked\s+account transaction/
		);
		expect(option).toContain('Points-paid and Benefit-paid');
	});
});
