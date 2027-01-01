import { readEstate, type EstateSource, type HubRow } from './estate';
import { assembleRewards, type RewardOptions, type Rewards } from '#lib/finance/rewards.ts';
import { selectRewardEventHeads } from '#lib/finance/reward-history.ts';
import { spendKind } from '#lib/finance/reward-periods.ts';
import {
	cashRewardRate,
	datedCashRewards,
	type CashRewardEntry
} from '#lib/finance/cash-rewards.ts';
import type { PurchaseCashback } from '#lib/finance/cashback.ts';
import type { Estate } from '#lib/finance/assemble.ts';
import type { Txn } from '#lib/finance/types.ts';

export const LEGACY = ['id', 'program', 'points', 'scraped_at', 'deleted_at'];
const TABLES = [
	'reward_programs',
	'reward_components',
	'reward_events',
	'points_balances',
	'reward_terms',
	'redemption_valuations'
];

export interface RewardsView extends Rewards {
	typedUnavailable: boolean;
	valuesUnavailable: boolean;
	today: string;
	purchaseCashback: PurchaseCashback[] | null;
	cashRewards: CashRewardEntry[] | null;
}
export type RewardValue = { program_id: string; value_per_unit: string; revision: number };

export async function readRewardValues(
	db: D1Database | undefined
): Promise<{ values: RewardValue[]; unavailable: boolean }> {
	if (!db) return { values: [], unavailable: true };
	try {
		const { results } = await db
			.prepare('SELECT program_id, value_per_unit, revision FROM reward_values ORDER BY program_id')
			.all<RewardValue>();
		return { values: results, unavailable: false };
	} catch {
		return { values: [], unavailable: true };
	}
}

const current = (r: HubRow) => r.deleted_at == null;
const textOrNull = (v: unknown) => (typeof v === 'string' ? v : null);
/** Posted rows of the cards that carry reward programs, with the overlay facts eligibility needs. */
async function readCardLedgers(
	source: EstateSource,
	cards: Set<string>
): Promise<Pick<RewardOptions, 'ledgers' | 'ledgerUnavailable'>> {
	const owned = (r: Record<string, HubRow[]>) =>
		(r.accounts ?? []).filter((a) => current(a) && cards.has(String(a.id)));
	const ledgers = (r: Record<string, HubRow[]>) => {
		const sources = [...new Set(owned(r).map((a) => a.source))];
		if (sources.some((s) => typeof s !== 'string' || !/^[a-z][a-z0-9_]*$/.test(s)))
			throw new Error('Invalid source');
		return sources.map((s) => `txns_${s}`);
	};
	// Like /api/finance, a paged ledger read is used as is: rows are keyed by id, so pages never double count.
	const { rows } = await readEstate(source, ['accounts', 'overlay', 'categories'], {
		expand: ledgers
	});
	// overlay rows store categories.id; eligibility rules read the name
	const categoryName = new Map(rows.categories.map((c) => [c.id, c.name]));
	const overlay = new Map(
		rows.overlay.filter(current).map((o) => [`${o.source}:${o.source_id}`, o] as const)
	);
	const result: NonNullable<RewardOptions['ledgers']> = {};
	for (const a of owned(rows)) {
		const id = String(a.id);
		result[id] = {
			currency: String(a.currency),
			rows: (rows[`txns_${a.source}`] ?? [])
				.filter((t) => current(t) && t.account_id === id && t.status !== 'Pending')
				.map((t) => {
					const o = overlay.get(`${a.source}:${t.id}`);
					return {
						account_id: id,
						date: String(t.date),
						posted_date: textOrNull(t.posted_date),
						amount: t.amount as number,
						name: textOrNull(t.name),
						bank_category: textOrNull(t.bank_category),
						category: textOrNull(categoryName.get(o?.category_id)),
						internal: o?.internal === 1 || o?.internal === true
					};
				})
		};
	}
	return { ledgers: result };
}

const money = (n: number) => (n.toFixed(2).replace(/\.?0+$/, '') || '0').replace(/^-0$/, '0');

/** Typed rewards with terms, valuations, owner values and linked spend. Throws when typed tables fail. */
export async function loadRewards(input: {
	source: EstateSource;
	db: D1Database | undefined;
	today: string;
	/** Loaded only when spend links exist; their ledger rows give the proved spend. */
	estate: () => Promise<Pick<Estate, 'accounts' | 'txns'>>;
}): Promise<RewardsView> {
	const [{ rows, complete }, owner] = await Promise.all([
		readEstate(input.source, TABLES, { slices: ['reward_links'] }),
		readRewardValues(input.db)
	]);
	// Links matter only for earn events and valuations only for redeem events.
	const kinds = new Set(rows.reward_events.filter((e) => e.deleted_at == null).map((e) => e.kind));
	const edges = kinds.has('earn') ? rows.reward_links : [];
	const valuations = kinds.has('redeem') ? rows.redemption_valuations : [];
	const live = edges.filter((e) => e.deleted_at == null);
	const purchaseCashback = new Map<string, PurchaseCashback>();
	const byEvent = new Map<string, Set<string>>();
	let ledger = new Map<string, Txn>();
	let currency = new Map<string, string | undefined>();
	const links: { event_id: string; amount: string; currency: string }[] = [];
	if (live.length) {
		const estate = await input.estate();
		currency = new Map(estate.accounts.map((a) => [a.id, a.currency]));
		ledger = new Map(estate.txns.map((t) => [`${t.source}:${t.source_id}`, t]));
		for (const e of live) {
			const refs = byEvent.get(String(e.to_ref)) ?? new Set<string>();
			refs.add(String(e.from_ref));
			byEvent.set(String(e.to_ref), refs);
		}
		for (const [event_id, refs] of byEvent) {
			const cited = [...refs].map((ref) => ledger.get(ref));
			// One unresolved citation would understate spend and overstate the rate: drop the event.
			if (cited.some((t) => !t || !t.account_id || !currency.get(t.account_id))) continue;
			for (const t of cited)
				links.push({
					event_id,
					amount: money(-t!.amount),
					currency: currency.get(t!.account_id!)!
				});
		}
	}
	// Statement-period earnings are rated against their cards' posted purchases.
	const cards = new Set(
		rows.reward_programs
			.filter(current)
			.flatMap((p) => (typeof p.account_id === 'string' ? [p.account_id] : []))
	);
	let card: Pick<RewardOptions, 'ledgers' | 'ledgerUnavailable'> = {};
	if (cards.size && rows.reward_events.some((e) => current(e) && e.period_start != null))
		try {
			card = await readCardLedgers(input.source, cards);
		} catch {
			card = { ledgerUnavailable: 'Card purchases could not be read. Try refreshing.' };
		}
	const rewards = assembleRewards(
		rows.reward_programs,
		rows.reward_components,
		rows.reward_events,
		rows.points_balances,
		{
			complete,
			today: input.today,
			terms: rows.reward_terms,
			valuations,
			values: owner.values,
			links,
			...card
		}
	);
	const cashRewards: CashRewardEntry[] = [];
	if (complete) {
		for (const program of rewards.programs) {
			for (const component of program.components) {
				const rate = cashRewardRate(program, component);
				if (rate === null) continue;
				for (const { head } of selectRewardEventHeads(component.events)) {
					if (
						!head ||
						head.kind !== 'earn' ||
						head.state !== 'posted' ||
						head.units_delta === null ||
						head.period_start ||
						head.period_end_exclusive
					)
						continue;
					const refs = byEvent.get(head.id);
					if (!refs?.size) {
						cashRewards.push(...datedCashRewards(component.id, rate, head));
						continue;
					}
					if (refs.size !== 1) continue;
					const [ref] = refs;
					const purchase = ledger.get(ref);
					const amount = Number(head.units_delta);
					if (
						!purchase?.source ||
						!purchase.source_id ||
						!purchase.account_id ||
						program.account_id !== purchase.account_id ||
						currency.get(purchase.account_id) !== 'USD' ||
						purchase.synthetic ||
						purchase.status?.toLowerCase() === 'pending' ||
						!Number.isFinite(amount) ||
						amount < 0 ||
						spendKind({
							...purchase,
							account_id: purchase.account_id,
							posted_date: purchase.posted_date ?? null,
							name: purchase.name ?? null,
							bank_category: purchase.bank_category ?? null,
							category: purchase.category ?? null,
							internal: !!purchase.internal
						}) !== 'purchase'
					)
						continue;
					cashRewards.push(...datedCashRewards(component.id, rate, head, purchase.date));
					if (rate !== 1) continue;
					const purchaseKey = JSON.stringify([component.id, ref]);
					purchaseCashback.set(purchaseKey, {
						source: purchase.source,
						sourceId: purchase.source_id,
						componentId: component.id,
						date: purchase.date,
						amount: (purchaseCashback.get(purchaseKey)?.amount ?? 0) + amount
					});
				}
			}
		}
	}
	return {
		...rewards,
		purchaseCashback: complete ? [...purchaseCashback.values()] : null,
		cashRewards: complete ? cashRewards : null,
		typedUnavailable: false,
		valuesUnavailable: owner.unavailable,
		today: input.today
	};
}
