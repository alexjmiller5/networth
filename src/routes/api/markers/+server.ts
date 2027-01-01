import { env } from '#lib/server/bindings.ts';
import { type RequestHandler } from '@sveltejs/kit';
import { parseMarker, type Marker } from '#lib/finance/markers.ts';
import { somaMarkerIdentity, somaMarkers } from '#lib/server/soma-markers.ts';
import {
	changeMarkerFence,
	markerFence,
	requireSealedMarkerFence
} from '#lib/server/marker-fence.ts';

const headers = { 'cache-control': 'private, no-store' };
const failure = (status: number, error: string) => Response.json({ error }, { status, headers });
const unavailable = () => failure(503, 'Markers are unavailable. Try again later.');
const columns = 'id, date, end, title, revision';
const identity = (body: Record<string, unknown>) => {
	if (
		typeof body.id !== 'string' ||
		!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.id) ||
		!Number.isSafeInteger(body.revision) ||
		Number(body.revision) < 1 ||
		Number(body.revision) >= Number.MAX_SAFE_INTEGER
	)
		throw new Error('Provide a valid marker id and revision.');
	return { id: body.id, revision: body.revision as number };
};

export const GET: RequestHandler = async ({ url }) => {
	const db = env.MARKERS_DB;
	try {
		if (url.searchParams.get('migration') === 'fence') {
			if (env.SOMA_MARKER_CUTOVER !== 'enabled' || !db) return failure(404, 'Not found.');
			return Response.json(
				{ fence: await markerFence(db), backend: env.SOMA_MARKER_BACKEND ?? 'd1' },
				{ headers }
			);
		}
		if (env.SOMA_MARKER_BACKEND === 'soma' && url.searchParams.get('migration') !== 'source') {
			await requireSealedMarkerFence(db);
			const markers = await somaMarkers(env.SOMA_HUB_URL, env.SOMA_MARKER_HUB_TOKEN).list();
			return Response.json({ markers }, { headers });
		}
		if (!db || (env.SOMA_MARKER_BACKEND && !['d1', 'soma'].includes(env.SOMA_MARKER_BACKEND)))
			return unavailable();
		if (url.searchParams.get('migration') === 'source') {
			// A single SQLite read captures live rows and consumed IDs at the same point.
			const { results } = await db
				.prepare(
					`SELECT ${columns}, 0 AS deleted FROM markers
					 UNION ALL SELECT id, NULL, NULL, NULL, NULL, 1 FROM deleted_marker_ids
					 ORDER BY deleted, date, title, id`
				)
				.all<(Marker & { deleted: 0 }) | { id: string; deleted: 1 }>();
			const markers: Marker[] = [];
			const deletedIds: string[] = [];
			for (const { deleted, ...row } of results) {
				if (deleted) deletedIds.push(row.id);
				else markers.push(row as Marker);
			}
			return Response.json({ markers, deletedIds }, { headers });
		}
		const { results } = await db
			.prepare(`SELECT ${columns} FROM markers ORDER BY date, title, id`)
			.all<Marker>();
		return Response.json({ markers: results }, { headers });
	} catch {
		return unavailable();
	}
};

const mutate: RequestHandler = async ({ request, url }) => {
	if (request.headers.get('origin') !== url.origin)
		return failure(403, 'This request must come from the dashboard.');
	if (request.headers.get('content-type')?.split(';')[0] !== 'application/json')
		return failure(415, 'Use JSON.');
	const text = await request.text();
	if (new TextEncoder().encode(text).length > 8192)
		return failure(413, 'Marker request is too large.');
	if (env.SOMA_MARKER_BACKEND && !['d1', 'soma'].includes(env.SOMA_MARKER_BACKEND))
		return unavailable();
	const useSoma = env.SOMA_MARKER_BACKEND === 'soma';
	if (url.searchParams.get('migration') === 'fence') {
		if (request.method !== 'POST' || useSoma || env.SOMA_MARKER_CUTOVER !== 'enabled')
			return failure(404, 'Not found.');
		try {
			const body = JSON.parse(text);
			const { action, id } = body ?? {};
			if (
				(action !== 'acquire' && action !== 'seal' && action !== 'release') ||
				typeof id !== 'string' ||
				!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id) ||
				Object.keys(body).length !== 2
			)
				return failure(400, 'Invalid marker fence request.');
			if (!env.MARKERS_DB) return unavailable();
			const fence = await changeMarkerFence(env.MARKERS_DB, action, id);
			return fence ? Response.json({ fence }, { headers }) : failure(409, 'Marker fence changed.');
		} catch (error) {
			return error instanceof SyntaxError ? failure(400, 'Invalid JSON.') : unavailable();
		}
	}
	const conflict = () =>
		failure(409, 'This marker changed or was deleted. Reload markers before trying again.');
	let body: Record<string, unknown>;
	let somaKey: ReturnType<typeof somaMarkerIdentity> | undefined;
	let marker: ReturnType<typeof parseMarker> | undefined;
	let key: ReturnType<typeof identity> | undefined;
	try {
		body = JSON.parse(text);
		if (!body || typeof body !== 'object' || Array.isArray(body))
			throw new Error('Invalid marker request.');
		if (request.method === 'POST') {
			key = identity({ id: body.id, revision: 1 });
			const { id: _id, ...fields } = body;
			marker = parseMarker(fields);
		} else {
			if (useSoma) {
				if (typeof body.revision === 'number') return conflict();
				somaKey = somaMarkerIdentity(body);
			} else key = identity(body);
			const { id: _id, revision: _revision, ...fields } = body;
			if (request.method === 'PUT') marker = parseMarker(fields);
			else if (Object.keys(fields).length) throw new Error('Unexpected marker field.');
		}
	} catch (e) {
		return failure(400, e instanceof SyntaxError ? 'Invalid JSON.' : (e as Error).message);
	}
	const db = env.MARKERS_DB;
	try {
		if (useSoma) {
			await requireSealedMarkerFence(db);
			const store = somaMarkers(env.SOMA_HUB_URL, env.SOMA_MARKER_HUB_TOKEN);
			if (request.method === 'POST') {
				const created = await store.create(key!.id, marker!);
				return created
					? Response.json(created.marker, { status: created.created ? 201 : 200, headers })
					: failure(
							409,
							'This draft was already saved with different content or deleted. Reload markers or start a new draft.'
						);
			}
			if (request.method === 'PUT') {
				const row = await store.update(somaKey!.id, somaKey!.revision, marker!);
				return row ? Response.json(row, { headers }) : conflict();
			}
			return (await store.remove(somaKey!.id, somaKey!.revision))
				? new Response(null, { status: 204, headers })
				: conflict();
		}
		if (!db) return unavailable();
		if (request.method === 'POST') {
			const row = await db
				.prepare(
					`INSERT INTO markers (id, date, end, title) SELECT ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM deleted_marker_ids WHERE id = ?) ON CONFLICT(id) DO NOTHING RETURNING ${columns}`
				)
				.bind(key!.id, marker!.date, marker!.end, marker!.title, key!.id)
				.first<Marker>();
			if (row) return Response.json(row, { status: 201, headers });
			const existing = await db
				.prepare(`SELECT ${columns} FROM markers WHERE id = ?`)
				.bind(key!.id)
				.first<Marker>();
			return existing &&
				existing.date === marker!.date &&
				existing.end === marker!.end &&
				existing.title === marker!.title
				? Response.json(existing, { headers })
				: failure(
						409,
						'This draft was already saved with different content or deleted. Reload markers or start a new draft.'
					);
		}
		if (request.method === 'PUT') {
			const row = await db
				.prepare(
					`UPDATE markers SET date = ?, end = ?, title = ?, revision = revision + 1 WHERE id = ? AND revision = ? RETURNING ${columns}`
				)
				.bind(marker!.date, marker!.end, marker!.title, key!.id, key!.revision)
				.first<Marker>();
			return row
				? Response.json(row, { headers })
				: failure(409, 'This marker changed or was deleted. Reload markers before trying again.');
		}
		const { meta } = await db
			.prepare('DELETE FROM markers WHERE id = ? AND revision = ?')
			.bind(key!.id, key!.revision)
			.run();
		return meta.changes
			? new Response(null, { status: 204, headers })
			: failure(409, 'This marker changed or was deleted. Reload markers before trying again.');
	} catch {
		return unavailable();
	}
};
export const POST = mutate;
export const PUT = mutate;
export const DELETE = mutate;
