import { expect, it, vi } from 'vitest';
import { GET } from './+server';
import { fakeHub } from '#lib/server/fake-hub.ts';
import { bind } from '#lib/server/__mocks__/bindings.ts';

vi.mock('#lib/server/bindings.ts');
const event = (fetch: typeof globalThis.fetch) =>
	({
		fetch,
		...bind({ SOMA_HUB_URL: 'https://hub.test', SOMA_HUB_TOKEN: 'synthetic-only' })
	}) as never;
it('projects current Soma trip dates and settlements without reading an archive', async () => {
	const hub = fakeHub({
		trips: [
			{
				id: 't1',
				name: 'Trip one',
				status: 'Completed',
				start_on: '2026-01-01',
				end_on: '2026-01-03',
				cities: ['Synthetic city']
			}
		],
		provenance: [
			{
				id: 'edge',
				from_kind: 'txn',
				from_ref: 'bank:x',
				to_kind: 'trip',
				to_ref: 't1',
				rel: 'settles'
			}
		]
	});
	const fetch = (async (url: string, init: RequestInit) => {
		expect(url).not.toContain('/streams/');
		return hub.fetch(url, init);
	}) as typeof globalThis.fetch;
	const response = await GET(event(fetch));
	const data = await response.json();
	expect(response.headers.get('cache-control')).toBe('private, no-store');
	expect(data).toEqual({
		trips: [
			{ id: 't1', name: 'Trip one', intervals: [{ start: '2026-01-01', end: '2026-01-03' }] }
		],
		settlements: { 'bank:x': ['t1'] },
		assignments: []
	});
	expect(JSON.stringify(data)).not.toContain('Synthetic city');
	expect(
		hub.requests.some(
			(r) => r.path === '/v1/cursor' && JSON.stringify(r.body).includes('expense_trip_assignments')
		)
	).toBe(true);
});
it('marks a failed trip source unavailable without inventing unassigned trip coverage', async () => {
	await expect(
		GET(event((async () => new Response('', { status: 503 })) as typeof fetch))
	).rejects.toMatchObject({ status: 503 });
});
