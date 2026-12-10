import type { Controls } from './controls';

const KEY = 'networth-saved-views';

export interface SavedView {
	name: string;
	filters: Omit<Controls, 'hideAmounts'>;
}

export function readSavedViews(storage: Pick<Storage, 'getItem'> | undefined): SavedView[] {
	try {
		const data: unknown = JSON.parse(storage?.getItem(KEY) ?? '[]');
		if (!Array.isArray(data)) return [];
		const seen = new Set<string>();
		return data.filter((entry) => {
			if (
				!entry ||
				typeof entry.name !== 'string' ||
				!entry.name.trim() ||
				!entry.filters ||
				typeof entry.filters !== 'object' ||
				Array.isArray(entry.filters)
			)
				return false;
			const key = entry.name.toLowerCase();
			if (seen.has(key)) return false;
			seen.add(key);
			return true;
		});
	} catch {
		return [];
	}
}

export function writeSavedViews(
	storage: Pick<Storage, 'setItem'> | undefined,
	views: SavedView[]
): boolean {
	if (!storage) return false;
	try {
		storage.setItem(KEY, JSON.stringify(views));
		return true;
	} catch {
		return false;
	}
}
