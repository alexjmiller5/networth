<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { formatMoney } from '$lib/finance/display';
	import { statementReturn, type Rewards } from '$lib/finance/rewards';
	import { readDashboard } from '$lib/offline';

	let {
		dateStart,
		dateEnd,
		cardIds,
		cardLabel,
		hideAmounts
	}: {
		dateStart: string;
		dateEnd: string;
		cardIds: string[];
		cardLabel: (id: string) => string;
		hideAmounts: boolean;
	} = $props();

	let rewards = $state<Rewards & { typedUnavailable: boolean }>();
	let savedAt = $state<string | null>(null);
	let loading = $state(true);
	let failed = $state(false);
	const result = $derived(
		rewards && !rewards.typedUnavailable
			? statementReturn(rewards.programs, cardIds, dateStart, dateEnd)
			: null
	);

	async function load(refresh = false) {
		loading = true;
		failed = false;
		try {
			const response = await readDashboard<Rewards & { typedUnavailable: boolean }>(
				'/api/rewards',
				fetch,
				{ refresh, timeoutMs: 45_000 }
			);
			rewards = response.data;
			savedAt = response.savedAt;
		} catch {
			failed = true;
		} finally {
			loading = false;
		}
	}
	onMount(() => {
		void load();
	});
</script>

<div class="max-w-sm space-y-1 pb-2 text-left text-xs text-muted-foreground">
	<p>{dateStart} to {dateEnd} · Covered statements only</p>
	<div aria-live="polite">
		{#if result}
			<p class="text-lg font-semibold text-foreground tabular-nums">
				{hideAmounts
					? 'Hidden'
					: (result.estimated ? 'Estimated ' : '') +
						Number(result.rate).toLocaleString('en-US', {
							style: 'percent',
							maximumFractionDigits: 2
						})}
			</p>
			{#if !hideAmounts}
				<p>
					{formatMoney(Number(result.earned), false)}
					earned on {formatMoney(Number(result.spend), false)} in net posted purchases
				</p>
			{/if}
			<p>
				{result.periods}
				{result.periods === 1 ? 'statement' : 'statements'} across
				{result.cards} of {cardIds.length} selected cards
			</p>
			<details>
				<summary class="min-h-9 cursor-pointer py-2 underline">Included statement dates</summary>
				<!-- svelte-ignore a11y_no_noninteractive_tabindex (keyboard access to the scroll area) -->
				<div
					class="focus-visible:outline-ring max-h-48 overflow-y-auto"
					role="region"
					tabindex="0"
					aria-label="Included statement dates"
				>
					<ul class="space-y-1">
						{#each result.covered as window (`${window.accountId}:${window.start}`)}
							<li>{cardLabel(window.accountId)} · {window.start} to {window.end}</li>
						{/each}
					</ul>
				</div>
			</details>
		{:else if !cardIds.length}
			<p>No cards match the account filters.</p>
		{:else if loading}
			<p>Loading statement earnings…</p>
		{:else if rewards && !rewards.typedUnavailable}
			<p>No usable whole USD-valued statements in this range.</p>
		{:else if !failed}
			<p>Statement earnings coverage is unavailable.</p>
		{/if}
		{#if failed}
			<p>
				Could not load current statement earnings. {result ? 'Previous results are shown.' : ''}
			</p>
		{/if}
	</div>
	{#if savedAt}
		<p>Rewards data saved {new Date(savedAt).toLocaleString()}.</p>
	{/if}
	<p>
		Uses full card purchases, including rent and fronted purchases. Printed earnings can include
		welcome bonuses. Category, trip and transaction filters apply to the chart.
	</p>
	<div class="flex flex-wrap items-center gap-2">
		<a href="/rewards" class="underline">Reward details</a>
		{#if failed || savedAt || rewards?.typedUnavailable}
			<Button variant="ghost" size="sm" disabled={loading} onclick={() => load(true)}
				>Reload rewards</Button
			>
		{/if}
	</div>
</div>
