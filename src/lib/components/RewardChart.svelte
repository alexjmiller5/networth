<script lang="ts">
	import type { Snippet } from 'svelte';
	import BalanceChart from '$lib/components/BalanceChart.svelte';
	import { Button } from '$lib/components/ui/button';
	import * as Select from '$lib/components/ui/select';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import IconCoin from '@tabler/icons-svelte/icons/coin';
	import IconWallet from '@tabler/icons-svelte/icons/wallet';
	import IconActivity from '@tabler/icons-svelte/icons/activity';
	import IconCurrencyDollar from '@tabler/icons-svelte/icons/currency-dollar';
	import IconFilter from '@tabler/icons-svelte/icons/filter';
	import IconChevronDown from '@tabler/icons-svelte/icons/chevron-down';
	import IconClockHour4 from '@tabler/icons-svelte/icons/clock-hour-4';
	import IconTrophy from '@tabler/icons-svelte/icons/trophy';
	import IconInfinity from '@tabler/icons-svelte/icons/infinity';
	import IconCalendarStats from '@tabler/icons-svelte/icons/calendar-stats';
	import IconTrendingUp from '@tabler/icons-svelte/icons/trending-up';
	import IconGift from '@tabler/icons-svelte/icons/gift';
	import IconHourglassEmpty from '@tabler/icons-svelte/icons/hourglass-empty';
	import IconAdjustments from '@tabler/icons-svelte/icons/adjustments';
	import IconReceipt2 from '@tabler/icons-svelte/icons/receipt-2';
	import IconSparkles from '@tabler/icons-svelte/icons/sparkles';
	import IconCirclePlus from '@tabler/icons-svelte/icons/circle-plus';
	import IconPercentage from '@tabler/icons-svelte/icons/percentage';
	import IconFileInvoice from '@tabler/icons-svelte/icons/file-invoice';

	import type { Rewards } from '$lib/finance/rewards';
	import { rewardSeries, REWARD_SERIES } from '$lib/finance/reward-activity';
	import { REWARD_MEASURES, type RewardMeasure, type RewardFilters } from '$lib/finance/controls';
	import { formatMoney, formatMoneyTick } from '$lib/finance/display';
	import type { Bucket } from '$lib/finance/series';

	let {
		data,
		loading,
		failed,
		dateStart,
		dateEnd,
		bucket,
		hideAmounts,
		filters = $bindable(),
		chartRange
	}: {
		data?: Rewards & { typedUnavailable: boolean; savedAt: string | null };
		loading: boolean;
		failed: boolean;
		dateStart: string;
		dateEnd: string;
		bucket: Bucket;
		hideAmounts: boolean;
		filters: RewardFilters;
		chartRange: Snippet;
	} = $props();
	const MEASURE_LABELS: Record<RewardMeasure, string> = {
		balances: 'Balances',
		activity: 'Activity',
		statements: 'Statement earnings',
		rate: 'Earning rate'
	};
	const MEASURE_KEYS: Record<RewardMeasure, string[]> = {
		balances: ['available', 'pending', 'qualifying', 'lifetime', 'earned_period'],
		activity: ['earned', 'redeemed', 'expired', 'adjusted'],
		statements: ['period_base', 'period_bonus', 'period_other'],
		rate: ['rate']
	};
	const LABELS: Record<string, string> = {
		available: 'Available',
		pending: 'Pending',
		qualifying: 'Qualifying',
		lifetime: 'Lifetime',
		earned_period: 'Earned in period',
		earned: 'Earned',
		redeemed: 'Redeemed',
		expired: 'Expired',
		adjusted: 'Adjusted',
		period_base: 'Base',
		period_bonus: 'Bonus',
		period_other: 'Unsplit',
		rate: 'Earning rate'
	};
	const ICONS = {
		available: IconWallet,
		pending: IconClockHour4,
		qualifying: IconTrophy,
		lifetime: IconInfinity,
		earned_period: IconCalendarStats,
		earned: IconTrendingUp,
		redeemed: IconGift,
		expired: IconHourglassEmpty,
		adjusted: IconAdjustments,
		period_base: IconReceipt2,
		period_bonus: IconSparkles,
		period_other: IconCirclePlus,
		rate: IconPercentage
	} as Record<string, typeof IconWallet>;
	const MEASURE_ICONS: Record<RewardMeasure, typeof IconWallet> = {
		balances: IconWallet,
		activity: IconActivity,
		statements: IconFileInvoice,
		rate: IconPercentage
	};

	const units = $derived(
		(data?.programs ?? []).flatMap((program) =>
			program.components.map((component) => ({
				key: component.id,
				program,
				component,
				label:
					program.components.length > 1 ? `${program.label} · ${component.label}` : program.label
			}))
		)
	);
	const selected = $derived(units.find((u) => u.key === filters.component) ?? units[0] ?? null);
	const statements = $derived(selected?.component.statements ?? null);
	const hasStatements = $derived(statements?.status === 'available');
	const measure = $derived(
		!hasStatements && (filters.measure === 'statements' || filters.measure === 'rate')
			? 'balances'
			: filters.measure
	);
	const valuePerUnit = $derived(selected?.program.value?.value_per_unit ?? null);
	const dollarsApply = $derived(
		!!selected &&
			(selected.component.currency === 'USD' ||
				(selected.component.role !== 'qualifying' &&
					!selected.component.currency &&
					!!valuePerUnit))
	);
	const lens = $derived(filters.lens === 'dollars' && dollarsApply ? 'dollars' : 'units');
	const series = $derived(
		selected
			? rewardSeries(
					selected.component,
					measure,
					dateStart,
					dateEnd,
					bucket,
					lens === 'dollars' && selected.component.currency !== 'USD' ? Number(valuePerUnit) : 1
				)
			: { dates: [], series: [] }
	);
	// Only series this unit can ever have; a redeemable balance never shows qualifying rows.
	const legendKeys = $derived(
		MEASURE_KEYS[measure].filter(
			(key) =>
				measure === 'statements' ||
				measure === 'rate' ||
				(selected?.component.role !== 'qualifying' &&
					['available', 'pending', 'earned', 'redeemed', 'expired'].includes(key)) ||
				selected?.component.balances.some((b) => b.basis === key) ||
				(key === 'adjusted' &&
					selected?.component.events.some((e) =>
						['adjust', 'transfer', 'reversal'].includes(e.kind)
					))
		)
	);
	const applicable = $derived(
		series.series.filter((s) => s.data.some((v) => v !== 0)).map((s) => s.key)
	);
	const shown = $derived({
		dates: series.dates,
		series: series.series.filter((s) => !filters.hidden[measure].includes(s.key))
	});
	const unitLabel = $derived(
		lens === 'dollars' || selected?.component.currency === 'USD'
			? 'USD'
			: (selected?.component.unit ?? '')
	);
	// Rates are earned units per currency unit of purchases: a percent once both sides are dollars.
	const ratePercent = $derived(unitLabel === 'USD');
	const rateUnit = $derived(
		`${selected?.component.unit ?? ''} per ${selected?.component.statements?.currency ?? 'USD'}`
	);
	const format = (v: number) =>
		measure === 'rate'
			? ratePercent
				? `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
				: `${v.toLocaleString('en-US', { maximumFractionDigits: 3 })} ${rateUnit}`
			: unitLabel === 'USD'
				? formatMoney(v, false)
				: `${v.toLocaleString('en-US', { maximumFractionDigits: 2 })} ${unitLabel}`;
	const tick = (v: number) =>
		measure === 'rate'
			? ratePercent
				? `${(v * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%`
				: v.toLocaleString('en-US', { maximumFractionDigits: 2 })
			: unitLabel === 'USD'
				? formatMoneyTick(v, false)
				: Math.abs(v) >= 1000
					? `${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`
					: v.toLocaleString('en-US', { maximumFractionDigits: 2 });

	const dateLabel = (value: string) =>
		new Date(`${value}T00:00:00Z`).toLocaleDateString('en-US', {
			month: 'short',
			day: 'numeric',
			year: 'numeric',
			timeZone: 'UTC'
		});
	const readable = (text: string) => text.replace(/\d{4}-\d\d-\d\d/g, dateLabel);
</script>

{#if data?.savedAt}<p role="status" class="text-xs text-muted-foreground">
		Showing saved rewards data from {new Date(data.savedAt).toLocaleString()}.
	</p>{/if}
{#if failed}<p role="alert" class="text-sm text-destructive">
		Rewards could not be loaded. Select Refresh to try again.
	</p>{/if}
{#if loading && !data}<p role="status" class="text-sm text-muted-foreground">
		Loading rewards…
	</p>{/if}
{#if data && !selected}<p role="status" class="text-sm text-muted-foreground">
		{data.typedUnavailable ? 'Reward history is unavailable.' : 'No reward programs available.'}
	</p>{/if}
{#if selected}
	<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Reward chart controls">
		<Select.Root type="single" value={selected.key} onValueChange={(v) => (filters.component = v)}>
			<Select.Trigger class="min-h-9 max-w-full" aria-label="Program">
				<IconCoin size={16} class="text-muted-foreground" /><span class="truncate"
					>{selected.label}</span
				>
			</Select.Trigger>
			<Select.Content class="max-h-80">
				{#each units as unit (unit.key)}<Select.Item value={unit.key} label={unit.label} />{/each}
			</Select.Content>
		</Select.Root>
		<Select.Root
			type="single"
			value={measure}
			onValueChange={(v) => (filters.measure = v as RewardMeasure)}
		>
			<Select.Trigger class="min-h-9" aria-label="Measure">
				{@const MeasureIcon = MEASURE_ICONS[measure]}
				<MeasureIcon size={16} class="text-muted-foreground" />{MEASURE_LABELS[measure]}
			</Select.Trigger>
			<Select.Content>
				{#each REWARD_MEASURES as m (m)}<Select.Item
						value={m}
						label={MEASURE_LABELS[m]}
						disabled={(m === 'statements' || m === 'rate') && !hasStatements}
					/>{/each}
			</Select.Content>
		</Select.Root>
		<Select.Root
			type="single"
			value={lens}
			onValueChange={(v) => (filters.lens = v === 'dollars' ? 'dollars' : 'units')}
		>
			<Select.Trigger
				class="min-h-9"
				aria-label="Units"
				title={dollarsApply ? undefined : 'Dollar value unavailable for this program'}
			>
				{#if lens === 'dollars'}<IconCurrencyDollar size={16} />Dollars{:else}<IconCoin
						size={16}
						class="text-muted-foreground"
					/>Native units{/if}
			</Select.Trigger>
			<Select.Content>
				<Select.Item value="units" label="Native units" />
				<Select.Item value="dollars" label="Dollars" disabled={!dollarsApply} />
			</Select.Content>
		</Select.Root>
		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant={filters.hidden[measure].length ? 'default' : 'outline'}
						size="sm"
						class="min-h-9 font-normal"
					>
						<IconFilter size={16} />
						{filters.hidden[measure].length
							? `Hiding ${filters.hidden[measure].length}`
							: 'All series'}
						<IconChevronDown size={16} />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content class="w-56">
				{#each legendKeys as key (key)}
					{@const Icon = ICONS[key]}
					<DropdownMenu.CheckboxItem
						checked={!filters.hidden[measure].includes(key)}
						disabled={!applicable.includes(key)}
						closeOnSelect={false}
						onCheckedChange={(checked) => {
							const next = checked
								? filters.hidden[measure].filter((k) => k !== key)
								: [...filters.hidden[measure], key];
							// Hiding everything would blank the chart: snap back to all.
							filters.hidden[measure] = next.length >= legendKeys.length ? [] : next;
						}}><Icon size={16} class="mr-1.5" />{LABELS[key]}</DropdownMenu.CheckboxItem
					>
				{/each}
				{#if filters.hidden[measure].length}
					<DropdownMenu.Separator />
					<DropdownMenu.Item onclick={() => (filters.hidden[measure] = [])}
						>Show all</DropdownMenu.Item
					>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
	{@render chartRange()}

	<section class="min-w-0 rounded-xl border bg-card p-4 sm:p-6" aria-label="Reward chart">
		<div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
			<h2 class="text-sm font-semibold">
				{selected.label} · {measure === 'balances'
					? 'balances'
					: measure === 'activity'
						? 'posted activity'
						: measure === 'statements'
							? 'statement earnings'
							: 'earning rate'} in {measure === 'rate'
					? ratePercent
						? 'percent of purchases'
						: rateUnit
					: lens === 'dollars' && selected.component.currency !== 'USD'
						? 'estimated USD'
						: unitLabel}
			</h2>
			<p class="w-full text-xs text-muted-foreground">
				{measure === 'balances'
					? 'Each bar is an observation on its source date, or its capture day when the source gives no date.'
					: measure === 'activity'
						? 'Dated, posted events. Redemptions and expiry plot below zero.'
						: measure === 'statements'
							? "Each bar is one statement's printed earnings at its closing date, split as printed."
							: 'Printed statement earnings over net posted card purchases in the same statement window.'}
			</p>
		</div>
		<BalanceChart
			data={shown}
			{bucket}
			{hideAmounts}
			{legendKeys}
			hidden={filters.hidden[measure]}
			{applicable}
			onToggle={(key) =>
				(filters.hidden[measure] = filters.hidden[measure].includes(key)
					? filters.hidden[measure].filter((k) => k !== key)
					: [...filters.hidden[measure], key])}
			labelFor={(key) => LABELS[key] ?? key}
			slotFor={(key) => REWARD_SERIES.indexOf(key)}
			iconComponent={(key) => ICONS[key] ?? IconCoin}
			{format}
			tickFormat={tick}
			heightClass="h-[300px] sm:h-[400px]"
			ariaLabel={`${selected.label} rewards for the selected date range`}
		/>
		{#if !applicable.length}<p class="mt-3 text-sm text-muted-foreground">
				{measure === 'balances'
					? 'No balance observations in this date range.'
					: measure === 'activity'
						? (selected.component.diagnostics[0] ?? 'No dated, posted events in this date range.')
						: hasStatements
							? 'No statement closes in this date range.'
							: (statements?.diagnostics[0] ?? 'This program has no card statements.')}
			</p>{/if}
		{#if (measure === 'statements' || measure === 'rate') && hasStatements}
			{@const unrated = statements!.periods.filter(
				// A statement with nothing earned and nothing bought is not a gap.
				(p) => p.rate === null && p.earned !== '0' && p.closing >= dateStart && p.closing <= dateEnd
			)}
			{#if statements!.diagnostics.length || unrated.length}<ul
					class="mt-3 flex flex-col gap-1 text-xs text-muted-foreground"
				>
					{#each statements!.diagnostics as d (d)}<li>{readable(d)}</li>{/each}
					{#each unrated as p (p.id)}<li>
							Statement closing {dateLabel(p.closing)}: {p.reason}
						</li>{/each}
				</ul>{/if}
		{/if}
	</section>
{/if}
