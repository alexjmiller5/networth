import { type RequestHandler } from '@sveltejs/kit';
import * as privateEnv from '$app/env/private';
import { env as bindings } from '#lib/server/bindings.ts';
import { refreshPrices } from '#lib/server/prices.ts';

// Fetch new closes into Networth's own cache. The daily cron calls this in-process
// (worker.js); the dashboard calls it behind Access. Keys never leave the Worker.
const headers = { 'cache-control': 'private, no-store' };

export const POST: RequestHandler = async ({ request, url }) => {
	if (request.headers.get('origin') !== url.origin)
		return Response.json(
			{ error: 'This request must come from the dashboard.' },
			{ status: 403, headers }
		);
	const db = bindings.PRICES_DB;
	if (!db)
		return Response.json({ error: 'The price cache is not configured.' }, { status: 503, headers });
	const env = { ...privateEnv, ...bindings } as {
		TIINGO_API_KEY?: string;
		ALPHA_VANTAGE_API_KEY?: string;
	};
	try {
		const results = await refreshPrices(db, {
			tiingo: env.TIINGO_API_KEY,
			alphaVantage: env.ALPHA_VANTAGE_API_KEY
		});
		return Response.json({ results }, { headers });
	} catch {
		return Response.json(
			{ error: 'Prices could not be refreshed. Try again later.' },
			{ status: 503, headers }
		);
	}
};
