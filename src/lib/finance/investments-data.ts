import { readDashboard } from '../offline';
import type { Investments } from './investments';

export type InvestmentDetailsData = Investments & { savedAt: string | null; unavailable: boolean };

export async function loadInvestments(
	request: typeof fetch,
	refresh = false
): Promise<InvestmentDetailsData> {
	try {
		const result = await readDashboard<Investments>('/api/investments', request, { refresh });
		return { ...result.data, savedAt: result.savedAt, unavailable: false };
	} catch (error) {
		if (refresh) throw error;
		return { instruments: [], savedAt: null, unavailable: true };
	}
}
