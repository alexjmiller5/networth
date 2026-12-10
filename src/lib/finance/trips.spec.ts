import { expect, it } from 'vitest';
import { tripFor, tripRegistry, tripAssignments, AMBIGUOUS_TRIP, UNASSIGNED_TRIP } from './trips';
const trips = [
	{ id: 't1', name: 'Trip one', intervals: [{ start: '2026-01-01', end: '2026-01-03' }] },
	{ id: 't2', name: 'Trip two', intervals: [{ start: '2026-01-03', end: '2026-01-05' }] }
];
const row = {
	source: 'bank',
	source_id: 'x',
	account_id: 'a',
	date: '2026-01-03',
	amount: -10,
	category: 'Cost'
};
const assignment = (trip_id: string | null, share_id: string | null = null) => ({
	id: [
		...new TextEncoder().encode(
			JSON.stringify(share_id ? ['share', null, null, share_id] : ['txn', 'bank', 'x', null])
		)
	]
		.map((b) => b.toString(16).padStart(2, '0'))
		.join(''),
	piece_kind: share_id ? ('share' as const) : ('txn' as const),
	txn_source: share_id ? null : 'bank',
	txn_source_id: share_id ? null : 'x',
	share_id,
	trip_id
});
it('projects only valid live canonical assignment identities and preserves explicit clears', () => {
	const live = assignment(null);
	expect(
		tripAssignments([live, { ...assignment('t1', 'gone'), deleted_at: '2026-01-01' }])
	).toEqual([live]);
	for (const invalid of [
		{ ...live, id: 'other' },
		{ ...live, share_id: 'mixed' },
		{ ...live, txn_source: null },
		{ ...live, trip_id: '' },
		{ ...live, piece_kind: 'other' },
		{ ...live, txn_source_id: '' }
	])
		expect(() => tripAssignments([invalid])).toThrow();
	expect(() => tripAssignments([live, live])).toThrow();
	const share = assignment('t2', 'owned');
	expect(tripAssignments([share])).toEqual([share]);
});
it('uses current exact-piece assignments before dates and diagnoses conflicting settlement evidence', () => {
	const data = { trips, settlements: {}, assignments: [assignment('t2')] };
	expect(tripFor({ ...row, date: '2026-01-01' }, data).key).toBe('trip:id:t2');
	expect(tripFor(row, { ...data, settlements: { 'bank:x': ['t2'] } }).key).toBe('trip:id:t2');
	expect(tripFor(row, { ...data, settlements: { 'bank:x': ['t1'] } }).key).toBe(AMBIGUOUS_TRIP);
	expect(tripFor(row, { ...data, assignments: [assignment('missing')] }).key).toBe(AMBIGUOUS_TRIP);
	expect(tripFor(row, { ...data, assignments: [assignment('t1'), assignment('t2')] }).key).toBe(
		AMBIGUOUS_TRIP
	);
	expect(
		tripFor({ ...row, date: '2026-01-01' }, { ...data, assignments: [assignment(null)] }).key
	).toBe('trip:id:t1');
	expect(tripFor({ ...row, source: 'other', date: '2026-01-01' }, data).key).toBe('trip:id:t1');
});
it('applies share decisions only to that piece and never borrows a split parent assignment', () => {
	const data = {
		trips,
		settlements: {},
		assignments: [assignment('t2'), assignment('t1', 'owned')]
	};
	expect(tripFor({ ...row, share_id: 'owned' }, data).key).toBe('trip:id:t1');
	expect(tripFor({ ...row, share_id: 'sibling' }, data).key).toBe(AMBIGUOUS_TRIP);
	expect(tripFor({ ...row, share_id: null }, data).key).toBe(AMBIGUOUS_TRIP);
	expect(tripFor({ ...row, shares: [{ amount: -5, category: 'Cost' }] }, data).key).toBe(
		AMBIGUOUS_TRIP
	);
	expect(tripFor({ ...row, share_id: 'owned', date: '2026-02-01' }, data).key).toBe('trip:id:t1');
});
it('keeps each overlapping flow in one temporary bucket with reviewable candidates', () => {
	expect(tripFor(row, { trips, settlements: {} })).toEqual({
		key: AMBIGUOUS_TRIP,
		candidates: ['t1', 't2'],
		reason: 'Overlapping trips'
	});
	expect(tripFor({ ...row, date: '2026-01-01' }, { trips, settlements: {} }).key).toBe(
		'trip:id:t1'
	);
	expect(tripFor({ ...row, date: '2026-01-05' }, { trips, settlements: {} }).key).toBe(
		'trip:id:t2'
	);
	expect(tripFor({ ...row, date: '2026-01-06' }, { trips, settlements: {} }).key).toBe(
		UNASSIGNED_TRIP
	);
});
it('uses consistent valid settlement provenance ahead of dates and diagnoses conflicts', () => {
	expect(tripFor(row, { trips, settlements: { 'bank:x': ['t2', 't2'] } }).key).toBe('trip:id:t2');
	expect(
		tripFor({ ...row, date: '2026-02-01' }, { trips, settlements: { 'bank:x': ['t1'] } }).key
	).toBe('trip:id:t1');
	expect(tripFor(row, { trips, settlements: { 'bank:x': ['t1', 't2'] } }).key).toBe(AMBIGUOUS_TRIP);
	expect(tripFor(row, { trips, settlements: { 'bank:x': ['missing'] } }).key).toBe(AMBIGUOUS_TRIP);
});
it('uses the current date range only for completed or in-progress journeys', () => {
	const completed = {
		id: 't1',
		name: 'Current label',
		status: 'Completed',
		start_on: '2026-01-01',
		end_on: '2026-01-03'
	};
	const registry = tripRegistry([
		completed,
		{ ...completed, id: 't2', status: 'Planned' },
		{ ...completed, id: 't3', end_on: null },
		{ ...completed, id: 't4', deleted_at: '2026-01-01' },
		{ ...completed, id: 't5', status: 'In Progress' }
	]);
	expect(registry[0]).toEqual({
		id: 't1',
		name: 'Current label',
		intervals: [{ start: '2026-01-01', end: '2026-01-03' }]
	});
	expect(registry.slice(1).map((trip) => [trip.id, trip.intervals.length])).toEqual([
		['t2', 0],
		['t3', 0],
		['t5', 1]
	]);
	expect(() => tripRegistry([{ ...completed, end_on: '2026-02-30' }])).toThrow('Invalid trip date');
	expect(() => tripRegistry([{ ...completed, end_on: '2025-01-01' }])).toThrow(
		'Invalid trip interval'
	);
	expect(() => tripRegistry([completed, completed])).toThrow('Duplicate trip identity');
});

it('does not confuse a registered trip ID with a diagnostic bucket', () => {
	expect(
		tripFor(row, {
			trips: [{ id: 'ambiguous', name: 'Named trip', intervals: [] }],
			settlements: { 'bank:x': ['ambiguous'] }
		}).key
	).not.toBe(AMBIGUOUS_TRIP);
});
