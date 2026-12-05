import { readFileSync } from 'node:fs';
import { render } from 'svelte/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import InvestmentDetails from '$lib/components/InvestmentDetails.svelte';
import { loadInvestments, type InvestmentDetailsData } from '$lib/finance/investments-data';
import type { InvestmentObservation } from '$lib/finance/investments';
import InvestmentsPage from './investments/+page.svelte';

vi.mock('$app/state', () => ({
	page: { url: new URL('https://dashboard.example/investments') }
}));

const source = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const dashboard = source('./+page.svelte');
const standalone = source('./investments/+page.svelte');

function disclosure(id: string) {
	return dashboard.match(new RegExp(`<details\\b[^>]*id="${id}"[\\s\\S]*?<\\/details>`))?.[0];
}

describe('Investments detail entry points', () => {
	it('mounts the read-only detail below the graph on first open, like Benefits', () => {
		const panel = disclosure('investments-details');
		expect(panel).toBeDefined();
		expect(dashboard.indexOf('id="investments-details"')).toBeGreaterThan(
			dashboard.indexOf('<BalanceChart')
		);
		expect(panel).toContain('<InvestmentDetails hideAmounts={controls.hideAmounts} />');
		const normalize = (value: string | undefined) =>
			value
				?.replaceAll('investments', 'benefits')
				.replaceAll('Investments', 'Benefits')
				.replaceAll('InvestmentDetails', 'BenefitDetails');
		expect(normalize(panel)).toBe(disclosure('benefits-details'));
		expect(dashboard).toContain('href="/investments"');
		expect(dashboard).not.toContain('PriceSources');
	});

	it('keeps the full route and its price editor on the shared view', () => {
		expect(standalone).toMatch(
			/<InvestmentDetails\s+{data}\s+hideAmounts={hidden}\s+toggleAmounts={toggle}/
		);
		expect(standalone).toContain('reconnectHref="/investments?online=1"');
		expect(standalone).toMatch(/{#snippet priceSources\(\)}\s*<PriceSources \/>/);
		expect(standalone).toContain('readBenefitPrivacy(storage)');
		expect(standalone).toContain('writeBenefitPrivacy(storage, hidden)');
		expect(source('./investments/+page.ts')).toContain('loadInvestments(fetch)');
	});
});

const current: InvestmentObservation = {
	id: 'correction',
	instrument_id: 'synthetic-instrument',
	metric: 'unit_price',
	exact_amount: '12.34567890123456789',
	currency: 'USD',
	value_status: 'reported',
	missing_reason: null,
	price_kind: 'nav',
	source_date: '2030-01-02',
	source_at: null,
	time_basis: 'nav_as_of',
	quote_delay_seconds: null,
	captured_at: '2030-01-04T00:00:00.000Z',
	supersedes_id: 'original'
};
const data: InvestmentDetailsData = {
	savedAt: '2030-01-05T00:00:00.000Z',
	unavailable: false,
	instruments: [
		{
			id: current.instrument_id,
			account_id: 'synthetic-account',
			provider_source: 'Example provider',
			native_security_id: 'synthetic-security',
			native_label: 'Example instrument',
			ticker: null,
			share_class: null,
			representation: 'security',
			observations: [
				current,
				{
					...current,
					id: 'original',
					exact_amount: null,
					value_status: 'missing',
					missing_reason: 'Synthetic provider withheld value',
					supersedes_id: null
				}
			],
			groups: [
				{
					key: 'synthetic-nav',
					metric: current.metric,
					price_kind: current.price_kind,
					currency: current.currency,
					time_basis: current.time_basis,
					precision: 'date',
					status: 'available',
					selected: current
				}
			]
		}
	]
};

it('renders identical observation history with exact decimals and conceals both amounts and notes', () => {
	const inline = render(InvestmentDetails, { props: { data, hideAmounts: false } }).body;
	const route = render(InvestmentsPage, { props: { data } }).body;
	const cards = (body: string) => body.match(/<article[\s\S]*?<\/article>/)?.[0];

	expect(cards(inline)).toBeDefined();
	expect(cards(inline)).toBe(cards(route));
	expect(inline).toContain('12.34567890123456789 USD');
	expect(inline).toContain('Source as of 2030-01-02');
	expect(inline).toContain('Captured at 2030-01-04T00:00:00.000Z');
	expect(inline).toContain('Source history (2)');
	expect(inline).toContain('Explicit correction of an earlier observation');
	expect(inline).toContain('Synthetic provider withheld value');
	expect(inline).toContain('/?online=1');
	expect(route).toContain('/investments?online=1');
	expect(route).toContain('Price sources');
	expect(inline).not.toContain('Price sources');

	const concealed = render(InvestmentDetails, { props: { data, hideAmounts: true } }).body;
	expect(concealed).toContain('Hidden');
	expect(concealed).not.toContain('12.34567890123456789');
	expect(concealed).not.toContain('Synthetic provider withheld value');
	expect(concealed).toContain('Source history (2)');
});

afterEach(() => vi.unstubAllGlobals());

it('loads authenticated observations, reuses cache on initial failure and requires fresh data on Reload', async () => {
	let saved: Response | undefined;
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal('caches', {
		open: () => ({
			async match(path: string) {
				expect(path).toBe('/api/investments');
				return saved?.clone();
			},
			async put(path: string, response: Response) {
				expect(path).toBe('/api/investments');
				saved = response.clone();
			}
		})
	});

	const request = vi.fn<typeof fetch>(async () => Response.json({ instruments: data.instruments }));
	expect(await loadInvestments(request)).toEqual({ ...data, savedAt: null });
	expect(request).toHaveBeenCalledExactlyOnceWith(
		'/api/investments',
		expect.objectContaining({
			cache: 'no-store',
			redirect: 'error',
			signal: expect.any(AbortSignal)
		})
	);

	request.mockImplementation(async () => new Response('Unavailable', { status: 503 }));
	expect(await loadInvestments(request)).toEqual({ ...data, savedAt: expect.any(String) });
	await expect(loadInvestments(request, true)).rejects.toThrow();
	expect(await loadInvestments(request)).toEqual({ ...data, savedAt: expect.any(String) });

	saved = undefined;
	expect(await loadInvestments(request)).toEqual({
		instruments: [],
		savedAt: null,
		unavailable: true
	});
});
