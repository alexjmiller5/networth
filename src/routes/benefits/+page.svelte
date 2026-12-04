<script lang="ts">
	import { untrack } from 'svelte';
	import Seo from '$lib/components/seo.svelte';
	import BenefitDetails from '$lib/components/BenefitDetails.svelte';
	import IconArrowLeft from '@tabler/icons-svelte/icons/arrow-left';
	import IconHeartHandshake from '@tabler/icons-svelte/icons/heart-handshake';
	import { readBenefitPrivacy, writeBenefitPrivacy } from '$lib/finance/benefits';
	import type { BenefitDetailsData } from '$lib/finance/benefits-data';

	let { data }: { data: BenefitDetailsData } = $props();
	let storage: Storage | undefined;
	try {
		storage = window.localStorage;
	} catch {
		/* Storage may be blocked. */
	}
	let hideAmounts = $state(untrack(() => readBenefitPrivacy(storage)));
	function toggleAmounts() {
		hideAmounts = !hideAmounts;
		writeBenefitPrivacy(storage, hideAmounts);
	}
</script>

<Seo
	title="Benefits · networth"
	description="Provider benefit observations, plan years, and source dates."
/>
<main class="mx-auto flex max-w-7xl flex-col gap-5 px-4 py-6 sm:px-6 sm:py-8" data-benefits-ready>
	<BenefitDetails {data} {hideAmounts} {toggleAmounts} reconnectHref="/benefits?online=1">
		{#snippet heading()}
			<a
				href="/"
				class="mb-3 inline-flex min-h-9 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
				><IconArrowLeft size={16} />Networth</a
			>
			<h1 class="flex items-center gap-2 text-2xl font-semibold tracking-tight">
				<IconHeartHandshake size={24} />Benefits
			</h1>
		{/snippet}
	</BenefitDetails>
</main>
