import { error } from '@sveltejs/kit';
import { readDashboard } from '#lib/offline.ts';
import type { PageLoad } from './$types';
import type { Estate } from '#lib/finance/assemble.ts';

// Client-only page (layout sets ssr=false): the estate comes from the
// Worker's /api/finance, which is the only thing that talks to the hub.
export const load: PageLoad = async ({ fetch, depends }) => {
	depends('finance:data');
	try {
		const result = await readDashboard<Estate>('/api/finance', fetch, {
			preferSaved: true,
			timeoutMs: 45_000,
			onColdLoad: () => {
				const status = document.getElementById('dashboard-loading');
				if (status) status.hidden = false;
			}
		});
		return {
			...result.data,
			dataFrom: result.savedAt ?? new Date().toISOString(),
			fresh: result.fresh
		};
	} catch (failure) {
		throw error(
			503,
			failure instanceof Error ? failure.message : 'Check your connection and try again.'
		);
	}
};
