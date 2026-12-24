<script lang="ts">
	import * as Popover from '$lib/components/ui/popover';
	import * as Select from '$lib/components/ui/select';
	import { Button } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import { Checkbox } from '$lib/components/ui/checkbox';
	import IconFilter from '@tabler/icons-svelte/icons/filter';
	import IconPlus from '@tabler/icons-svelte/icons/plus';
	import IconX from '@tabler/icons-svelte/icons/x';
	import IconChevronDown from '@tabler/icons-svelte/icons/chevron-down';
	import IconTrash from '@tabler/icons-svelte/icons/trash';
	import IconAdjustmentsHorizontal from '@tabler/icons-svelte/icons/adjustments-horizontal';
	import {
		TRANSACTION_FIELDS,
		FILTER_OPERATORS,
		LIST_FIELDS,
		isGroup,
		ruleActive,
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

	const NUMERIC = ['amount', 'qty', 'pps', 'rewards', 'points'];
	const isList = (f: string) => (LIST_FIELDS as readonly string[]).includes(f);
	const operatorsFor = (f: string) =>
		Object.entries(FILTER_OPERATORS).filter(([op]) =>
			NUMERIC.includes(f)
				? !['contains', 'any', 'none'].includes(op)
				: isList(f)
					? !['min', 'max', 'equals'].includes(op)
					: !['min', 'max', 'any', 'none'].includes(op)
		);
	const fresh = (field: TransactionFilter['field'] = 'category'): TransactionFilter => ({
		field,
		operator: NUMERIC.includes(field) ? 'equals' : isList(field) ? 'any' : 'contains',
		value: '',
		values: []
	});
	const blank = (f: TransactionFilter) =>
		f.field === 'name' && f.operator === 'contains' && !ruleActive(f);
	// One And list: `filter` (when set) then `rules`. Chips are its plain rules,
	// each group is an advanced filter. A saved root Or becomes one group.
	const root = $derived.by<FilterGroup>(() => {
		const all = [...(blank(filter) ? [] : [filter]), ...rules.rules];
		return {
			join: 'and',
			rules: rules.join === 'or' && all.length > 1 ? [{ join: 'or', rules: all }] : all
		};
	});
	const commit = (next: FilterGroup) => {
		filter = fresh('name');
		rules = { join: 'and', rules: next.rules };
	};
	// Immutable edit at a path of rule indexes.
	const edit = (
		g: FilterGroup,
		path: number[],
		fn: (r: TransactionFilter | FilterGroup) => TransactionFilter | FilterGroup | null
	): FilterGroup => {
		const [i, ...rest] = path;
		const rules = g.rules.flatMap((r, j) => {
			if (j !== i) return [r];
			const next = rest.length ? edit(r as FilterGroup, rest, fn) : fn(r);
			return next ? [next] : [];
		});
		return { ...g, rules };
	};
	const update = (path: number[], fn: Parameters<typeof edit>[2]) =>
		commit(path.length ? edit(root, path, fn) : (fn(root) as FilterGroup));
	const patch = (path: number[], change: Partial<TransactionFilter>) =>
		update(path, (r) => ({ ...(r as TransactionFilter), ...change }));
	const COMMON = ['category', 'merchant', 'account', 'bank'];
	const fields = [
		...COMMON.map((f) => [f, TRANSACTION_FIELDS[f as TransactionFilter['field']]]),
		...Object.entries(TRANSACTION_FIELDS).filter(([f]) => !COMMON.includes(f))
	] as [TransactionFilter['field'], string][];
	const chipText = (r: TransactionFilter) => {
		const label = TRANSACTION_FIELDS[r.field];
		if (!ruleActive(r)) return label;
		const op = FILTER_OPERATORS[r.operator].toLocaleLowerCase();
		if (r.operator === 'missing' || r.operator === 'present') return `${label} ${op}`;
		const shown = r.values?.length ? r.values : [r.value];
		const value =
			shown.length > 2 ? `${shown[0]}, ${shown[1]} +${shown.length - 2}` : shown.join(', ');
		return r.operator === 'any' ? `${label}: ${value}` : `${label} ${op}: ${value}`;
	};
	const countRules = (g: FilterGroup): number =>
		g.rules.reduce((n, r) => n + (isGroup(r) ? countRules(r) : ruleActive(r) ? 1 : 0), 0);
	// Index of the chip whose popover is open; a new chip opens at once.
	let open = $state(-1);
	let adding = $state(false);
	const add = (r: TransactionFilter | FilterGroup) => {
		adding = false;
		open = root.rules.length;
		commit({ join: 'and', rules: [...root.rules, r] });
	};
	let search = $state('');
</script>

{#snippet valueList(rule: TransactionFilter, path: number[])}
	{@const picked = rule.values ?? []}
	<Input bind:value={search} placeholder="Search" class="mb-2" />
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
						patch(path, { values: on ? [...picked, option] : picked.filter((v) => v !== option) })}
				/>
				<span class="truncate">{option}</span>
			</label>
		{:else}
			<p class="p-2 text-sm text-muted-foreground">No values</p>
		{/each}
	</div>
{/snippet}

{#snippet operatorSelect(rule: TransactionFilter, path: number[], cls: string)}
	<Select.Root
		type="single"
		value={rule.operator}
		onValueChange={(op) => patch(path, { operator: op as TransactionFilter['operator'] })}
	>
		<Select.Trigger class={cls} aria-label="Comparison"
			>{FILTER_OPERATORS[rule.operator]}</Select.Trigger
		>
		<Select.Content>
			{#each operatorsFor(rule.field) as [op, label] (op)}
				<Select.Item value={op} {label} />
			{/each}
		</Select.Content>
	</Select.Root>
{/snippet}

{#snippet valuePicker(rule: TransactionFilter, path: number[])}
	{@const picked = rule.values ?? []}
	<Popover.Root onOpenChange={() => (search = '')}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<Button {...props} variant="outline" size="sm" class="h-9 min-w-0 flex-1 justify-between">
					<span class="truncate {picked.length ? '' : 'text-muted-foreground'}"
						>{picked.length ? picked.join(', ') : 'Select values'}</span
					><IconChevronDown size={14} />
				</Button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-72 p-2" align="start" collisionPadding={8}
			>{@render valueList(rule, path)}</Popover.Content
		>
	</Popover.Root>
{/snippet}

{#snippet ruleRow(rule: TransactionFilter, path: number[])}
	<div class="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
		<Select.Root
			type="single"
			value={rule.field}
			onValueChange={(f) => update(path, () => fresh(f as TransactionFilter['field']))}
		>
			<Select.Trigger class="h-9 w-36" aria-label="Field"
				>{TRANSACTION_FIELDS[rule.field]}</Select.Trigger
			>
			<Select.Content class="max-h-80">
				{#each fields as [field, label] (field)}
					<Select.Item value={field} {label} />
				{/each}
			</Select.Content>
		</Select.Root>
		{@render operatorSelect(rule, path, 'h-9 w-32')}
		{#if rule.operator === 'any' || rule.operator === 'none'}
			{@render valuePicker(rule, path)}
		{:else if !['missing', 'present'].includes(rule.operator)}
			<Input
				class="h-9 min-w-0 flex-1"
				value={rule.value}
				placeholder="Value"
				oninput={(e) =>
					update(path, (r) => ({ ...(r as TransactionFilter), value: e.currentTarget.value }))}
			/>
		{/if}
	</div>
{/snippet}

{#snippet group(g: FilterGroup, path: number[])}
	<div class="space-y-2 {path.length > 1 ? 'rounded-lg border bg-muted/40 p-2' : ''}">
		{#each g.rules as r, i (i)}
			<div class="flex items-start gap-2">
				<div class="w-16 shrink-0 pt-1.5 text-sm text-muted-foreground">
					{#if i === 0}Where{:else if i === 1}
						<Select.Root
							type="single"
							value={g.join}
							onValueChange={(j) =>
								update(path, (x) => ({ ...(x as FilterGroup), join: j as 'and' | 'or' }))}
						>
							<Select.Trigger class="h-8 w-16 px-2" aria-label="Join"
								>{g.join === 'and' ? 'And' : 'Or'}</Select.Trigger
							>
							<Select.Content>
								<Select.Item value="and" label="And" />
								<Select.Item value="or" label="Or" />
							</Select.Content>
						</Select.Root>
					{:else}<span class="pl-2">{g.join === 'and' ? 'And' : 'Or'}</span>{/if}
				</div>
				{#if isGroup(r)}
					<div class="min-w-0 flex-1">{@render group(r, [...path, i])}</div>
				{:else}
					{@render ruleRow(r, [...path, i])}
				{/if}
				<Button
					variant="ghost"
					size="icon"
					class="size-9 shrink-0"
					aria-label="Remove rule"
					onclick={() => update([...path, i], () => null)}><IconX size={16} /></Button
				>
			</div>
		{/each}
		<div class="flex gap-1 {g.rules.length ? 'pl-18' : ''}">
			<Button
				variant="ghost"
				size="sm"
				onclick={() =>
					update(path, (x) => ({
						...(x as FilterGroup),
						rules: [...(x as FilterGroup).rules, fresh()]
					}))}><IconPlus size={14} />Add rule</Button
			>
			{#if path.length < 3}
				<Button
					variant="ghost"
					size="sm"
					onclick={() =>
						update(path, (x) => ({
							...(x as FilterGroup),
							rules: [...(x as FilterGroup).rules, { join: 'or', rules: [fresh()] }]
						}))}><IconPlus size={14} />Add group</Button
				>
			{/if}
		</div>
	</div>
{/snippet}

{#if !disabled}
	<div class="contents">
		{#each root.rules as r, i (i)}
			{@const n = isGroup(r) ? countRules(r) : +ruleActive(r)}
			<Popover.Root
				open={open === i}
				onOpenChange={(on) => {
					open = on ? i : -1;
					search = '';
				}}
			>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="outline"
							size="sm"
							class="min-h-9 max-w-72 rounded-full {n
								? 'border-primary/40 bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary'
								: 'text-muted-foreground'}"
						>
							{#if isGroup(r)}
								<IconAdjustmentsHorizontal size={16} />{n
									? `${n} rule${n === 1 ? '' : 's'}`
									: 'Advanced filter'}
							{:else}
								<span class="truncate">{chipText(r)}</span>
							{/if}
							<IconChevronDown size={14} class="shrink-0" />
						</Button>
					{/snippet}
				</Popover.Trigger>
				{#if isGroup(r)}
					<Popover.Content
						class="w-[36rem] max-w-[calc(100vw-1rem)] space-y-3"
						align="start"
						collisionPadding={8}
					>
						{@render group(r, [i])}
						<Button variant="ghost" size="sm" onclick={() => update([i], () => null)}
							><IconTrash size={14} />Delete filter</Button
						>
					</Popover.Content>
				{:else}
					<Popover.Content class="w-72 p-2" align="start" collisionPadding={8}>
						<div class="mb-2 flex items-center gap-1 text-sm">
							<span class="pl-1 text-muted-foreground">{TRANSACTION_FIELDS[r.field]}</span>
							{@render operatorSelect(r, [i], 'h-8 w-auto gap-1 border-0 px-2 shadow-none')}
							<Button
								variant="ghost"
								size="icon"
								class="ml-auto size-8"
								aria-label="Delete filter"
								onclick={() => update([i], () => null)}><IconTrash size={16} /></Button
							>
						</div>
						{#if r.operator === 'any' || r.operator === 'none'}
							{@render valueList(r, [i])}
						{:else if !['missing', 'present'].includes(r.operator)}
							<Input
								value={r.value}
								placeholder="Type a value"
								oninput={(e) => patch([i], { value: e.currentTarget.value })}
							/>
						{/if}
					</Popover.Content>
				{/if}
			</Popover.Root>
		{/each}
		<Popover.Root
			bind:open={adding}
			onOpenChange={() => {
				search = '';
			}}
		>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant={root.rules.length ? 'ghost' : 'outline'}
						size="sm"
						class="min-h-9"
						aria-label="Add filter"
					>
						{#if root.rules.length}<IconPlus size={16} />{:else}<IconFilter size={16} />{/if}Filter
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content class="w-64 p-2" align="start" collisionPadding={8}>
				<Input bind:value={search} placeholder="Filter by..." class="mb-2" />
				<div class="max-h-72 overflow-y-auto">
					{#each fields.filter(([, label]) => label
							.toLocaleLowerCase()
							.includes(search.toLocaleLowerCase())) as [field, label] (field)}
						<Button
							variant="ghost"
							size="sm"
							class="w-full justify-start font-normal"
							onclick={() => add(fresh(field))}>{label}</Button
						>
					{/each}
				</div>
				{#if !root.rules.some(isGroup)}
					<div class="mt-2 border-t pt-2">
						<Button
							variant="ghost"
							size="sm"
							class="w-full justify-start"
							onclick={() => add({ join: 'or', rules: [fresh(), fresh('merchant')] })}
							><IconAdjustmentsHorizontal size={16} />Advanced filter (And / Or)</Button
						>
					</div>
				{/if}
			</Popover.Content>
		</Popover.Root>
	</div>
{:else}
	<!-- Balances has no transactions to filter; keep the control visible so it is discoverable. -->
	<Button
		variant="outline"
		size="sm"
		class="min-h-9"
		disabled
		title="Filters apply to Spending, Net flow and Income"
		aria-label="Filter (applies to Spending, Net flow and Income)"
	>
		<IconFilter size={16} />Filter
	</Button>
{/if}
