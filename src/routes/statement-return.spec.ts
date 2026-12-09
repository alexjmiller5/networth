import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const page = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

it('recalls the statement headline inline and passes the dashboard dates, cards and concealment', () => {
	const header = page.split('<header')[1].split('</header>')[0];
	expect(header).toMatch(/<summary\b[^>]*>\s*Statement reward return/);
	expect(header).toMatch(
		/\{#if statementReturnRequested\}[\s\S]*?<StatementReturn[\s\S]*?dateStart=\{viewState\.dateStart\}[\s\S]*?dateEnd=\{viewState\.dateEnd\}[\s\S]*?cardIds=\{statementCardIds\}[\s\S]*?hideAmounts=\{controls\.hideAmounts\}/
	);
});
