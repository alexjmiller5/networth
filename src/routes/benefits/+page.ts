import { error } from '@sveltejs/kit';
import { loadBenefits } from '$lib/finance/benefits-data';
import type { PageLoad } from './$types';
export const load: PageLoad = async ({ fetch }) => {
	try {
		return await loadBenefits(fetch);
	} catch {
		throw error(503, 'Benefits could not be loaded. Check your connection and reload.');
	}
};
