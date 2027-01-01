<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import IconEye from '@tabler/icons-svelte/icons/eye';
	import IconEyeOff from '@tabler/icons-svelte/icons/eye-off';
	import IconRefresh from '@tabler/icons-svelte/icons/refresh';
	import { loadBenefits, type BenefitDetailsData } from '#lib/finance/benefits-data.ts';
	import {
		BENEFIT_METRICS,
		benefitMoney,
		type BenefitObservation,
		type BenefitPlan
	} from '#lib/finance/benefits.ts';
	const kindLabels = {
		fsa: 'Flexible spending',
		retiree_health: 'Conditional retiree health',
		lsa: 'Lifestyle spending account',
		commuter: 'Commuter benefits'
	} satisfies Record<BenefitPlan['kind'], string>;
	let {
		data,
		hideAmounts,
		reconnectHref = '/?online=1',
		heading,
		toggleAmounts
	}: {
		data?: BenefitDetailsData;
		hideAmounts: boolean;
		reconnectHref?: string;
		heading?: Snippet;
		toggleAmounts?: () => void;
	} = $props();
	let refreshing = $state(false);
	let refreshError = $state('');
	const metrics = Object.entries(BENEFIT_METRICS) as [keyof typeof BENEFIT_METRICS, string][];

	onMount(() => {
		if (!data) void refresh();
	});

	async function refresh() {
		if (refreshing) return;
		refreshing = true;
		refreshError = '';
		try {
			data = await loadBenefits(fetch, Boolean(data));
		} catch {
			refreshError = data
				? 'Could not reload benefits. Previous observations are still shown.'
				: 'Benefits could not be loaded.';
		} finally {
			refreshing = false;
		}
	}
	function metricText(observation: BenefitObservation, key: keyof typeof BENEFIT_METRICS) {
		if (key === 'vested_balance' && observation.vested_visibility === 'suppressed')
			return 'Suppressed by provider';
		return benefitMoney(observation[key], observation.currency, hideAmounts);
	}
	const capturedAt = (value: string) => `${value.slice(0, 10)} ${value.slice(11, 19)} UTC`;
</script>

<div class="flex flex-col gap-5">
	<header class="flex flex-wrap items-end justify-between gap-4">
		<div class="min-w-0">
			{@render heading?.()}
			<p class="mt-1 max-w-xl text-sm text-muted-foreground">
				Provider-reported elections, claims, and conditional credits. Separate from liquid balances
				and net worth.
			</p>
		</div>
		<div class="flex flex-wrap gap-2">
			{#if toggleAmounts}
				<Button
					variant="outline"
					class="min-h-11"
					aria-label={hideAmounts ? 'Show amounts' : 'Hide amounts'}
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
				aria-label="Reload benefits"
				disabled={refreshing}
				onclick={refresh}
			>
				<IconRefresh size={16} class={refreshing ? 'animate-spin' : ''} />{refreshing
					? data
						? 'Reloading'
						: 'Loading'
					: 'Reload'}
			</Button>
		</div>
	</header>
	{#if data?.savedAt}<p role="status" class="text-sm text-muted-foreground">
			Showing saved data from {new Date(data.savedAt).toLocaleString()}.
			<a href={reconnectHref} data-sveltekit-reload class="underline">Reconnect</a>
		</p>{/if}
	{#if refreshError}<p
			role="alert"
			class="rounded-lg border border-destructive/30 p-3 text-sm text-destructive"
		>
			{refreshError}
			{#if !data?.savedAt}
				<a href={reconnectHref} data-sveltekit-reload class="underline">Reconnect</a>
			{/if}
		</p>{/if}
	{#if !data}
		{#if !refreshError}
			<p role="status" class="text-sm text-muted-foreground">Loading benefits…</p>
		{/if}
	{:else}
		{#if !data.plans.length}<div class="rounded-xl border border-dashed p-8 text-center">
				<h2 class="font-medium">No benefit plans available</h2>
				<p class="mt-1 text-sm text-muted-foreground">
					Provider observations will appear here when recorded.
				</p>
			</div>{/if}
		{#each data.plans as plan (plan.id)}
			<article class="min-w-0 overflow-hidden rounded-xl border bg-card" data-plan-id={plan.id}>
				<header class="flex flex-wrap items-start justify-between gap-3 border-b p-4 sm:p-6">
					<div class="min-w-0 break-words">
						<p class="text-xs font-medium text-muted-foreground">{plan.provider}</p>
						<h2 class="mt-1 text-lg font-semibold">{plan.name}</h2>
						<p class="mt-1 text-xs text-muted-foreground">
							{kindLabels[plan.kind]} · {plan.currency}{#if plan.native_plan_id}
								· Plan {plan.native_plan_id}{/if}
						</p>
					</div>
					<span class="rounded-full bg-muted px-2.5 py-1 text-xs capitalize text-muted-foreground">
						{plan.status}
					</span>
				</header>
				{#if !plan.years.length}<p class="p-4 text-sm text-muted-foreground sm:p-6">
						No observations recorded for this plan.
					</p>{/if}
				{#each plan.years as group (group.year)}
					<section
						class="border-b p-4 last:border-b-0 sm:p-6"
						aria-label={group.year ? `Plan year ${group.year}` : 'Plan year not reported'}
					>
						<h3 class="mb-3 text-sm font-semibold">
							{group.year ? `Plan year ${group.year}` : 'Plan year not reported'}
						</h3>
						{@render observationView(group.observations[0])}
						{#if group.observations.length > 1}<details class="mt-5 border-t pt-3">
								<summary class="min-h-9 cursor-pointer text-sm font-medium text-muted-foreground">
									Other observations ({group.observations.length - 1})
								</summary>
								<div class="mt-3 flex flex-col gap-5">
									{#each group.observations.slice(1) as observation (observation.id)}<div
											class="rounded-lg border p-3 sm:p-4"
										>
											{@render observationView(observation)}
										</div>{/each}
								</div>
							</details>{/if}
					</section>
				{/each}
			</article>
		{/each}
		<p class="text-xs text-muted-foreground">
			Each amount is an independent source observation. Reload reads stored observations; it does
			not collect new provider data.
		</p>
	{/if}
</div>

{#snippet observationView(observation: BenefitObservation)}
	<div class="mb-4 flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted-foreground">
		<p class="font-medium">Source as of {observation.source_as_of ?? 'unknown'}</p>
		<p>Captured at {capturedAt(observation.observed_at)}</p>
	</div>
	<dl class="grid grid-cols-2 gap-x-4 gap-y-5 lg:grid-cols-4">
		{#each metrics as [key, label]}<div class="min-w-0" data-benefit-metric={key}>
				<dt class="mb-1 text-xs text-muted-foreground">{label}</dt>
				<dd class="break-words text-base font-medium tabular-nums sm:text-lg">
					{metricText(observation, key)}
				</dd>
			</div>{/each}
	</dl>
	{#if observation.eligibility_status}<div class="mt-5 border-t pt-3 text-sm">
			<span class="font-medium">Eligibility</span>
			<p class="mt-1 break-words text-muted-foreground">
				{hideAmounts ? 'Hidden' : observation.eligibility_status}
			</p>
		</div>{/if}
{/snippet}
