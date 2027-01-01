import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { estateSource, readEstate } from '#lib/server/estate.ts';
import { parseQuestionPreset } from '#lib/finance/question-presets.ts';

export const GET: RequestHandler = async ({ fetch }) => {
	const source = estateSource({ fetch });
	if (!source) throw error(503, 'Saved questions are not configured.');
	try {
		const { rows, complete } = await readEstate(source, ['networth_presets']);
		if (!complete) throw new Error('Incomplete saved questions');
		const questions = rows.networth_presets
			.map(parseQuestionPreset)
			.filter((preset) => preset !== null)
			.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
		return Response.json(questions, { headers: { 'cache-control': 'private, no-store' } });
	} catch {
		throw error(503, 'Saved questions are unavailable.');
	}
};
