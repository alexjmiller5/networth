<script lang="ts">
	import { untrack } from 'svelte';
	import { Input } from '$lib/components/ui/input';
	import type { Estate } from '$lib/finance/assemble';
	import { formatMoney } from '$lib/finance/display';
	import {
		runwayBaseline,
		runwayMonthlyCost,
		runwayMonths,
		type RunwayPreset
	} from '$lib/finance/runway';
	import { isDate } from '$lib/finance/presets';

	let {
		estate,
		preset,
		hideAmounts
	}: {
		estate: Pick<Estate, 'categories' | 'txns'>;
		preset: RunwayPreset;
		hideAmounts: boolean;
	} = $props();

	const starting = untrack(() => preset);
	let categoryIds = $state([...starting.categoryIds]);
	let cash = $state<number | undefined>(starting.cash);
	let taxable = $state<number | undefined>(starting.taxable);
	let balanceDate = $state(starting.balanceDate ?? '');
	let rent = $state<number | undefined>(0);
	let insurance = $state<number | undefined>();
	let reserve = $state<number | undefined>();
	const today = new Intl.DateTimeFormat('sv-SE', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(new Date());

	const categories = $derived(
		estate.categories
			.filter((category) => category.kind === 'spending')
			.toSorted((a, b) => a.name.localeCompare(b.name))
	);
	const baseline = $derived(
		runwayBaseline(estate.txns, estate.categories, categoryIds, preset.insuranceCategoryId, today)
	);
	const dateReady = $derived(isDate(balanceDate) && balanceDate <= today);

	const modes = $derived(
		baseline
			? [
					{
						label: 'Ledger spending',
						history: baseline.ledgerPerMonth,
						insurance: baseline.ledgerInsurancePerMonth
					},
					{
						label: 'Replace points and benefits',
						history: baseline.replacementPerMonth,
						insurance: baseline.replacementInsurancePerMonth
					}
				]
			: []
	);
	const monthFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
	function duration(burn: number | null, additionalFunds: number | undefined = 0): string {
		if (hideAmounts) return 'Hidden';
		if (burn === null || !dateReady || baseline?.missingMonths.length) return 'Unavailable';
		const months = runwayMonths(cash, reserve, burn, additionalFunds);
		return months === null ? 'Unavailable' : monthFormat.format(months) + ' months';
	}
	const money = (amount: number) => formatMoney(amount, hideAmounts);
</script>

<section aria-labelledby="runway-title" class="space-y-3 rounded-lg border p-3">
	<h2 id="runway-title" class="font-medium">Rent-free runway</h2>
	{#if baseline}
		<p class="text-xs text-muted-foreground">
			Owned spending from {baseline.start} to {baseline.end}. This scenario has its own category and
			balance controls.
		</p>
		{#if baseline.missingMonths.length}
			<p class="text-sm" role="status">
				No categorized spending was recorded in {baseline.missingMonths.join(', ')}. Runway is
				unavailable.
			</p>
		{/if}
		<div class="overflow-x-auto">
			<table class="w-full text-sm tabular-nums">
				<thead class="text-left text-muted-foreground">
					<tr>
						<th scope="col" class="pr-4 pb-1 font-medium">Scenario</th>
						<th scope="col" class="pr-4 pb-1 font-medium">Monthly cost</th>
						<th scope="col" class="pr-4 pb-1 font-medium">Cash only</th>
						<th scope="col" class="pb-1 font-medium">Cash + taxable</th>
					</tr>
				</thead>
				<tbody>
					{#each modes as mode (mode.label)}
						{@const burn = runwayMonthlyCost(mode.history, mode.insurance, rent, insurance)}
						<tr class="border-t">
							<th scope="row" class="py-2 pr-4 text-left font-medium">{mode.label}</th>
							<td class="py-2 pr-4">{burn === null ? 'Unavailable' : money(burn)}</td>
							<td class="py-2 pr-4">{duration(burn)}</td>
							<td class="py-2"
								>{hideAmounts
									? 'Hidden'
									: taxable === undefined
										? 'Unavailable'
										: duration(burn, taxable)}</td
							>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}
		<p class="text-sm" role="status">Select available spending categories to see the baseline.</p>
	{/if}
	<p class="text-xs text-muted-foreground">
		{dateReady
			? `Balance snapshot dated ${balanceDate}. `
			: 'Enter a balance date to calculate runway. '}
		Taxable holdings require sale and transfer. Estimates are before liquidation taxes and fees.
		{reserve === undefined ? 'Cash reserve is unset.' : ''}
		{insurance === undefined ? 'Insurance uses the selected history.' : ''}
	</p>
	<details>
		<summary class="min-h-9 cursor-pointer py-2 text-sm font-medium">Edit scenario</summary>
		{#if hideAmounts}
			<p class="text-sm text-muted-foreground">Show amounts to edit the dollar inputs.</p>
		{:else}
			<div class="grid gap-3 py-2 sm:grid-cols-2 lg:grid-cols-3">
				<label class="space-y-1 text-sm">
					<span>Available cash</span>
					<Input type="number" min="0" step="0.01" bind:value={cash} />
				</label>
				<label class="space-y-1 text-sm">
					<span>Additional taxable holdings</span>
					<Input type="number" min="0" step="0.01" bind:value={taxable} />
				</label>
				<label class="space-y-1 text-sm">
					<span>Balance date</span>
					<Input type="date" max={today} bind:value={balanceDate} />
				</label>
				<label class="space-y-1 text-sm">
					<span>Future monthly rent</span>
					<Input type="number" min="0" step="0.01" bind:value={rent} />
				</label>
				{#if preset.insuranceCategoryId}
					<label class="space-y-1 text-sm">
						<span>Monthly insurance override</span>
						<Input type="number" min="0" step="0.01" bind:value={insurance} />
					</label>
				{/if}
				<label class="space-y-1 text-sm">
					<span>Cash reserve</span>
					<Input type="number" min="0" step="0.01" bind:value={reserve} />
				</label>
			</div>
		{/if}
		<p class="pb-2 text-xs text-muted-foreground">
			Use available cash and count taxable holdings once. Scenario edits are temporary.
		</p>
		<fieldset>
			<legend class="text-sm font-medium">Recurring spending categories</legend>
			<div class="grid max-h-64 gap-x-3 overflow-y-auto py-1 sm:grid-cols-2 lg:grid-cols-3">
				{#each categories as category (category.id)}
					<label class="flex min-h-9 items-center gap-2 text-sm">
						<input type="checkbox" value={category.id} bind:group={categoryIds} />
						{category.name}
					</label>
				{/each}
			</div>
		</fieldset>
	</details>
</section>
