import type { EstateSource, HubRow } from './estate';
import { readEstate } from './estate';
import { tripRegistry, tripAssignments, type TripData } from '#lib/finance/trips.ts';
export async function readTrips(source: EstateSource): Promise<TripData> {
	try {
		const { rows } = await readEstate(source, ['trips', 'expense_trip_assignments'], {
			slices: ['trip_settlements']
		});
		const settlements: Record<string, string[]> = {};
		for (const row of rows.trip_settlements ?? []) {
			if (row.deleted_at != null) continue;
			if (
				typeof row.from_ref !== 'string' ||
				!/^[a-z][a-z0-9_]*:.+/.test(row.from_ref) ||
				typeof row.to_ref !== 'string' ||
				!row.to_ref
			)
				throw Error('Invalid settlement identity');
			(settlements[row.from_ref] ??= []).push(row.to_ref);
		}
		return {
			trips: tripRegistry(rows.trips ?? []),
			settlements,
			assignments: tripAssignments(rows.expense_trip_assignments ?? [])
		};
	} catch {
		return { trips: [], settlements: {}, unavailable: true };
	}
}
