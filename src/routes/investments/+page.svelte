<script lang="ts">
	import { untrack } from 'svelte';
	import Seo from '$lib/components/seo.svelte';
	import PriceSources from '$lib/components/PriceSources.svelte';
	import InvestmentDetails from '$lib/components/InvestmentDetails.svelte';
	import IconArrowLeft from '@tabler/icons-svelte/icons/arrow-left';
	import { readBenefitPrivacy, writeBenefitPrivacy } from '$lib/finance/benefits';
	import type { InvestmentDetailsData } from '$lib/finance/investments-data';

	let { data }: { data: InvestmentDetailsData } = $props();
	let storage: Storage | undefined;
	try {
		storage = window.localStorage;
	} catch {
		/* Storage may be disabled. */
	}
	let hidden = $state(untrack(() => readBenefitPrivacy(storage)));
	function toggle() {
		hidden = !hidden;
		writeBenefitPrivacy(storage, hidden);
	}
</script>

<Seo
	title="Investments · networth"
	description="Native investment observations and their independent source dates."
/>
<main
	class="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8"
	data-investments-ready
>
	<InvestmentDetails
		{data}
		hideAmounts={hidden}
		toggleAmounts={toggle}
		reconnectHref="/investments?online=1"
	>
		{#snippet heading()}
			<a
				href="/"
				class="mb-3 inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
				><IconArrowLeft size={16} />Networth</a
			>
			<h1 class="text-2xl font-semibold tracking-tight">Investments</h1>
		{/snippet}
		{#snippet priceSources()}
			<PriceSources />
		{/snippet}
	</InvestmentDetails>
</main>
