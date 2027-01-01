import { it, expect, vi } from 'vitest';
import { fakeHub, at } from '#lib/server/fake-hub.ts';
import { readControls } from '#lib/finance/controls.ts';
import { GET, POST, PUT, DELETE } from './+server';
import { bind, env } from '#lib/server/__mocks__/bindings.ts';

vi.mock('#lib/server/bindings.ts');
const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const revision = { updated_at: at(1), hub_at: at(1) };
const preset = {
	id,
	name: 'Balances',
	schema_version: 1,
	updated_at: at(1),
	filters: JSON.stringify({
		metric: 'dashboard',
		measure: 'balances',
		groupBy: 'balance_type',
		bucket: 'month',
		options: { order: 1 }
	})
};
const controls = readControls(undefined, '2025-01-01', '2026-01-01');
const body = { id, name: 'Example', filters: { ...controls, hideAmounts: true, unknown: 'drop' } };
function event(method: string, data: unknown = body, rows = [preset], status = 200) {
	const hub = fakeHub({ networth_presets: rows });
	const write = vi.fn(async (_url: unknown, _init: RequestInit) =>
		Response.json({ id, inserted: [id], revision, deleted_at: at(2) }, { status })
	);
	const url = new URL('https://app.test/api/views');
	const args = {
		url,
		...bind({
			SOMA_HUB_URL: 'https://hub.test',
			SOMA_HUB_TOKEN: 'reader',
			SOMA_VIEW_HUB_TOKEN: 'editor'
		}),
		request: new Request(url, {
			method,
			headers: { origin: url.origin, 'content-type': 'application/json' },
			body: method === 'GET' ? undefined : JSON.stringify(data)
		}),
		fetch: (u: string, i: RequestInit) =>
			String(u).match(/rows\/(insert|patch|delete)$/) ? write(u, i) : hub.fetch(u, i)
	};
	return { args: args as never, write };
}
it('lists editable quick views with revisions and no browser cache', async () => {
	const res = await GET(event('GET').args);
	expect(res.headers.get('cache-control')).toContain('no-store');
	expect(await res.json()).toMatchObject([
		{ id, revision, name: 'Balances', filters: { measure: 'balances', groupBy: 'balance_type' } }
	]);
});
it('inserts a full snapshot without device or unknown fields using only the editor credential', async () => {
	const { args, write } = event('POST', body, []);
	expect((await POST(args)).ok).toBe(true);
	const [url, init] = write.mock.calls[0];
	expect(String(url)).toContain('/v1/rows/insert');
	expect(new Headers(init.headers).get('authorization')).toBe('Bearer editor');
	const row = JSON.parse(String(init.body)).rows[0];
	expect(row.id).toBe(id);
	const saved = JSON.parse(row.filters).options.controls;
	expect(saved).toMatchObject({ bucket: controls.bucket, txnFilter: controls.txnFilter });
	expect(saved).not.toHaveProperty('hideAmounts');
	expect(saved).not.toHaveProperty('unknown');
});
it.each([
	['PUT', PUT, 'patch'],
	['DELETE', DELETE, 'delete']
] as const)('guards %s by revision', async (method, handler, route) => {
	const { args, write } = event(method, { ...body, revision }, [preset], 409);
	expect((await handler(args)).status).toBe(409);
	expect(String(write.mock.calls[0][0])).toContain('/v1/rows/' + route);
	expect(JSON.parse(String(write.mock.calls[0][1].body))).toMatchObject({
		table: 'networth_presets',
		id,
		expected_revision: revision
	});
});
it('rejects stale edits and writes to unrelated questions', async () => {
	for (const rows of [[{ ...preset, updated_at: at(2) }], [{ ...preset, filters: '{}' }]]) {
		const { args, write } = event('PUT', { ...body, revision }, rows);
		expect((await PUT(args)).status).toBe(409);
		expect(write).not.toHaveBeenCalled();
	}
});
it('round trips a named edit with its original order and a relative date rule', async () => {
	const { args, write } = event('PUT', { ...body, revision });
	expect((await PUT(args)).ok).toBe(true);
	const { values } = JSON.parse(String(write.mock.calls[0][1].body));
	const result = await GET(event('GET', undefined, [{ ...preset, ...values }]).args);
	expect(await result.json()).toMatchObject([
		{
			id,
			name: 'Example',
			order: 1,
			partial: false,
			filters: { activePreset: '90D', groupBy: controls.groupBy }
		}
	]);
});
it('refuses cross-origin edits and missing credentials without sending a write', async () => {
	for (const missing of [true, false]) {
		const { args, write } = event('PUT', { ...body, revision });
		const request = args as Parameters<typeof PUT>[0];
		if (missing) env.SOMA_VIEW_HUB_TOKEN = '';
		else request.request.headers.set('origin', 'https://another.example');
		expect((await PUT(args)).status).toBe(missing ? 503 : 403);
		expect(write).not.toHaveBeenCalled();
	}
});
it('rejects duplicate names without overwriting a preset', async () => {
	const { args, write } = event('POST', { ...body, id: crypto.randomUUID(), name: ' balances ' });
	expect((await POST(args)).status).toBe(409);
	expect(write).not.toHaveBeenCalled();
});
