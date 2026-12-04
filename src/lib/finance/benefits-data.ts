import { readDashboard } from '../offline';
import type { Benefits } from './benefits';

export type BenefitDetailsData = Benefits & { savedAt: string | null };

export async function loadBenefits(
	request: typeof fetch,
	refresh = false
): Promise<BenefitDetailsData> {
	const result = await readDashboard<Benefits>('/api/benefits', request, { refresh });
	return { ...result.data, savedAt: result.savedAt };
}
