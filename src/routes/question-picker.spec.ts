import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Structural checks for the page, which has no DOM test environment.
const page = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');
const questionPicker = page.split('{#if questions.length}')[1].split('{:else if questionError}')[0];
const help = questionPicker.split('<Popover.Root>')[1]?.split('</Popover.Root>')[0];

describe('saved question explanations', () => {
	it('offers the runtime descriptions next to the picker before a question is selected', () => {
		expect(help).toBeDefined();
		expect(page).toContain("fetch('/api/questions'");
		expect(questionPicker.indexOf('</Select.Root>')).toBeLessThan(
			questionPicker.indexOf('<Popover.Root>')
		);
		expect(help).toMatch(/{#each questions as question \(question.id\)}/);
		expect(help).toContain('{question.name}');
		expect(help).toContain('{question.description');
		expect(help).not.toContain('activeQuestion');
	});

	it('uses the standard accessible popover without applying or writing a preset', () => {
		expect(help).toBeDefined();
		expect(help).toMatch(
			/<Popover.Trigger>[\s\S]*?\{\.\.\.props\}[\s\S]*?aria-label="About saved questions"/
		);
		expect(help).toContain('aria-labelledby="saved-question-help-title"');
		expect(help).toContain('id="saved-question-help-title"');
		expect(help).toMatch(/<Popover.Content\b[^>]*\brole="dialog"/);
		expect(help).toMatch(/<Popover.Close>[\s\S]*?\{\.\.\.props\}/);
		expect(help).not.toMatch(
			/\b(?:bind:|on\w+\s*=|(?:controls|selectedQuestion|applyQuestionPreset|writeControls|localStorage)\b)/
		);
		expect(questionPicker).toContain('controls = applyQuestionPreset(question, controls)');
		expect(questionPicker).toContain("selectedQuestion ? 'Custom'");
	});

	it('allows the description panel to fit and scroll in a compact viewport', () => {
		expect(questionPicker).toContain('max-w-[calc(100vw-1rem)]');
		expect(questionPicker).toContain('max-h-(--bits-popover-content-available-height)');
		expect(help).toMatch(/<dl\b[^>]*\btabindex="0"[^>]*\boverflow-y-auto/);
		expect(questionPicker).toContain('wrap-anywhere');
	});
});
