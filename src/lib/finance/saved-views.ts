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

export interface SharedView {
	id: string;
	name: string;
	order: number;
	revision: { updated_at: string; hub_at: string | null };
	partial: boolean;
	filters: Partial<SavedView['filters']>;
}
export function clearImportedViews(storage: Storage | undefined) {
	storage?.removeItem(KEY);
}
// A retry or a second tab imports the same browser view only once.
export async function importId(view: SavedView) {
	const bytes = await crypto.subtle.digest(
		'SHA-256',
		new TextEncoder().encode(JSON.stringify(view))
	);
	const hex = Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
	return [
		hex.slice(0, 8),
		hex.slice(8, 12),
		'8' + hex.slice(13, 16),
		'a' + hex.slice(17, 20),
		hex.slice(20, 32)
	].join('-');
}
