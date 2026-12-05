import { loadInvestments } from '$lib/finance/investments-data';
import type { PageLoad } from './$types';

export const load: PageLoad = ({ fetch }) => loadInvestments(fetch);
