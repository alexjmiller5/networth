<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import IconEye from '@tabler/icons-svelte/icons/eye';
	import IconEyeOff from '@tabler/icons-svelte/icons/eye-off';
	import IconRefresh from '@tabler/icons-svelte/icons/refresh';
	import { loadInvestments, type InvestmentDetailsData } from '#lib/finance/investments-data.ts';
	import {
		INVESTMENT_METRICS,
		type InvestmentObservation,
		type InvestmentGroup
	} from '#lib/finance/investments.ts';
	let {
		data,
		hideAmounts,
		reconnectHref = '/?online=1',
		heading,
		priceSources,
		toggleAmounts
	}: {
		data?: InvestmentDetailsData;
		hideAmounts: boolean;
		reconnectHref?: string;
		heading?: Snippet;
		priceSources?: Snippet;
		toggleAmounts?: () => void;
	} = $props();
	let loading = $state(false);
	let refreshError = $state('');
	const labels: Record<InvestmentGroup['status'], string> = {
		available: 'Source reported',
		missing: 'Not reported',
		conflict: 'Conflicting source observations',
		'invalid-history': 'Correction history needs review',
		incomplete: 'Complete history unavailable',
		undated: 'Source date unknown',
		unresolved: 'Instrument classification unresolved'
	};
	function amount(row: InvestmentObservation): string {
		if (hideAmounts) return 'Hidden';
		if (row.exact_amount === null) return 'Not reported';
		return `${row.exact_amount}${row.currency ? ` ${row.currency}` : ' native units'}`;
	}
	onMount(() => {
		if (!data) void refresh(false);
	});

	async function refresh(fresh = true) {
		if (loading) return;
		loading = true;
		refreshError = '';
		try {
			data = await loadInvestments(fetch, fresh);
		} catch {
			refreshError =
				'Could not reload investment observations. Any previous observations remain shown.';
		} finally {
			loading = false;
		}
	}
</script>

<div class="flex flex-col gap-5">
	<header class="flex flex-wrap items-end justify-between gap-4">
		<div>
			{@render heading?.()}
			<p class="mt-1 max-w-2xl text-sm text-muted-foreground">
				Native units, prices, and provider values, each with its own source date. The dashboard
				values accounts from ledger positions and the daily price cache; these observations
				cross-check it.
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if toggleAmounts}
				<Button
					variant="outline"
					class="min-h-11"
					aria-pressed={hideAmounts}
					onclick={toggleAmounts}
				>
					{#if hideAmounts}<IconEye size={16} />Show amounts{:else}<IconEyeOff size={16} />Hide
						amounts{/if}
				</Button>
			{/if}
			<Button
				variant="outline"
				class="min-h-11"
				disabled={loading}
				aria-label="Reload investment observations"
				onclick={() => refresh()}
			>
				<IconRefresh size={16} />{loading ? 'Reloading' : 'Reload'}
			</Button>
		</div>
	</header>
	{@render priceSources?.()}
	{#if data?.savedAt}<p role="status" class="text-sm text-muted-foreground">
			Showing saved observations from {new Date(data.savedAt).toLocaleString()}.
			<a href={reconnectHref} data-sveltekit-reload class="underline">Reconnect</a>
		</p>{/if}
	{#if refreshError}<p role="alert" class="rounded-lg border border-destructive/30 p-3 text-sm">
			{refreshError}
		</p>{/if}
	{#if !data}
		<p role="status" class="text-sm text-muted-foreground">Loading investment observations…</p>
	{:else}
		{#if data.unavailable}<section role="status" class="rounded-xl border border-dashed p-8">
				<h2 class="font-medium">Investment observations unavailable</h2>
				<p class="mt-2 text-sm text-muted-foreground">
					The source could not be read. Reload to try again. Your ledger balances remain available
					on the dashboard.
				</p>
			</section>{:else if !data.instruments.length}<section
				class="rounded-xl border border-dashed p-8"
			>
				<h2 class="font-medium">No native observations recorded</h2>
				<p class="mt-2 text-sm text-muted-foreground">
					No observations means unknown, not a zero balance.
				</p>
			</section>{/if}
		{#each data.instruments as instrument (instrument.id)}
			<article class="min-w-0 rounded-xl border bg-card p-4 sm:p-6">
				<header class="mb-5 min-w-0 break-words">
					<p class="text-xs text-muted-foreground">{instrument.provider_source}</p>
					<h2 class="mt-1 text-lg font-semibold">
						{instrument.native_label ?? instrument.native_security_id}
					</h2>
					<p class="mt-1 text-xs text-muted-foreground">
						{instrument.native_security_id}{#if instrument.share_class}
							· {instrument.share_class}{/if}{#if instrument.representation === 'custody_cash'}
							· Custody cash cross-check, not an additional asset{/if}
					</p>
				</header>
				<div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
					{#each instrument.groups as group (group.key)}<section
							class="min-w-0 rounded-lg border p-4"
						>
							<h3 class="text-sm font-medium">
								{INVESTMENT_METRICS[group.metric]}{#if group.price_kind}
									· {group.price_kind.replaceAll('_', ' ')}{/if}
							</h3>
							<p class="mt-2 break-words text-lg font-semibold tabular-nums">
								{group.selected ? amount(group.selected) : labels[group.status]}
							</p>
							<p class="mt-2 text-xs text-muted-foreground">
								{group.time_basis.replaceAll('_', ' ')} · {group.precision === 'date'
									? 'Date only'
									: group.precision === 'timestamp'
										? 'Timestamp'
										: 'Undated'}
							</p>
							{#if group.selected}{@render timing(group.selected)}{/if}
						</section>{/each}
				</div>
				{#if !instrument.groups.length}<p class="text-sm text-muted-foreground">
						No eligible current observations. Future source dates never value an earlier view.
					</p>{/if}
				<details class="mt-5 border-t pt-3">
					<summary class="min-h-11 cursor-pointer text-sm font-medium">
						Source history ({instrument.observations.length})
					</summary>
					<div class="flex flex-col divide-y">
						{#each instrument.observations as row, index (`${row.id}:${index}`)}<div
								class="min-w-0 py-3"
							>
								<p class="text-sm font-medium">
									{INVESTMENT_METRICS[row.metric]}{#if row.price_kind}
										· {row.price_kind.replaceAll('_', ' ')}{/if}
								</p>
								<p class="mt-1 break-words font-medium tabular-nums">{amount(row)}</p>
								{@render timing(row)}
								{#if row.supersedes_id}<p class="mt-1 text-xs text-muted-foreground">
										Explicit correction of an earlier observation
									</p>{/if}
								{#if row.missing_reason}<p class="mt-1 break-words text-xs text-muted-foreground">
										{hideAmounts ? 'Hidden' : row.missing_reason}
									</p>{/if}
							</div>{/each}
					</div>
				</details>
			</article>
		{/each}
		<p class="text-xs text-muted-foreground">
			Units from different instruments are never added together. Trade execution prices do not fill
			missing NAVs. Reload reads saved source observations; it does not collect new provider data.
		</p>
	{/if}
</div>
{#snippet timing(row: InvestmentObservation)}
	<p class="mt-2 break-words text-xs text-muted-foreground">
		Source as of {row.source_date ?? row.source_at ?? 'unknown'}
	</p>
	<p class="mt-1 break-words text-xs text-muted-foreground">Captured at {row.captured_at}</p>
	{#if row.quote_delay_seconds !== null}<p class="mt-1 text-xs text-muted-foreground">
			Source-reported delay: {row.quote_delay_seconds} seconds
		</p>{/if}
{/snippet}
