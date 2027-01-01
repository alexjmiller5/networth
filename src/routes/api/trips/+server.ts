import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { estateSource } from '#lib/server/estate.ts';
import { readTrips } from '#lib/server/trips.ts';
export const GET: RequestHandler = async ({ fetch }) => {
	const source = estateSource({ fetch });
	if (!source) throw error(503, 'Trip data is not configured.');
	const data = await readTrips(source);
	if (data.unavailable) throw error(503, 'Trip information is unavailable. Try refreshing.');
	return Response.json(data, { headers: { 'cache-control': 'private, no-store' } });
};
