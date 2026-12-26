<script lang="ts">
	import { parseDate } from '@internationalized/date';
	import * as Popover from '$lib/components/ui/popover';
	import * as Select from '$lib/components/ui/select';
	import { Badge } from '$lib/components/ui/badge';
	import { Button } from '$lib/components/ui/button';
	import { Calendar } from '$lib/components/ui/calendar';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import { Input } from '$lib/components/ui/input';
	import IconBuildingBank from '@tabler/icons-svelte/icons/building-bank';
	import IconBuildingStore from '@tabler/icons-svelte/icons/building-store';
	import IconCalendar from '@tabler/icons-svelte/icons/calendar';
	import IconCategory from '@tabler/icons-svelte/icons/category';
	import IconChevronDown from '@tabler/icons-svelte/icons/chevron-down';
	import IconCreditCard from '@tabler/icons-svelte/icons/credit-card';
	import IconFilter from '@tabler/icons-svelte/icons/filter';
	import IconHash from '@tabler/icons-svelte/icons/hash';
	import IconLetterCase from '@tabler/icons-svelte/icons/letter-case';
	import IconList from '@tabler/icons-svelte/icons/list';
	import IconPlus from '@tabler/icons-svelte/icons/plus';
	import IconX from '@tabler/icons-svelte/icons/x';
	import {
		TRANSACTION_FIELDS,
		countRules,
		describeGroup,
		fieldKind,
		freshRule,
		isGroup,
		operatorLabel,
		operatorsFor,
		rootGroup,
		ruleActive,
		valueKind,
		type FilterGroup,
		type TransactionFilter
	} from '$lib/finance/transactionFilter';
	let {
		filter = $bindable(),
		rules = $bindable(),
		values = {},
		depth = {},
		disabled = false
	}: {
		filter: TransactionFilter;
		rules: FilterGroup;
		values?: Record<string, string[]>;
		/** Indent of each category option in its tree. */
		depth?: Record<string, number>;
		disabled?: boolean;
	} = $props();

	type Field = TransactionFilter['field'];
	type Node = TransactionFilter | FilterGroup;
	const FIELD_ICONS: Partial<Record<Field, typeof IconCategory>> = {
		category: IconCategory,
		merchant: IconBuildingStore,
		account: IconCreditCard,
		bank: IconBuildingBank
	};
	const KIND_ICONS = { list: IconList, number: IconHash, date: IconCalendar, text: IconLetterCase };
	const iconOf = (f: Field) => FIELD_ICONS[f] ?? KIND_ICONS[fieldKind(f)];
	const COMMON = ['category', 'merchant', 'account', 'bank'];
	const fields = [
		...COMMON,
		...Object.keys(TRANSACTION_FIELDS).filter((f) => !COMMON.includes(f))
	] as Field[];

	// One tree: the single saved rule leads the saved group. Any edit writes the whole
	// tree back to `rules` and leaves `filter` blank.
	const root = $derived(rootGroup(filter, rules));
	const count = $derived(countRules(root));
	const summary = $derived(describeGroup(root));
	const commit = (next: FilterGroup) => {
		if (ruleActive(filter)) filter = freshRule('name');
		rules = next;
	};
	// Immutable edit at a path of rule indexes; returning null removes the node.
	const edit = (g: FilterGroup, path: number[], fn: (r: Node) => Node | null): FilterGroup => {
		const [i, ...rest] = path;
		return {
			...g,
			rules: g.rules.flatMap((r, j) => {
				if (j !== i) return [r];
				const next = rest.length ? edit(r as FilterGroup, rest, fn) : fn(r);
				return next ? [next] : [];
			})
		};
	};
	const update = (path: number[], fn: (r: Node) => Node | null) =>
		commit(path.length ? edit(root, path, fn) : (fn(root) as FilterGroup));
	const patch = (path: number[], change: Partial<TransactionFilter>) =>
		update(path, (r) => ({ ...(r as TransactionFilter), ...change }));
	const append = (path: number[], node: Node) =>
		update(path, (g) => ({ ...(g as FilterGroup), rules: [...(g as FilterGroup).rules, node] }));
	// Keep what the new operator can still use: picked values or the typed value.
	const setOperator = (path: number[], rule: TransactionFilter, op: string) => {
		const next = { ...rule, operator: op as TransactionFilter['operator'] };
		const same = valueKind(next) === valueKind(rule);
		patch(path, { operator: next.operator, value: same ? rule.value : '' });
	};
	const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
	const dayLabel = (v: string) =>
		new Date(`${v}T00:00:00Z`).toLocaleDateString('en-US', {
			timeZone: 'UTC',
			month: 'short',
			day: 'numeric',
			year: 'numeric'
		});

	let open = $state(false);
	let search = $state('');
	// Path of the row whose calendar is open.
	let dateOpen = $state('');
</script>

{#snippet valuePicker(rule: TransactionFilter, path: number[])}
	{@const picked = rule.values ?? []}
	<Popover.Root onOpenChange={() => (search = '')}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="outline"
					class="h-9 w-full min-w-0 justify-between px-2.5 font-normal"
					aria-label="Values"
				>
					<span class="truncate {picked.length ? '' : 'text-muted-foreground'}"
						>{picked.length ? picked.join(', ') : 'Choose values'}</span
					><IconChevronDown size={16} class="text-muted-foreground" />
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-72 gap-0 p-2" align="start" collisionPadding={8}>
			<Input bind:value={search} placeholder="Search" class="mb-2" aria-label="Search values" />
			<div class="max-h-64 overflow-y-auto">
				{#each (values[rule.field] ?? []).filter((o) => o
						.toLocaleLowerCase()
						.includes(search.toLocaleLowerCase())) as option (option)}
					<label
						class="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1.5 text-sm hover:bg-accent"
						style:padding-left={rule.field === 'category' && !search
							? `${0.25 + (depth[option] ?? 0) * 1.25}rem`
							: undefined}
					>
						<Checkbox
							checked={picked.includes(option)}
							onCheckedChange={(on) =>
								patch(path, {
									values: on ? [...picked, option] : picked.filter((v) => v !== option)
								})}
						/>
						<span class="truncate">{option}</span>
					</label>
				{:else}
					<p class="p-2 text-sm text-muted-foreground">No values</p>
				{/each}
			</div>
		</Popover.Content>
	</Popover.Root>
{/snippet}

{#snippet datePicker(rule: TransactionFilter, path: number[])}
	{@const key = path.join('.')}
	<Popover.Root open={dateOpen === key} onOpenChange={(on) => (dateOpen = on ? key : '')}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant="outline"
					class="h-9 w-full min-w-0 justify-start px-2.5 font-normal"
					aria-label="Date"
				>
					<IconCalendar size={16} class="text-muted-foreground" />
					<span class="truncate {rule.value ? '' : 'text-muted-foreground'}"
						>{isDay(rule.value) ? dayLabel(rule.value) : rule.value || 'Pick a date'}</span
					>
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-auto p-0" align="start" collisionPadding={8}>
			<Calendar
				type="single"
				value={isDay(rule.value) ? parseDate(rule.value) : undefined}
				captionLayout="dropdown"
				onValueChange={(day) => {
					patch(path, { value: day?.toString() ?? '' });
					dateOpen = '';
				}}
			/>
		</Popover.Content>
	</Popover.Root>
{/snippet}

{#snippet ruleRow(rule: TransactionFilter, path: number[])}
	{@const kind = valueKind(rule)}
	{@const FieldIcon = iconOf(rule.field)}
	<div class="flex items-start gap-1">
		<div class="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:grid-cols-3">
			<Select.Root
				type="single"
				value={rule.field}
				onValueChange={(f) => update(path, () => freshRule(f as Field))}
			>
				<Select.Trigger class="h-9! w-full min-w-0" aria-label="Field">
					<span class="flex min-w-0 items-center gap-2">
						<FieldIcon size={16} class="shrink-0 text-muted-foreground" />
						<span class="truncate">{TRANSACTION_FIELDS[rule.field]}</span>
					</span>
				</Select.Trigger>
				<Select.Content class="max-h-80">
					{#each fields as field (field)}
						{@const ItemIcon = iconOf(field)}
						<Select.Item value={field} label={TRANSACTION_FIELDS[field]}>
							<ItemIcon size={16} class="text-muted-foreground" />{TRANSACTION_FIELDS[field]}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<Select.Root
				type="single"
				value={rule.operator}
				onValueChange={(op) => setOperator(path, rule, op)}
			>
				<Select.Trigger class="h-9! w-full min-w-0" aria-label="Comparison">
					<span class="truncate">{operatorLabel(rule.field, rule.operator)}</span>
				</Select.Trigger>
				<Select.Content>
					{#each operatorsFor(rule.field) as op (op)}
						<Select.Item value={op} label={operatorLabel(rule.field, op)} />
					{/each}
				</Select.Content>
			</Select.Root>
			{#if kind !== 'none'}
				<div class="col-span-2 min-w-0 sm:col-span-1">
					{#if kind === 'list'}
						{@render valuePicker(rule, path)}
					{:else if kind === 'date'}
						{@render datePicker(rule, path)}
					{:else}
						<Input
							class="h-9"
							type={kind === 'number' ? 'number' : 'text'}
							inputmode={kind === 'number' ? 'decimal' : undefined}
							step="any"
							value={rule.value}
							placeholder={kind === 'number' ? 'Amount' : 'Enter value'}
							aria-label="Value"
							oninput={(e) => patch(path, { value: e.currentTarget.value })}
						/>
					{/if}
				</div>
			{/if}
		</div>
		<Button
			variant="ghost"
			size="icon"
			class="size-9 shrink-0 text-muted-foreground"
			aria-label="Remove condition"
			onclick={() => update(path, () => null)}><IconX size={16} /></Button
		>
	</div>
{/snippet}

{#snippet group(g: FilterGroup, path: number[])}
	<fieldset
		class="min-w-0 space-y-2 {path.length
			? 'rounded-r-lg border-l-2 border-primary/40 bg-muted/40 py-2 pr-1 pl-3'
			: ''}"
	>
		<legend class="sr-only">{path.length ? 'Filter group' : 'Filter conditions'}</legend>
		<div class="flex items-center gap-2">
			<span class="text-sm text-muted-foreground">{path.length ? 'Group matches' : 'Where'}</span>
			<Select.Root
				type="single"
				value={g.join}
				onValueChange={(j) =>
					update(path, (x) => ({ ...(x as FilterGroup), join: j as FilterGroup['join'] }))}
			>
				<Select.Trigger class="h-9!" aria-label="Match">
					{g.join === 'or' ? 'Any (OR)' : 'All (AND)'}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="and" label="All (AND)" />
					<Select.Item value="or" label="Any (OR)" />
				</Select.Content>
			</Select.Root>
			{#if path.length}
				<Button
					variant="ghost"
					size="icon"
					class="ml-auto size-9 shrink-0 text-muted-foreground"
					aria-label="Remove group"
					onclick={() => update(path, () => null)}><IconX size={16} /></Button
				>
			{/if}
		</div>
		{#each g.rules as r, i (i)}
			{#if isGroup(r)}
				{@render group(r, [...path, i])}
			{:else}
				{@render ruleRow(r, [...path, i])}
			{/if}
		{/each}
		<div class="flex flex-wrap gap-1">
			<Button variant="ghost" size="sm" class="h-9" onclick={() => append(path, freshRule())}
				><IconPlus size={16} />Add condition</Button
			>
			<!-- Groups nest three levels below the top one. -->
			{#if path.length < 3}
				<Button
					variant="ghost"
					size="sm"
					class="h-9"
					onclick={() => append(path, { join: 'or', rules: [freshRule()] })}
					><IconPlus size={16} />Add group</Button
				>
			{/if}
		</div>
	</fieldset>
{/snippet}

{#if !disabled}
	<Popover.Root bind:open>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button
					{...props}
					variant={count ? 'default' : 'outline'}
					size="sm"
					class="min-h-9"
					title={summary || undefined}
					aria-label={count ? `Filters, ${count} active` : 'Filters'}
				>
					<IconFilter size={16} />Filters
					{#if count}<Badge variant="secondary" class="h-5 min-w-5 px-1.5 tabular-nums"
							>{count}</Badge
						>{/if}
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content
			class="max-h-(--bits-popover-content-available-height) w-[44rem] max-w-[calc(100vw-1rem)] gap-0 overflow-y-auto p-0"
			align="start"
			collisionPadding={8}
		>
			<div class="flex items-center justify-between border-b py-1.5 pr-1.5 pl-4">
				<Popover.Title class="font-semibold">Filters</Popover.Title>
				<Popover.Close>
					{#snippet child({ props })}
						<Button {...props} variant="ghost" size="icon" class="size-9" aria-label="Close filters"
							><IconX size={16} /></Button
						>
					{/snippet}
				</Popover.Close>
			</div>
			<div class="p-3">{@render group(root, [])}</div>
			{#if root.rules.length}
				<div class="flex items-center gap-2 border-t py-1.5 pr-1.5 pl-4">
					<p class="min-w-0 flex-1 text-xs text-muted-foreground">
						{summary ? `Showing ${summary}` : 'No condition has a value yet'}
					</p>
					<Button
						variant="ghost"
						size="sm"
						class="h-9 shrink-0"
						onclick={() => commit({ join: 'and', rules: [] })}>Clear all</Button
					>
				</div>
			{/if}
		</Popover.Content>
	</Popover.Root>
{:else}
	<!-- Balances has no transactions to filter; keep the control visible so it is discoverable. -->
	<Button
		variant="outline"
		size="sm"
		class="min-h-9"
		disabled
		title="Filters apply to Spending, Net flow and Income"
		aria-label="Filters (apply to Spending, Net flow and Income)"
	>
		<IconFilter size={16} />Filters
	</Button>
{/if}
