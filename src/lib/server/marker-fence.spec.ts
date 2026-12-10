import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { changeMarkerFence, markerFence, requireSealedMarkerFence } from './marker-fence';

const first = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const other = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
let sqlite: DatabaseSync;
let db: D1Database;

beforeEach(() => {
	sqlite = new DatabaseSync(':memory:');
	sqlite.exec(
		"CREATE TABLE markers (id TEXT PRIMARY KEY, title TEXT); INSERT INTO markers VALUES ('m','old'); CREATE TABLE deleted_marker_ids(id TEXT); CREATE TABLE unrelated(id TEXT);"
	);
	const prepare = (sql: string, params: (string | number | null)[] = []) => ({
		bind: (...values: (string | number | null)[]) => prepare(sql, values),
		first: async () => sqlite.prepare(sql).get(...params) ?? null,
		run: () => {
			sqlite.prepare(sql).run(...params);
		}
	});
	db = {
		prepare,
		async batch(statements: ReturnType<typeof prepare>[]) {
			sqlite.exec('BEGIN');
			try {
				for (const statement of statements) statement.run();
				sqlite.exec('COMMIT');
			} catch (error) {
				sqlite.exec('ROLLBACK');
				throw error;
			}
		}
	} as unknown as D1Database;
});
afterEach(() => sqlite.close());

it('fences exactly the marker table and rolls back only the same cutover', async () => {
	expect(await markerFence(db)).toBeNull();
	expect(await changeMarkerFence(db, 'acquire', first)).toMatchObject({ id: first });
	expect(await changeMarkerFence(db, 'acquire', other)).toBeNull();
	expect(await changeMarkerFence(db, 'release', other)).toBeNull();
	for (const sql of [
		"INSERT INTO markers VALUES ('x','new')",
		"UPDATE markers SET title='changed'",
		'DELETE FROM markers'
	])
		expect(() => sqlite.exec(sql)).toThrow(/marker writer fenced/);
	expect(() => sqlite.exec("INSERT INTO deleted_marker_ids VALUES ('x')")).toThrow(
		/marker writer fenced/
	);
	sqlite.exec("INSERT INTO unrelated VALUES ('other')");
	await expect(requireSealedMarkerFence(db)).rejects.toThrow(/sealed/);
	expect(await changeMarkerFence(db, 'seal', first)).toEqual({ id: first, expiresAt: null });
	await expect(requireSealedMarkerFence(db)).resolves.toBeUndefined();
	expect(await changeMarkerFence(db, 'acquire', first)).toEqual({ id: first, expiresAt: null });
	expect(await changeMarkerFence(db, 'release', first)).toEqual({ id: null, expiresAt: null });
	sqlite.exec("UPDATE markers SET title='released'");
	expect(await markerFence(db)).toEqual({ id: null, expiresAt: null });
});

it('expires an unsealed fence and refuses to seal a stale holder', async () => {
	await changeMarkerFence(db, 'acquire', first);
	sqlite.exec('UPDATE marker_writer_fence SET expires_at=0');
	sqlite.exec("UPDATE markers SET title='still writable'");
	expect(await changeMarkerFence(db, 'seal', first)).toBeNull();
	expect(await changeMarkerFence(db, 'acquire', other)).toMatchObject({ id: other });
	expect(await changeMarkerFence(db, 'release', first)).toBeNull();
});
