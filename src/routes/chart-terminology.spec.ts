import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// The page has no DOM test environment. Check that the existing options expose
// their contextual descriptions through the menu's accessible item attributes.
const page = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
const series = page.split('aria-label="Series"')[1].split('</DropdownMenu.Root>')[0];

describe('chart terminology', () => {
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
