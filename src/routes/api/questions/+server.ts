import { json, error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { estateSource, readEstate } from '$lib/server/estate';
import { parseQuestionPreset } from '$lib/finance/question-presets';

export const GET: RequestHandler = async ({ platform, fetch }) => {
	const source = estateSource({ platform, fetch });
	if (!source) throw error(503, 'Saved questions are not configured.');
	try {
		const { rows, complete } = await readEstate(source, ['networth_presets']);
		if (!complete) throw new Error('Incomplete saved questions');
		const questions = rows.networth_presets
			.map(parseQuestionPreset)
			.filter((preset) => preset !== null)
			.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
		return json(questions, { headers: { 'cache-control': 'private, no-store' } });
	} catch {
		throw error(503, 'Saved questions are unavailable.');
	}
};
