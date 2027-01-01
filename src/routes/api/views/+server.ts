import { env } from '#lib/server/bindings.ts';
import type { RequestHandler } from './$types';
import { estateSource, readEstate } from '#lib/server/estate.ts';
import { parseQuestionPreset } from '#lib/finance/question-presets.ts';
import { readControls, setMeasure } from '#lib/finance/controls.ts';
import { isDate } from '#lib/finance/presets.ts';
import type { SharedView } from '#lib/finance/saved-views.ts';

const table = 'networth_presets';
const reply = (data: unknown, status = 200) =>
	Response.json(data, { status, headers: { 'cache-control': 'private, no-store' } });
const unavailable = () => reply({ message: 'Saved views are unavailable. Try again.' }, 503);
const conflict = () =>
	reply({ message: 'This view changed on another device. Reopen it before saving.' }, 409);

function snapshot(input: Record<string, unknown>) {
	if (!isDate(input.dateStart) || !isDate(input.dateEnd) || input.dateStart > input.dateEnd)
		return null;
	const { hideAmounts: _, ...controls } = readControls(
		{ getItem: () => JSON.stringify(input) },
		input.dateStart,
		input.dateEnd
	);
	return controls;
}
function parse(row: Record<string, unknown>): SharedView | null {
	const { id, name, updated_at, hub_at } = row;
	if (
		row.deleted_at != null ||
		row.schema_version !== 1 ||
		typeof id !== 'string' ||
		typeof name !== 'string' ||
		typeof updated_at !== 'string' ||
		(hub_at !== null && typeof hub_at !== 'string') ||
		typeof row.filters !== 'string'
	)
		return null;
	const base = { id, name, revision: { updated_at, hub_at } };
	let data;
	try {
		data = JSON.parse(row.filters);
	} catch {
		return null;
	}
	if (
		data?.metric === 'view' &&
		data.options?.controls &&
		Number.isSafeInteger(data.options.order)
	) {
		const filters = snapshot(data.options.controls);
		return filters ? { ...base, filters, order: data.options.order, partial: false } : null;
	}
	const preset = parseQuestionPreset(row);
	if (!preset?.dashboard || preset.dashboard.centsPerPoint !== undefined) return null;
	return {
		...base,
		order: preset.dashboard.order,
		partial: true,
		filters: {
			chartData: 'money',
			...setMeasure(preset, preset.measure),
			groupBy: preset.groupBy,
			bucket: preset.bucket
		}
	};
}
async function list(event: Parameters<RequestHandler>[0]) {
	const source = estateSource(event);
	if (!source) throw new Error();
	const { rows, complete } = await readEstate(source, [table]);
	if (!complete) throw new Error();
	return rows[table]
		.map(parse)
		.filter((v) => v !== null)
		.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
}
export const GET: RequestHandler = async (event) => {
	try {
		return reply(await list(event));
	} catch {
		return unavailable();
	}
};
const mutate: RequestHandler = async (event) => {
	const { request, url } = event;
	if (request.headers.get('origin') !== url.origin) return reply({}, 403);
	if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
		return reply({}, 415);
	const text = await request.text();
	if (text.length > 65536) return reply({}, 413);
	let body;
	try {
		body = JSON.parse(text);
	} catch {
		return reply({}, 400);
	}
	if (
		typeof body?.id !== 'string' ||
		!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(body.id)
	)
		return reply({}, 400);
	const { id, revision } = body;
	const token = env.SOMA_VIEW_HUB_TOKEN;
	const hub = env.SOMA_HUB_URL;
	if (!token || !hub?.startsWith('https://')) return unavailable();
	try {
		const views = await list(event);
		const current = views.find((v) => v.id === id);
		const create = request.method === 'POST';
		const remove = request.method === 'DELETE';
		if (
			create
				? current
				: !current ||
					revision?.updated_at !== current.revision.updated_at ||
					revision?.hub_at !== current.revision.hub_at
		)
			return conflict();
		let payload;
		if (remove) {
			payload = {
				table,
				id,
				expected_revision: current!.revision,
				idempotency_key: crypto.randomUUID()
			};
		} else {
			const name = typeof body.name === 'string' ? body.name.trim() : '';
			const controls = body.filters && snapshot(body.filters);
			if (!name || name.length > 80 || !controls)
				return reply({ message: 'Enter a valid view name and filters.' }, 400);
			if (views.some((v) => v.id !== id && v.name.toLowerCase() === name.toLowerCase()))
				return reply({ message: 'A view already has that name.' }, 409);
			const order = current?.order ?? (views.at(-1)?.order ?? 0) + 1;
			const values = {
				name,
				filters: JSON.stringify({ metric: 'view', options: { order, controls } })
			};
			const row = { id, ...values, schema_version: 1, updated_at: new Date().toISOString() };
			payload = create
				? { table, columns: Object.keys(row), rows: [row] }
				: { table, id, expected_revision: current!.revision, values };
		}
		const route = remove ? 'delete' : create ? 'insert' : 'patch';
		const response = await event.fetch(new URL('/v1/rows/' + route, hub), {
			method: 'POST',
			redirect: 'manual',
			signal: AbortSignal.timeout(10000),
			headers: {
				authorization: 'Bearer ' + token,
				'content-type': 'application/json',
				'user-agent': 'soma/0.2.0'
			},
			body: JSON.stringify(payload)
		});
		if (response.status === 409) return conflict();
		if (!response.ok) return unavailable();
		const receipt = (await response.json()) as {
			inserted?: string[];
			id?: string;
			deleted_at?: string;
			revision?: unknown;
		};
		if (
			create
				? receipt.inserted?.[0] !== id
				: receipt.id !== id || !receipt.revision || (remove && !receipt.deleted_at)
		)
			return unavailable();
		return reply({ id });
	} catch {
		return unavailable();
	}
};
export const POST = mutate,
	PUT = mutate,
	DELETE = mutate;
