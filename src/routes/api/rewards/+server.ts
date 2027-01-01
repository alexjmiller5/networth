import { env } from '#lib/server/bindings.ts';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { estateSource, readEstate } from '#lib/server/estate.ts';
import { LEGACY, loadRewards } from '#lib/server/rewards.ts';
import { assembleRewards } from '#lib/finance/rewards.ts';
import type { Estate } from '#lib/finance/assemble.ts';
import { GET as financeGET } from '../finance/+server';
export const GET: RequestHandler = async (event) => {
	const source = estateSource(event);
	if (!source) throw error(503, 'Rewards are not configured yet.');
	const headers = { 'cache-control': 'private, no-store' };
	const today = new Date().toISOString().slice(0, 10);
	try {
		return Response.json(
			await loadRewards({
				source,
				db: env.MARKERS_DB,
				today,
				estate: async () => (await financeGET(event)).json() as Promise<Estate>
			}),
			{ headers }
		);
	} catch {
		// Historical untyped observations remain readable while typed source publication is unavailable.
		// The fallback uses only the same dedicated reader and never infers program/component identity.
		try {
			const { rows } = await readEstate(source, ['points_balances'], {
				columns: { points_balances: LEGACY }
			});
			return Response.json(
				{
					...assembleRewards([], [], [], rows.points_balances, { complete: false, today }),
					typedUnavailable: true,
					purchaseCashback: null,
					cashRewards: null,
					valuesUnavailable: true,
					today
				},
				{ headers }
			);
		} catch {
			throw error(502, 'Rewards could not be loaded. Try refreshing.');
		}
	}
};
