<script lang="ts">
	import type { Snippet } from 'svelte';
	import BalanceChart from '#lib/components/BalanceChart.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import IconCoin from '@tabler/icons-svelte/icons/coin';
	import IconWallet from '@tabler/icons-svelte/icons/wallet';
	import IconActivity from '@tabler/icons-svelte/icons/activity';
	import IconCurrencyDollar from '@tabler/icons-svelte/icons/currency-dollar';
	import IconFilter from '@tabler/icons-svelte/icons/filter';
	import IconChevronDown from '@tabler/icons-svelte/icons/chevron-down';
	import IconTrendingUp from '@tabler/icons-svelte/icons/trending-up';
	import IconGift from '@tabler/icons-svelte/icons/gift';
	import IconHourglassEmpty from '@tabler/icons-svelte/icons/hourglass-empty';
	import IconAdjustments from '@tabler/icons-svelte/icons/adjustments';
	import IconReceipt2 from '@tabler/icons-svelte/icons/receipt-2';
	import IconSparkles from '@tabler/icons-svelte/icons/sparkles';
	import IconCirclePlus from '@tabler/icons-svelte/icons/circle-plus';
	import IconPercentage from '@tabler/icons-svelte/icons/percentage';
	import IconFileInvoice from '@tabler/icons-svelte/icons/file-invoice';

	import { rewardBalanceChart } from '#lib/finance/reward-balances.ts';
	import type { Rewards } from '#lib/finance/rewards.ts';
	import {
		cashRewardRate,
		cashRewardSeries,
		type CashRewardEntry
	} from '#lib/finance/cash-rewards.ts';
	import { type PurchaseCashback } from '#lib/finance/cashback.ts';
	import { rewardSeries, REWARD_SERIES } from '#lib/finance/reward-activity.ts';
	import {
		REWARD_MEASURES,
		type RewardMeasure,
		type RewardFilters
	} from '#lib/finance/controls.ts';
	import { formatMoney, formatMoneyTick } from '#lib/finance/display.ts';
	import type { Bucket } from '#lib/finance/series.ts';

	let {
		data,
		loading,
		failed,
		dateStart,
		dateEnd,
		bucket,
		hideAmounts,
		filters = $bindable(),
		logoFor,
		chartRange
	}: {
		data?: Rewards & {
			typedUnavailable: boolean;
			purchaseCashback?: PurchaseCashback[] | null;
			cashRewards?: CashRewardEntry[] | null;
		};
		loading: boolean;
		failed: boolean;
		dateStart: string;
		dateEnd: string;
		bucket: Bucket;
		hideAmounts: boolean;
		filters: RewardFilters;
		logoFor: (accountId: string | null) => string | undefined;
		chartRange: Snippet<[Snippet]>;
	} = $props();
	const MEASURE_LABELS: Record<RewardMeasure, string> = {
		purchases: 'Cash rewards',
		activity: 'Activity',
		statements: 'Statement earnings',
		rate: 'Earning rate',
		balances: 'Available balances'
	};
	const MEASURE_KEYS: Record<RewardMeasure, string[]> = {
		purchases: ['regular', 'bonus'],
		activity: ['earned', 'redeemed', 'expired', 'adjusted'],
		statements: ['period_base', 'period_bonus', 'period_other'],
		rate: ['rate'],
		balances: []
	};
	const LABELS: Record<string, string> = {
		regular: 'Regular cashback',
		bonus: 'Cash bonuses',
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
		regular: IconWallet,
		bonus: IconGift,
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
		purchases: IconWallet,
		activity: IconActivity,
		statements: IconFileInvoice,
		rate: IconPercentage,
		balances: IconWallet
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
	const centsPerPoint = $derived(filters.centsPerPoint ?? 1);
	const balances = $derived(
		filters.measure === 'balances'
			? rewardBalanceChart(data, dateStart, dateEnd, bucket, centsPerPoint)
			: rewardBalanceChart(undefined, dateStart, dateEnd, bucket, centsPerPoint)
	);
	const balanceKeys = $derived(balances.units.map(({ component }) => component.id));
	const balanceUnits = $derived(new Map(balances.units.map((unit) => [unit.component.id, unit])));
	const balanceHidden = $derived(
		filters.hidden.balances.filter((key) => balanceKeys.includes(key))
	);
	const balanceApplicable = $derived(
		balances.data.series
			.filter((series) => series.data.some((amount) => amount !== null))
			.map((series) => series.key)
	);
	const visibleBalances = $derived({
		dates: balances.data.dates,
		series: balances.data.series.filter((series) => !balanceHidden.includes(series.key))
	});
	function balanceLabel(key: string, date?: string) {
		const unit = balanceUnits.get(key);
		if (!unit) return key;
		const { program, component } = unit;
		const label =
			program.components.length > 1 ? `${program.label} · ${component.label}` : program.label;
		const observation = date && balances.observations.get(key)?.get(date);
		if (!observation) return label;
		const asOf = `${observation.captured ? 'Captured' : 'As of'} ${observation.asOf.slice(0, 10)}`;
		if (component.currency === 'USD' || hideAmounts) return `${label} (${asOf})`;
		return `${label} (${observation.amount.toLocaleString('en-US', { maximumFractionDigits: 8 })} ${component.unit}, ${asOf})`;
	}
	function toggleBalance(key: string) {
		const next = balanceHidden.includes(key)
			? balanceHidden.filter((item) => item !== key)
			: [...balanceHidden, key];
		filters.hidden.balances = balanceApplicable.every((item) => next.includes(item)) ? [] : next;
	}
	const cashUnits = $derived(
		units.filter((unit) => cashRewardRate(unit.program, unit.component) !== null)
	);
	const savedCashAccounts = $derived(
		cashUnits.filter((unit) => filters.cashAccounts?.includes(unit.key))
	);
	const cashAccounts = $derived(savedCashAccounts.length ? savedCashAccounts : cashUnits);
	const cashLabel = $derived(
		cashAccounts.length === cashUnits.length
			? 'All cash accounts'
			: cashAccounts.length === 1
				? cashAccounts[0].label
				: `${cashAccounts.length} cash accounts`
	);
	function toggleCashAccount(id: string) {
		const selected = new Set(cashAccounts.map((unit) => unit.key));
		if (selected.has(id)) selected.delete(id);
		else selected.add(id);
		filters.cashAccounts =
			!selected.size || selected.size === cashUnits.length ? null : [...selected];
	}
	const cashEntries = $derived(
		data?.cashRewards === undefined
			? (data?.purchaseCashback ?? []).map((row): CashRewardEntry => ({
					componentId: row.componentId,
					amount: row.amount,
					date: row.date,
					kind: 'regular'
				}))
			: (data.cashRewards ?? [])
	);
	const selected = $derived(
		units.find((u) => u.key === filters.component) ??
			(filters.measure === 'purchases' ? cashUnits[0] : null) ??
			units[0] ??
			null
	);
	const statements = $derived(selected?.component.statements ?? null);
	const hasStatements = $derived(statements?.status === 'available');
	const measure = $derived(
		!hasStatements && (filters.measure === 'statements' || filters.measure === 'rate')
			? 'purchases'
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
		selected && measure !== 'balances'
			? measure === 'purchases'
				? cashRewardSeries(
						cashEntries,
						cashAccounts.map((unit) => unit.key),
						dateStart,
						dateEnd,
						bucket
					)
				: rewardSeries(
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
				measure === 'purchases' ||
				measure === 'statements' ||
				measure === 'rate' ||
				(selected?.component.role !== 'qualifying' &&
					['earned', 'redeemed', 'expired'].includes(key)) ||
				(key === 'adjusted' &&
					selected?.component.events.some((e) =>
						['adjust', 'transfer', 'reversal'].includes(e.kind)
					))
		)
	);
	const applicable = $derived(
		series.series
			.filter((s) => s.data.some((v) => v !== null && (measure === 'purchases' || v !== 0)))
			.map((s) => s.key)
	);
	const shown = $derived({
		dates: series.dates,
		series: series.series.filter((s) => !filters.hidden[measure].includes(s.key))
	});
	const unitLabel = $derived(
		measure === 'purchases' || lens === 'dollars' || selected?.component.currency === 'USD'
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

{#if failed}<p role="alert" class="text-sm text-destructive">
		Rewards could not be loaded. Select Refresh to try again.
	</p>{/if}
{#if loading && !data}<p role="status" class="text-sm text-muted-foreground">
		Loading rewards…
	</p>{/if}
{#if data && !selected}<p role="status" class="text-sm text-muted-foreground">
		{data.typedUnavailable ? 'Reward history is unavailable.' : 'No reward programs available.'}
	</p>{/if}
{#snippet programControls()}
	{#if selected}
		<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Reward chart controls">
			{#if measure === 'purchases'}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="outline"
								class="min-h-9 max-w-full font-normal"
								aria-label="Cash rewards accounts"
							>
								<IconWallet size={16} /><span class="truncate">{cashLabel}</span><IconChevronDown
									size={16}
								/>
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content class="max-h-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
						{#each cashUnits as account (account.key)}
							<DropdownMenu.CheckboxItem
								checked={cashAccounts.some((unit) => unit.key === account.key)}
								closeOnSelect={false}
								onCheckedChange={() => toggleCashAccount(account.key)}
							>
								{account.label}
							</DropdownMenu.CheckboxItem>
						{/each}
						{#if filters.cashAccounts}<DropdownMenu.Item
								onclick={() => (filters.cashAccounts = null)}
							>
								Show all
							</DropdownMenu.Item>{/if}
						{#if !cashUnits.length}<DropdownMenu.Label>
								No cash rewards accounts
							</DropdownMenu.Label>{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{:else if measure !== 'balances'}
				<Select.Root
					type="single"
					value={selected.key}
					onValueChange={(v) => (filters.component = v)}
				>
					<Select.Trigger class="min-h-9 max-w-full" aria-label="Program">
						<IconCoin size={16} class="text-muted-foreground" /><span class="truncate">
							{selected.label}
						</span>
					</Select.Trigger>
					<Select.Content class="max-h-80">
						{#each units as unit (unit.key)}<Select.Item
								value={unit.key}
								label={unit.label}
							/>{/each}
					</Select.Content>
				</Select.Root>
			{/if}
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
			{#if measure !== 'purchases' && measure !== 'balances'}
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
			{/if}
			{#if measure === 'balances'}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant={balanceHidden.length ? 'default' : 'outline'}
								class="min-h-9"
							>
								<IconFilter size={16} />{balanceHidden.length
									? `Hiding ${balanceHidden.length}`
									: 'All reward accounts'}
								<IconChevronDown size={16} />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content class="max-h-80 max-w-[calc(100vw-2rem)] overflow-y-auto">
						{#each balanceKeys as key (key)}
							<DropdownMenu.CheckboxItem
								checked={!balanceHidden.includes(key)}
								closeOnSelect={false}
								disabled={!balanceApplicable.includes(key)}
								onCheckedChange={() => toggleBalance(key)}
							>
								<IconCoin size={16} class="mr-1.5" />{balanceLabel(key)}
							</DropdownMenu.CheckboxItem>
						{/each}
						{#if balanceHidden.length}
							<DropdownMenu.Item onclick={() => (filters.hidden.balances = [])}>
								Show all
							</DropdownMenu.Item>
						{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{:else}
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
									filters.hidden[measure] =
										measure !== 'purchases' && next.length >= legendKeys.length ? [] : next;
								}}
							>
								<Icon size={16} class="mr-1.5" />{LABELS[key]}
							</DropdownMenu.CheckboxItem>
						{/each}
						{#if filters.hidden[measure].length}
							<DropdownMenu.Separator />
							<DropdownMenu.Item onclick={() => (filters.hidden[measure] = [])}>
								Show all
							</DropdownMenu.Item>
						{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
		</div>
	{/if}
{/snippet}
{@render chartRange(programControls)}

{#if selected && measure === 'balances'}
	<section class="min-w-0" aria-label="Available reward balances">
		<h2 class="text-sm font-semibold">Available balances by rewards account</h2>
		<p class="mb-3 text-xs text-muted-foreground">
			Estimated USD at {centsPerPoint}¢ per point. Cash is shown at face value. Gaps indicate no
			recorded balance.
		</p>
		<BalanceChart
			data={visibleBalances}
			kind="line"
			independent
			{bucket}
			{hideAmounts}
			legendKeys={balanceKeys}
			hidden={balanceHidden}
			applicable={balanceApplicable}
			onToggle={toggleBalance}
			labelFor={balanceLabel}
			slotFor={(key) => balanceKeys.indexOf(key)}
			iconFor={(key) => logoFor(balanceUnits.get(key)?.program.account_id ?? null)}
			iconComponent={() => IconCoin}
			ariaLabel="Available reward balances by account for the selected date range"
		/>
		{#if !balanceApplicable.length}
			<p class="mt-3 text-sm text-muted-foreground">
				No available reward balances recorded in this date range.
			</p>
		{/if}
	</section>
{:else if selected}
	<section class="min-w-0" aria-label="Reward chart">
		<div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
			<h2 class="text-sm font-semibold">
				{measure === 'purchases' ? cashLabel : selected.label} · {measure === 'purchases'
					? 'cash rewards'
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
				{measure === 'purchases'
					? 'Cashback uses the purchase date. Bonuses use the award date.'
					: measure === 'activity'
						? 'Dated, posted events. Redemptions and expiry plot below zero.'
						: measure === 'statements'
							? "Each bar is one statement's printed earnings at its closing date, split as printed."
							: 'Printed statement earnings over net posted card purchases in the same statement window.'}
			</p>
			{#if measure === 'purchases' && cashAccounts.some((unit) => cashRewardRate(unit.program, unit.component) === 0.01)}
				<p class="w-full text-xs text-muted-foreground">
					Travel Rewards points are valued at 1¢ toward eligible travel or dining credits.
				</p>
			{/if}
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
			slotFor={(key) => (key === 'regular' ? 0 : key === 'bonus' ? 1 : REWARD_SERIES.indexOf(key))}
			iconComponent={(key) => ICONS[key] ?? IconCoin}
			{format}
			tickFormat={tick}
			ariaLabel={`${measure === 'purchases' ? cashLabel : selected.label} rewards for the selected date range`}
		/>
		{#if !applicable.length}<p class="mt-3 text-sm text-muted-foreground">
				{measure === 'purchases'
					? 'No posted cashback or cash bonuses recorded for these accounts and dates.'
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
