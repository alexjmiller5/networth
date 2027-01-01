<script lang="ts">
	import { onMount, untrack, type Snippet } from 'svelte';
	import IconHeartHandshake from '@tabler/icons-svelte/icons/heart-handshake';
	import IconMapPin from '@tabler/icons-svelte/icons/map-pin';
	import {
		tripKey,
		tripLabel,
		AMBIGUOUS_TRIP,
		UNASSIGNED_TRIP,
		UNAVAILABLE_TRIP,
		type TripData
	} from '#lib/finance/trips.ts';
	import IconPencil from '@tabler/icons-svelte/icons/pencil';
	import IconTrash from '@tabler/icons-svelte/icons/trash';
	import IconFlag from '@tabler/icons-svelte/icons/flag';
	import MarkersDialog from '#lib/components/MarkersDialog.svelte';
	import TransactionFilter from '#lib/components/TransactionFilter.svelte';
	import { visibleMarkers, type Marker, type MarkerInput } from '#lib/finance/markers.ts';
	import { formatMoney, formatCoverage, valuationLabel } from '#lib/finance/display.ts';
	import IconEye from '@tabler/icons-svelte/icons/eye';
	import IconEyeOff from '@tabler/icons-svelte/icons/eye-off';

	import { readDashboard } from '#lib/offline.ts';
	import Seo from '#lib/components/seo.svelte';
	import BalanceChart from '#lib/components/BalanceChart.svelte';
	import RewardChart from '#lib/components/RewardChart.svelte';
	import type { Rewards } from '#lib/finance/rewards.ts';
	import type { CashRewardEntry } from '#lib/finance/cash-rewards.ts';
	import type { PurchaseCashback } from '#lib/finance/cashback.ts';
	import IconCashBanknote from '@tabler/icons-svelte/icons/cash-banknote';
	import RangeSlider from '#lib/components/RangeSlider.svelte';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as Popover from '#lib/components/ui/popover/index.ts';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import IconCalendarWeek from '@tabler/icons-svelte/icons/calendar-week';
	import IconCalendarStats from '@tabler/icons-svelte/icons/calendar-stats';
	import IconStack2 from '@tabler/icons-svelte/icons/stack-2';
	import IconChartAreaFilled from '@tabler/icons-svelte/icons/chart-area-filled';
	import IconChartBar from '@tabler/icons-svelte/icons/chart-bar';
	import IconChartLine from '@tabler/icons-svelte/icons/chart-line';
	import IconLayoutGrid from '@tabler/icons-svelte/icons/layout-grid';
	import IconFilter from '@tabler/icons-svelte/icons/filter';
	import IconChevronDown from '@tabler/icons-svelte/icons/chevron-down';
	import IconArrowsDownUp from '@tabler/icons-svelte/icons/arrows-down-up';
	import arrowsDownUpSvg from '@tabler/icons/outline/arrows-down-up.svg?raw';
	import giftSvg from '@tabler/icons/outline/gift.svg?raw';
	import walletSvg from '@tabler/icons/outline/wallet.svg?raw';
	import IconSum from '@tabler/icons-svelte/icons/sum';
	import IconPercentage from '@tabler/icons-svelte/icons/percentage';
	import IconReceiptTax from '@tabler/icons-svelte/icons/receipt-tax';
	import IconRefresh from '@tabler/icons-svelte/icons/refresh';
	import IconHelp from '@tabler/icons-svelte/icons/help';
	import IconBuildingBank from '@tabler/icons-svelte/icons/building-bank';
	import IconWallet from '@tabler/icons-svelte/icons/wallet';
	import IconCash from '@tabler/icons-svelte/icons/cash';
	import IconChartPie from '@tabler/icons-svelte/icons/chart-pie';
	import IconGift from '@tabler/icons-svelte/icons/gift';
	import IconLockDollar from '@tabler/icons-svelte/icons/lock-dollar';
	import { ownerOf } from '#lib/finance/categoryTree.ts';
	import {
		PRESET_LABELS,
		clampRange,
		getPresetRange,
		isDate,
		type PresetLabel
	} from '#lib/finance/presets.ts';
	import {
		ACCOUNT_STATUSES,
		accountLabel,
		ASSET_CLASSES,
		BALANCE_SOURCES,
		buildView,
		CLASS_LABELS,
		clearControlParams,
		FRIEND_PAID,
		REWARDS_PAID,
		BENEFITS_PAID,
		readControls,
		measureOf,
		setMeasure,
		type Measure,
		STATUS_LABELS,
		selectDashboardGroup,
		toggleHidden,
		totalLabels,
		STORAGE_KEY,
		type Controls
	} from '#lib/finance/controls.ts';
	import {
		accountGroup,
		BALANCE_TYPE_LABELS,
		type BalanceType,
		type Bucket
	} from '#lib/finance/series.ts';
	import type { Account, AssetClass, GroupBy, AccountCoverage } from '#lib/finance/types.ts';
	import type { Estate } from '#lib/finance/assemble.ts';
	import {
		readSavedViews,
		clearImportedViews,
		importId,
		type SharedView
	} from '#lib/finance/saved-views.ts';
	type RewardData = Rewards & {
		typedUnavailable: boolean;
		purchaseCashback?: PurchaseCashback[] | null;
		cashRewards?: CashRewardEntry[] | null;
	};

	type DashboardData = Estate & { dataFrom: string; fresh?: Promise<Estate | undefined> };
	let { data }: { data: DashboardData } = $props();
	function showFinanceData(estate: Estate) {
		data = { ...estate, dataFrom: new Date().toISOString() };
	}
	$effect(() => {
		const fresh = data.fresh;
		void fresh?.then((result) => {
			if (data.fresh !== fresh) return;
			if (result) showFinanceData(result);
			else data = { ...data, fresh: undefined };
		});
	});
	// Noncash assets chart like balance-only accounts; snapshots saved before them have none.
	const assets = $derived(data.assets ?? []);
	const accounts = $derived([...data.accounts, ...assets]);
	let rewardData = $state<RewardData>();
	let rewardDate = $state<string>();
	let rewardsLoading = $state(false);
	let rewardsError = $state(false);
	async function loadRewards(refresh = false) {
		if (rewardsLoading) return;
		rewardsLoading = true;
		rewardsError = false;
		try {
			const result = await readDashboard<RewardData>('/api/rewards', fetch, {
				refresh,
				preferSaved: true
			});
			rewardData = result.data;
			rewardDate = result.savedAt ?? new Date().toISOString();
			const fresh = await result.fresh;
			if (fresh) {
				rewardData = fresh;
				rewardDate = new Date().toISOString();
			}
		} catch {
			rewardsError = true;
		} finally {
			rewardsLoading = false;
		}
	}
	let tripData = $state<TripData>();
	let tripRequested = $state(false);
	let tripLoading = $state(false);
	let tripSavedAt = $state<string | null>(null);
	let tripReadFailed = $state(false);
	let tripRequest = 0;
	async function loadTrips(fresh = false) {
		const request = ++tripRequest;
		tripRequested = true;
		tripLoading = true;
		try {
			const result = await readDashboard<TripData>('/api/trips', fetch, {
				timeoutMs: 45_000,
				refresh: fresh
			});
			if (!Array.isArray(result.data.assignments))
				throw Error('Trip assignment coverage unavailable');
			if (request === tripRequest) {
				tripData = result.data;
				tripSavedAt = result.savedAt;
				tripReadFailed = false;
			}
			const updated = await result.fresh;
			if (request === tripRequest && Array.isArray(updated?.assignments)) {
				tripData = updated;
				tripSavedAt = null;
			}
		} catch {
			if (request === tripRequest) {
				tripReadFailed = true;
				if (!tripData) tripData = { trips: [], settlements: {}, unavailable: true };
			}
		} finally {
			if (request === tripRequest) tripLoading = false;
		}
	}
	$effect(() => {
		if (!showRewards && controls.groupBy === 'trip' && !tripRequested) void loadTrips();
	});

	let markers = $state<Marker[]>([]);
	let markersOpen = $state(false);
	let markersLoaded = $state(false);
	let markersError = $state('');
	async function markerRequest<T = null>(method = 'GET', body?: unknown) {
		const response = await fetch('/api/markers', {
			method,
			cache: 'no-store',
			redirect: 'error',
			signal: AbortSignal.timeout(10000),
			...(body === undefined
				? {}
				: { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
		});
		if (
			!response.headers.get('content-type')?.includes('application/json') &&
			response.status !== 204
		)
			throw new Error('Markers could not be loaded. Try again after checking your connection.');
		const result = response.status === 204 ? null : ((await response.json()) as { error?: string });
		if (!response.ok) throw new Error(result?.error ?? 'Marker request failed. Try again.');
		return result as T;
	}
	async function loadMarkers() {
		const result = await markerRequest<{ markers: Marker[] }>();
		markers = result.markers;
		markersLoaded = true;
		markersError = '';
	}
	async function saveMarker(input: MarkerInput, createId: string, existing?: Marker) {
		const marker: Marker = await markerRequest<Marker>(existing ? 'PUT' : 'POST', {
			...input,
			...(existing ? { id: existing.id, revision: existing.revision } : { id: createId })
		});
		markers = [...markers.filter((m) => m.id !== marker.id), marker];
	}
	async function deleteMarker(marker: Marker) {
		await markerRequest('DELETE', { id: marker.id, revision: marker.revision });
		markers = markers.filter((m) => m.id !== marker.id);
	}
	const categories = $derived(data.categories);
	const dates = $derived(
		[
			...data.txns.flatMap((t) => [t.date, ...(t.shares ?? []).map((s) => s.date)]),
			...data.points.map((p) => p.scrapedAt.slice(0, 10)),
			...data.coverage.map((c) => c.asOf?.slice(0, 10)),
			...(data.valuations ?? []).map((v) => v.end),
			...(rewardData?.purchaseCashback ?? []).map((purchase) => purchase.date),
			...(rewardData?.cashRewards ?? []).map((reward) => reward.date),
			...(rewardData?.programs ?? []).flatMap((p) =>
				p.components.flatMap((c) => [
					...c.events.map((e) => e.event_date),
					...(c.balanceHistory ?? []).map((g) =>
						(g.selected?.source_date ?? g.selected?.source_as_of ?? g.selected?.scraped_at)?.slice(
							0,
							10
						)
					),
					...(c.statements?.periods ?? []).map((p) => p.closing)
				])
			)
		]
			.filter(isDate)
			.sort()
	);
	const minDate = $derived(dates[0] ?? new Date().toISOString().slice(0, 10));
	const maxDate = $derived(dates.at(-1) ?? minDate);
	let storage: Storage | undefined;
	try {
		storage = window.localStorage;
	} catch {
		/* Browsing still works with storage disabled. */
	}
	function dashboardControls(saved: Controls) {
		return { ...saved, assetClassFilter: [...ASSET_CLASSES], balanceSources: [...BALANCE_SOURCES] };
	}
	let controls = $state(
		untrack(() => {
			const saved = dashboardControls(readControls(storage, minDate, maxDate));
			if (new URLSearchParams(window.location.search).get('chartData') === 'rewards') {
				saved.chartData = 'rewards';
				saved.rewardFilters.measure = 'balances';
			}
			return saved;
		})
	);
	const showRewards = $derived(controls.chartData === 'rewards');
	const dataFrom = $derived(showRewards ? rewardDate : data.dataFrom);
	const measure = $derived(measureOf(controls));
	const MEASURE_LABELS: Record<Measure, string> = {
		balances: 'Balances',
		spending: 'Spending',
		net: 'Net flow',
		income: 'Income'
	};
	const cashbackEligible = $derived(
		!showRewards &&
			(controls.groupBy === 'category' || controls.groupBy === 'trip') &&
			controls.kind === 'bar' &&
			controls.presentation === 'chart' &&
			controls.cumulativeChoice !== true
	);
	const showCashback = $derived(cashbackEligible && controls.showCashback);
	$effect(() => {
		if ((showRewards || showCashback) && !rewardData && !rewardsLoading && !rewardsError)
			void loadRewards();
	});
	let savedViews = $state<SharedView[]>([]);
	let editing = $state<SharedView | null>(null);
	let removing = $state<SharedView | null>(null);
	let viewName = $state('');
	let viewError = $state('');
	let savedViewsOpen = $state(false);
	let busy = $state(false);
	let loaded = $state(false);
	async function requestViews(method = 'GET', body?: unknown) {
		const res = await fetch('/api/views', {
			method,
			cache: 'no-store',
			redirect: 'error',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify(body)
		});
		const result = await res.json();
		if (!res.ok)
			throw new Error((result as { message?: string })?.message || 'Could not save views.');
		if (method === 'GET' && !Array.isArray(result)) throw new Error('Invalid saved views.');
		return result as SharedView[];
	}
	async function refreshViews() {
		if (busy) return;
		busy = true;
		viewError = '';
		try {
			savedViews = await requestViews();
			loaded = true;
			const legacy = readSavedViews(storage);
			for (const item of legacy) {
				const id = await importId(item);
				if (savedViews.some((v) => v.id === id)) continue;
				let name = item.name;
				for (let i = 1; savedViews.some((v) => v.name.toLowerCase() === name.toLowerCase()); i++)
					name = item.name.slice(0, 60) + ' (import ' + i + ')';
				await requestViews('POST', { ...item, name, id });
				savedViews = await requestViews();
				if (!savedViews.some((v) => v.id === id)) throw new Error('Import could not be verified.');
			}
			if (legacy.length) clearImportedViews(storage);
		} catch {
			viewError = 'Could not sync saved views. Reopen to retry.';
		} finally {
			busy = false;
		}
	}
	function cancelEdit() {
		editing = null;
		removing = null;
		viewName = '';
		viewError = '';
	}
	async function saveView(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		const target = removing ?? editing;
		const { hideAmounts: _, ...filters } = $state.snapshot(viewState);
		busy = true;
		try {
			await requestViews(removing ? 'DELETE' : editing ? 'PUT' : 'POST', {
				id: target?.id ?? crypto.randomUUID(),
				revision: target?.revision,
				name: viewName.trim(),
				filters
			});
			cancelEdit();
			loaded = false;
			savedViews = await requestViews();
			loaded = true;
		} catch (error) {
			viewError = error instanceof Error ? error.message : 'Could not sync views.';
		} finally {
			busy = false;
		}
	}
	function applyView(saved: SharedView, edit = false) {
		cancelEdit();
		const filters = {
			...(saved.partial ? viewState : {}),
			...saved.filters,
			hideAmounts: controls.hideAmounts
		};
		controls = dashboardControls(
			readControls({ getItem: () => JSON.stringify(filters) }, minDate, maxDate)
		);
		if (edit) {
			editing = saved;
			viewName = saved.name;
		}
		savedViewsOpen = false;
	}
	const range = $derived(
		controls.activePreset
			? getPresetRange(controls.activePreset, minDate, maxDate)
			: clampRange(controls.dateStart, controls.dateEnd, minDate, maxDate)
	);
	const viewState = $derived({
		...controls,
		dateStart: range.start,
		dateEnd: range.end
	});
	const view = $derived(
		buildView(
			data.txns,
			accounts,
			categories,
			viewState,
			data.coverage,
			data.valuations ?? [],
			tripData,
			showCashback ? (rewardData?.purchaseCashback ?? undefined) : undefined
		)
	);
	/** Price date (and carried NAV age) behind an investment account's value at the shown end date. */
	function pricedAsOf(key: string): string | undefined {
		const v =
			groupBy === 'account' ? data.valuations?.find((x) => x.account_id === key) : undefined;
		return v && valuationLabel(v, viewState.dateEnd);
	}
	const groupBy = $derived(controls.groupBy);
	const groupKeys = (list: Account[]) =>
		[...list].sort((a, b) => a.id.localeCompare(b.id)).map((a) => accountGroup(a, groupBy));
	// Assets slot after every existing key so adding one never repaints another series.
	const paletteKeys = $derived(
		groupBy === 'trip'
			? [
					...(tripData?.trips ?? []).map((t) => tripKey(t.id)),
					UNASSIGNED_TRIP,
					AMBIGUOUS_TRIP,
					UNAVAILABLE_TRIP
				]
			: groupBy === 'category'
				? [...categories]
						.sort((a, b) => a.sort - b.sort || a.id.localeCompare(b.id))
						.map((c) => c.name)
				: [
						...new Set([
							...groupKeys(data.accounts),
							FRIEND_PAID,
							...groupKeys(assets),
							REWARDS_PAID,
							BENEFITS_PAID
						])
					]
	);
	const totals = $derived(totalLabels(view.isFlow, controls.bucket));
	const percent = $derived(controls.scale === 'percent');
	const summaryTotal = $derived(
		view.summary.reduce((sum, row) => sum + Math.abs(row.value ?? 0), 0)
	);
	const formatShare = new Intl.NumberFormat('en-US', { style: 'percent', maximumFractionDigits: 1 })
		.format;
	/** A tile's share of the absolute total of the tiles shown; unavailable stays unavailable. */
	const shareOf = (value: number | null) =>
		value === null || !summaryTotal ? null : Math.abs(value) / summaryTotal;
	const accountStatus = $derived(
		controls.accountStatuses.length === 1 ? controls.accountStatuses[0] : 'all'
	);
	const accountStatusLabel = $derived(
		accountStatus === 'all' ? 'All accounts' : `${STATUS_LABELS[accountStatus]} accounts`
	);
	const VIEWS = [
		{ value: 'bar', label: 'Bars', icon: IconChartBar },
		{ value: 'area', label: 'Area', icon: IconChartAreaFilled },
		{ value: 'line', label: 'Line', icon: IconChartLine },
		{ value: 'overview', label: 'Overview', icon: IconLayoutGrid }
	] as const;
	const BUCKETS: Record<Bucket, string> = {
		day: 'Daily',
		week: 'Weekly',
		month: 'Monthly',
		year: 'Yearly'
	};
	const GROUP_LABELS: Record<GroupBy, string> = {
		account: 'By account',
		bank: 'By bank',
		type: 'By type',
		asset: 'By asset class',
		balance_type: 'By balance type',
		category: 'By category',
		trip: 'By trip'
	};
	const excluded = $derived(view.hidden.filter((k) => view.keys.includes(k)));
	let search = $state('');
	const filterKeys = $derived(
		view.keys.filter((k) => labelFor(k).toLocaleLowerCase().includes(search.toLocaleLowerCase()))
	);
	let refreshing = $state(false);
	const refreshBusy = $derived(refreshing || rewardsLoading || (!showRewards && !!data.fresh));
	let refreshError = $state('');

	const typeLabels: Record<string, string> = {
		checking: 'Checking',
		savings: 'Savings',
		credit_card: 'Credit cards',
		p2p: 'P2P',
		brokerage: 'Brokerage',
		ira: 'IRA',
		'401k': '401(k)',
		cash: 'Cash',
		stored_value: 'Stored value',
		security_deposit: 'Security deposits'
	};
	function labelFor(key: string, start = viewState.dateStart, end = viewState.dateEnd): string {
		if (groupBy === 'category' && key.startsWith('merchant:'))
			return view.merchantNames.get(key) || 'Unassigned merchant';
		if (groupBy === 'trip') return tripLabel(key, tripData);
		if (key === FRIEND_PAID) return 'Friend-paid';
		if (key === REWARDS_PAID) return 'Points-paid';
		if (key === BENEFITS_PAID) return 'Benefit-paid';
		if (groupBy === 'balance_type') return BALANCE_TYPE_LABELS[key as BalanceType] ?? key;
		if (groupBy === 'asset') return CLASS_LABELS[key as AssetClass] ?? key;
		start = start < viewState.dateStart ? viewState.dateStart : start;
		end = end > viewState.dateEnd ? viewState.dateEnd : end;
		const account = accounts.find((a) => a.id === key);
		return groupBy === 'account'
			? account
				? accountLabel(account, start, end)
				: key
			: groupBy === 'type'
				? (typeLabels[key] ?? key)
				: key;
	}
	// Inline SVG data URLs so canvas legends and tooltips draw these icons without a request.
	const ownIcons: Record<string, string> = {
		[FRIEND_PAID]: `data:image/svg+xml,${encodeURIComponent(arrowsDownUpSvg)}`,
		[BENEFITS_PAID]: `data:image/svg+xml,${encodeURIComponent(walletSvg)}`,
		[REWARDS_PAID]: `data:image/svg+xml,${encodeURIComponent(giftSvg)}`
	};
	function iconFor(key: string): string | undefined {
		if (groupBy !== 'category' && key in ownIcons) return ownIcons[key];
		if (groupBy === 'account') return accounts.find((a) => a.id === key)?.logo;
		if (groupBy === 'bank') return accounts.find((a) => a.bank === key && a.logo)?.logo;
		const category =
			groupBy === 'category' ? categories.find((c) => c.name === ownerOf(key)) : undefined;
		return category && 'iconUrl' in category && typeof category.iconUrl === 'string'
			? category.iconUrl
			: undefined;
	}
	/** Latest principal event on or before the shown end for the deposits behind a key. */
	function depositAsOf(key: string): string | null | undefined {
		const ids = new Set(assets.filter((a) => accountGroup(a, groupBy) === key).map((a) => a.id));
		if (!ids.size) return undefined;
		return (
			data.txns.filter((t) => ids.has(t.account_id ?? '') && t.date <= viewState.dateEnd).at(-1)
				?.date ?? null
		);
	}
	function iconComponent(key: string) {
		if (groupBy === 'trip') return IconMapPin;
		if (key === FRIEND_PAID) return IconArrowsDownUp;
		if (key === REWARDS_PAID) return IconGift;
		if (groupBy === 'balance_type')
			return key === 'retirement'
				? IconLockDollar
				: key === 'taxable'
					? IconChartPie
					: key === 'liabilities'
						? IconArrowsDownUp
						: IconCash;
		if (groupBy === 'asset')
			return key === 'cash' ? IconCash : key === 'deposits' ? IconLockDollar : IconChartPie;
		if (groupBy !== 'category' && depositAsOf(key) !== undefined) return IconLockDollar;
		if (
			(groupBy === 'account' && accounts.find((a) => a.id === key)?.type === 'cash') ||
			(groupBy === 'type' && key === 'cash')
		)
			return IconCash;
		return groupBy === 'category' ? IconHelp : groupBy === 'bank' ? IconBuildingBank : IconWallet;
	}
	function toggleSeries(key: string): void {
		controls.hidden = toggleHidden(
			{ ...controls.hidden, [groupBy]: view.hidden },
			groupBy,
			key,
			view.applicable
		);
	}
	function setDates(start: string, end: string): void {
		const next = clampRange(start, end, minDate, maxDate);
		controls.activePreset = '';
		controls.dateStart = next.start;
		controls.dateEnd = next.end;
	}
	const money = (v: number): string => formatMoney(v, controls.hideAmounts);
	const coverageText = (c: AccountCoverage) => formatCoverage(c, controls.hideAmounts);
	const reviews = $derived(
		data.coverage
			.map((coverage) => ({
				...coverage,
				name:
					accounts.find((account) => account.id === coverage.account_id)?.name ??
					coverage.account_id,
				timestamp: coverage.asOf ? Date.parse(coverage.asOf) : -Infinity
			}))
			.sort((a, b) => b.timestamp - a.timestamp || a.name.localeCompare(b.name))
	);
	const lastReview = $derived(reviews[0]?.asOf?.slice(0, 10));
	async function refresh(): Promise<void> {
		if (showRewards) {
			await loadRewards(true);
			return;
		}
		if (controls.groupBy === 'trip') void loadTrips(true);
		if (showCashback) void loadRewards(true);
		refreshing = true;
		refreshError = '';
		try {
			const pending = data.fresh;
			const fresh = pending ? await pending : undefined;
			if (fresh) {
				if (data.fresh === pending) showFinanceData(fresh);
				return;
			}
			const result = await readDashboard<Estate>('/api/finance', fetch, {
				refresh: true,
				timeoutMs: 45_000
			});
			showFinanceData(result.data);
		} catch (error) {
			refreshError =
				error instanceof Error ? error.message : 'Refresh failed. Showing the previous data.';
		} finally {
			refreshing = false;
		}
	}
	$effect(() => {
		try {
			storage?.setItem(STORAGE_KEY, JSON.stringify({ hideAmounts: controls.hideAmounts }));
		} catch {
			/* Device privacy storage may be disabled. */
		}
	});
	onMount(() => {
		void refreshViews();
		if (typeof caches !== 'undefined')
			void caches
				.open('dashboard-data-v1')
				.then((cache) => cache.delete('/api/questions'))
				.catch(() => {});
		void loadMarkers().catch(() => {
			markersError = 'Markers are unavailable. Financial data is still shown.';
		});
		const url = new URL(window.location.href);
		const searchParams = clearControlParams(url.searchParams);
		searchParams.delete('chartData');
		url.search = searchParams.toString();
		if (url.href !== window.location.href)
			window.history.replaceState(window.history.state, '', url);
		const reconnect = () => {
			if (!refreshing) void refresh();
		};
		window.addEventListener('online', reconnect);
		return () => window.removeEventListener('online', reconnect);
	});
</script>

<Seo title="networth" description="Money over time, across every account." />

{#snippet spendingFilters()}
	<div class="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label="Spending filters">
		<Button
			variant={controls.showCashback ? 'default' : 'outline'}
			class="min-h-9"
			aria-pressed={controls.showCashback}
			onclick={() => (controls.showCashback = !controls.showCashback)}
		>
			<IconCashBanknote size={16} />Cashback
		</Button>

		<Select.Root
			type="single"
			value={accountStatus}
			onValueChange={(value) => {
				controls.accountStatuses =
					value === 'open' || value === 'closed' ? [value] : [...ACCOUNT_STATUSES];
			}}
		>
			<Select.Trigger class="min-h-9" aria-label="Accounts">
				<IconBuildingBank size={16} class="text-muted-foreground" />{accountStatusLabel}
			</Select.Trigger>
			<Select.Content>
				<Select.Item value="all" label="All accounts" />
				<Select.Item value="open" label="Open accounts" />
				<Select.Item value="closed" label="Closed accounts" />
			</Select.Content>
		</Select.Root>

		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button
						{...props}
						variant={excluded.length ? 'default' : 'outline'}
						size="sm"
						class="min-h-9 font-normal"
						aria-label="Series"
					>
						<IconFilter size={16} class={excluded.length ? '' : 'text-muted-foreground'} />
						{excluded.length === 0 ? 'All series' : `Hiding ${excluded.length}`}
						<IconChevronDown size={16} class={excluded.length ? '' : 'text-muted-foreground'} />
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content class="max-h-96 w-64 overflow-y-auto">
				<div class="sticky top-0 z-10 bg-popover pb-2">
					<Input bind:value={search} aria-label="Search series" placeholder="Search series" />
				</div>
				{#each filterKeys as key (key)}
					{@const label = labelFor(key)}
					{@const friendPaid = key === FRIEND_PAID && groupBy !== 'category' && groupBy !== 'trip'}
					<DropdownMenu.CheckboxItem
						checked={!excluded.includes(key)}
						disabled={!view.applicable.includes(key)}
						closeOnSelect={false}
						aria-label={friendPaid ? label : undefined}
						aria-describedby={friendPaid ? 'friend-paid-description' : undefined}
						textValue={label}
						onCheckedChange={() => toggleSeries(key)}
					>
						{#if iconFor(key)}<span
								class="series-icon mr-1.5"
								style:mask-image={`url("${iconFor(key)}")`}
								aria-hidden="true"
							></span>{:else}{@const Icon = iconComponent(key)}<Icon
								size={16}
								class="mr-1.5"
							/>{/if}
						<span>
							{label}
							{#if friendPaid}
								<span id="friend-paid-description" class="block text-xs text-muted-foreground">
									Your share of an expense someone else paid, with no linked account transaction.
									Points-paid and Benefit-paid spending have their own series.
								</span>
							{/if}
						</span>
					</DropdownMenu.CheckboxItem>
				{/each}
				{#if excluded.length > 0}
					<DropdownMenu.Separator />
					<DropdownMenu.Item
						onclick={() => (controls.hidden = { ...controls.hidden, [groupBy]: [] })}
					>
						Show all
					</DropdownMenu.Item>
				{/if}
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>
{/snippet}

{#snippet chartRange(filters: Snippet)}
	<div class="flex flex-col gap-2">
		<div class="flex flex-wrap items-center justify-between gap-2">
			{@render filters()}
			<div
				class="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2"
				role="group"
				aria-label="Chart actions"
			>
				{#if !showRewards}
					<Button
						variant={controls.showMarkers ? 'default' : 'outline'}
						class="min-h-9"
						aria-pressed={controls.showMarkers}
						onclick={() => (controls.showMarkers = !controls.showMarkers)}
					>
						<IconFlag size={16} />Show markers
					</Button>
					<Button
						variant="outline"
						class="min-h-9"
						disabled={controls.hideAmounts || !markersLoaded}
						title={controls.hideAmounts
							? 'Show amounts to edit marker text'
							: markersLoaded
								? 'Add or edit event markers'
								: 'Loading markers'}
						onclick={() => (markersOpen = true)}
					>
						<IconFlag size={16} />Markers
					</Button>{/if}
				<Button
					variant="outline"
					class="min-h-9"
					aria-pressed={controls.excludeParentSupport}
					title="Leave money from parents out of spending and income views; balances are unchanged"
					onclick={() => (controls.excludeParentSupport = !controls.excludeParentSupport)}
				>
					<IconHeartHandshake size={16} />{controls.excludeParentSupport
						? 'Include parent support'
						: 'Exclude parent support'}
				</Button>
				<Button
					variant="outline"
					class="min-h-9"
					aria-pressed={controls.hideAmounts}
					title="Conceal amounts on this device; account names and chart shapes stay visible"
					onclick={() => (controls.hideAmounts = !controls.hideAmounts)}
				>
					{#if controls.hideAmounts}<IconEye size={16} />Show amounts{:else}<IconEyeOff
							size={16}
						/>Hide amounts{/if}
				</Button>
				<Button
					variant="outline"
					class="min-h-9"
					title="Reload the latest data from the hub; this does not start a bank sync"
					onclick={refresh}
					disabled={refreshBusy}
					aria-busy={refreshBusy}
				>
					<IconRefresh size={16} class={refreshBusy ? 'animate-spin' : ''} />{refreshBusy
						? 'Refreshing'
						: 'Refresh'}
				</Button>
			</div>
		</div>
		{#if refreshError}<p class="text-sm text-destructive" role="alert">{refreshError}</p>{/if}
		<RangeSlider
			min={minDate}
			max={maxDate}
			start={viewState.dateStart}
			end={viewState.dateEnd}
			onchange={setDates}
		/>
	</div>
{/snippet}

<main class="mx-auto flex max-w-7xl flex-col gap-4 p-4 sm:p-6">
	<header class="flex flex-wrap items-end justify-between gap-2">
		<div>
			<h1 class="text-lg font-semibold tracking-tight">networth</h1>
			<Popover.Root>
				<Popover.Trigger>
					{#snippet child({ props })}
						<Button
							{...props}
							variant="ghost"
							class="h-8 px-0 text-xs font-normal text-muted-foreground"
							aria-label={lastReview ? `Last updated ${lastReview}` : 'Last updated unavailable'}
						>
							{lastReview
								? `Last updated ${lastReview}`
								: 'Last updated unavailable'}<IconChevronDown size={14} aria-hidden="true" />
						</Button>
					{/snippet}
				</Popover.Trigger>
				<Popover.Content align="start" class="w-96 max-w-[calc(100vw-2rem)] p-3">
					<h2 class="mb-2 text-sm font-medium">Finance review by account</h2>
					{#if reviews.length}
						<ul class="max-h-64 divide-y overflow-y-auto text-sm" aria-label="Account review dates">
							{#each reviews as review (review.account_id)}
								<li class="flex items-baseline justify-between gap-3 py-2">
									<span class="min-w-0 wrap-anywhere">{review.name}</span>
									<span class="shrink-0 text-xs text-muted-foreground">
										{review.asOf?.slice(0, 10) ?? 'No review date'}
									</span>
								</li>
							{/each}
						</ul>
					{:else}<p class="text-sm text-muted-foreground">No account reviews available.</p>{/if}
				</Popover.Content>
			</Popover.Root>
		</div>
		{#if dataFrom}
			<time
				datetime={dataFrom}
				aria-label="Data from"
				class="ml-auto self-start text-right text-xs text-muted-foreground"
			>
				Data from {new Date(dataFrom).toLocaleString()}
			</time>
		{/if}
	</header>

	<div class="flex flex-wrap items-center gap-2" role="group" aria-label="Chart controls">
		<Popover.Root
			open={savedViewsOpen}
			onOpenChange={(open) => {
				savedViewsOpen = open;
				if (open) {
					removing = null;
					void refreshViews();
				}
			}}
		>
			<Popover.Trigger>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="min-h-9">
						<IconLayoutGrid size={16} class="text-muted-foreground" />{editing
							? 'Save changes'
							: 'Saved views'}<IconChevronDown size={16} class="text-muted-foreground" />
					</Button>
				{/snippet}
			</Popover.Trigger>
			<Popover.Content align="start" class="w-80 max-w-[calc(100vw-2rem)] space-y-3">
				{#if savedViews.length}
					<ul class="max-h-48 space-y-1 overflow-y-auto" aria-label="Saved views">
						{#each savedViews as saved (saved.id)}
							<li class="flex items-center gap-1">
								<Button
									variant="ghost"
									class="min-w-0 flex-1 justify-start"
									disabled={busy}
									onclick={() => applyView(saved)}
								>
									<span class="truncate">{saved.name}</span>
								</Button>
								<Button
									variant="ghost"
									size="icon"
									aria-label={'Edit view ' + saved.name}
									disabled={busy}
									onclick={() => applyView(saved, true)}
								>
									<IconPencil size={16} />
								</Button>
								<Button
									variant="ghost"
									size="icon"
									aria-label={'Delete view ' + saved.name}
									disabled={busy}
									onclick={() => {
										cancelEdit();
										removing = saved;
									}}
								>
									<IconTrash size={16} />
								</Button>
							</li>
						{/each}
					</ul>
				{/if}
				<form onsubmit={saveView} class="space-y-2">
					{#if removing}
						<p class="text-sm break-words">Delete {removing.name} on all devices?</p>
					{:else}
						{#if editing}<p class="text-sm break-words">
								Update {editing.name} with the current chart settings.
							</p>{/if}
						<Input
							bind:value={viewName}
							maxlength={80}
							aria-label="View name"
							placeholder="Name current view"
							required
						/>
					{/if}
					<div class="flex gap-2">
						<Button
							type="submit"
							variant={removing ? 'destructive' : 'default'}
							disabled={busy || !loaded || (!removing && !viewName.trim())}
						>
							{removing ? 'Delete' : editing ? 'Save changes' : 'Save'}
						</Button>
						{#if editing || removing}<Button
								variant="outline"
								type="button"
								disabled={busy}
								onclick={cancelEdit}
							>
								Cancel
							</Button>{/if}
					</div>
				</form>
				{#if viewError}<p role="alert" class="text-xs text-destructive">{viewError}</p>{/if}
			</Popover.Content>
		</Popover.Root>
		<Select.Root type="single" bind:value={controls.chartData}>
			<Select.Trigger class="min-h-9" aria-label="Chart data">
				{#if showRewards}<IconGift size={16} class="text-muted-foreground" />Rewards{:else}<IconCash
						size={16}
						class="text-muted-foreground"
					/>Money{/if}
			</Select.Trigger>
			<Select.Content>
				<Select.Item value="money" label="Money" />
				<Select.Item value="rewards" label="Rewards" />
			</Select.Content>
		</Select.Root>
		<Select.Root
			type="single"
			value={controls.activePreset}
			onValueChange={(v) => (controls.activePreset = v as PresetLabel)}
		>
			<Select.Trigger class="min-h-9" aria-label="Date range">
				<IconCalendarWeek size={16} class="text-muted-foreground" />
				{controls.activePreset === '' ? 'Custom' : controls.activePreset}
			</Select.Trigger>
			<Select.Content>
				{#each PRESET_LABELS as label (label)}
					<Select.Item value={label} {label} />
				{/each}
			</Select.Content>
		</Select.Root>

		<Select.Root
			type="single"
			disabled={!showRewards && controls.presentation === 'overview'}
			value={controls.bucket}
			onValueChange={(v) => (controls.bucket = v as Bucket)}
		>
			<Select.Trigger class="min-h-9" aria-label="Bucket">
				<IconCalendarStats size={16} class="text-muted-foreground" />
				{BUCKETS[controls.bucket]}
			</Select.Trigger>
			<Select.Content>
				{#each Object.entries(BUCKETS) as [value, label] (value)}
					<Select.Item {value} {label} />
				{/each}
			</Select.Content>
		</Select.Root>

		{#if !showRewards}
			<Select.Root
				type="single"
				value={measure}
				onValueChange={(value) =>
					(controls = { ...controls, ...setMeasure(controls, value as Measure) })}
			>
				<Select.Trigger class="min-h-9" aria-label="Money measure">
					<IconCashBanknote size={16} class="text-muted-foreground" />{MEASURE_LABELS[measure]}
				</Select.Trigger>
				<Select.Content>
					{#each Object.entries(MEASURE_LABELS) as [value, label] (value)}
						<Select.Item {value} {label} />
					{/each}
				</Select.Content>
			</Select.Root>
			<Select.Root
				type="single"
				value={groupBy}
				onValueChange={(v) => (controls = selectDashboardGroup(controls, v as GroupBy))}
			>
				<Select.Trigger class="min-h-9" aria-label="Group by">
					<IconStack2 size={16} class="text-muted-foreground" />
					{GROUP_LABELS[groupBy]}
				</Select.Trigger>
				<Select.Content>
					{#each Object.entries(GROUP_LABELS) as [value, label] (value)}
						<Select.Item {value} {label} />
					{/each}
				</Select.Content>
			</Select.Root>

			{#if measure === 'balances'}
				<Select.Root
					type="single"
					value={controls.balanceGroup ?? 'all'}
					onValueChange={(value) =>
						(controls.balanceGroup = Object.hasOwn(BALANCE_TYPE_LABELS, value)
							? (value as BalanceType)
							: undefined)}
				>
					<Select.Trigger class="min-h-9" aria-label="Balance type">
						<IconFilter size={16} class="text-muted-foreground" />{controls.balanceGroup
							? BALANCE_TYPE_LABELS[controls.balanceGroup]
							: 'All balance types'}
					</Select.Trigger>
					<Select.Content>
						<Select.Item value="all" label="All balance types" />
						{#each Object.entries(BALANCE_TYPE_LABELS) as [value, label] (value)}
							<Select.Item {value} {label} />
						{/each}
					</Select.Content>
				</Select.Root>
			{:else if groupBy === 'category'}
				<Select.Root
					type="single"
					value={view.drill.path.at(-1)?.id ?? '*'}
					onValueChange={(value) => (controls.categoryNode = value === '*' ? '' : value)}
				>
					<Select.Trigger class="min-h-9 max-w-full" aria-label="Category breakdown">
						<IconFilter size={16} class="text-muted-foreground" />
						<span class="truncate">{view.drill.path.at(-1)?.name ?? 'All categories'}</span>
					</Select.Trigger>
					<Select.Content class="max-h-80 max-w-[calc(100vw-2rem)]">
						<Select.Item value="*" label="All categories" />
						{#each view.categoryScopes as option (option.id)}
							<Select.Item value={option.id} label={option.label} />
						{/each}
					</Select.Content>
				</Select.Root>
			{/if}

			<Select.Root
				type="single"
				value={controls.presentation === 'overview' ? 'overview' : controls.kind}
				onValueChange={(v) => {
					controls.presentation = v === 'overview' ? 'overview' : 'chart';
					if (v !== 'overview') controls.kind = v as Controls['kind'];
				}}
			>
				<Select.Trigger class="min-h-9" aria-label="View">
					{@const V =
						VIEWS.find(
							(x) => x.value === (controls.presentation === 'overview' ? 'overview' : controls.kind)
						) ?? VIEWS[0]}
					<V.icon size={16} class="text-muted-foreground" />{V.label}
				</Select.Trigger>
				<Select.Content>
					{#each VIEWS as v (v.value)}
						{#if v.value === 'overview'}<Select.Separator />{/if}
						<Select.Item value={v.value} label={v.label}>
							<v.icon size={16} class="text-muted-foreground" />{v.label}
						</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>

			<Select.Root
				type="single"
				disabled={controls.presentation === 'overview'}
				value={view.cumulative ? 'cumulative' : 'bucket'}
				onValueChange={(v) => (controls.cumulativeChoice = v === 'cumulative')}
			>
				<Select.Trigger class="min-h-9" aria-label="Per bucket or running total">
					<IconSum size={16} class="text-muted-foreground" />
					{view.cumulative ? totals.cumulative : totals.bucket}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="bucket" label={totals.bucket} />
					<Select.Item value="cumulative" label={totals.cumulative} />
				</Select.Content>
			</Select.Root>

			<Select.Root
				type="single"
				value={controls.scale}
				onValueChange={(v) => (controls.scale = v as Controls['scale'])}
			>
				<Select.Trigger class="min-h-9" aria-label="Amounts or percent">
					<IconPercentage size={16} class="text-muted-foreground" />
					{percent ? 'Percent' : 'Amounts'}
				</Select.Trigger>
				<Select.Content>
					<Select.Item value="amount" label="Amounts" />
					<Select.Item value="percent" label="Percent" />
				</Select.Content>
			</Select.Root>

			<TransactionFilter bind:filter={controls.txnFilter} disabled={!view.isFlow} />

			<Button
				variant={controls.taxOnly && view.isFlow ? 'default' : 'outline'}
				disabled={!controls.taxLens || !view.isFlow}
				aria-pressed={controls.taxOnly}
				title={controls.taxLens
					? 'Show only taxable income and taxes in flow views. Choose Yearly for the tax rate.'
					: 'Apply a saved view that defines taxable income and tax categories'}
				onclick={() => (controls.taxOnly = !controls.taxOnly)}
			>
				<IconReceiptTax size={16} />Taxes only
			</Button>

			<Button
				variant={controls.showAverage ? 'default' : 'outline'}
				disabled={controls.presentation === 'overview' || controls.kind !== 'bar'}
				aria-label="14-day average"
				aria-pressed={controls.showAverage}
				title="Trailing 14 calendar days of visible series. Flows scale to the selected days in each bucket; running totals retain this range's baseline. Unavailable observations remain gaps."
				onclick={() => (controls.showAverage = !controls.showAverage)}
			>
				<IconChartLine size={16} />14-day average
			</Button>
		{/if}
	</div>

	{#if showRewards}
		<RewardChart
			data={rewardData}
			loading={rewardsLoading}
			failed={rewardsError}
			dateStart={viewState.dateStart}
			dateEnd={viewState.dateEnd}
			bucket={controls.bucket}
			hideAmounts={controls.hideAmounts}
			bind:filters={controls.rewardFilters}
			logoFor={(id) => accounts.find((a) => a.id === id)?.logo}
			{chartRange}
		/>
	{:else}
		{#if view.excludedCategory || view.categoryExclusionUnavailable}
			<Button
				variant="outline"
				size="sm"
				class="min-h-9"
				onclick={() => (controls.excludedCategoryId = undefined)}
			>
				Clear category exclusion
			</Button>
		{/if}

		{@render chartRange(spendingFilters)}
		{#if controls.showCashback}
			<p class="text-xs text-muted-foreground" role="status">
				{!cashbackEligible
					? 'To show cashback, choose By category or By trip, Bars, and per-bucket flow.'
					: rewardsLoading
						? 'Loading purchase cashback…'
						: rewardsError || rewardData?.purchaseCashback == null
							? 'Purchase cashback is unavailable. Use Refresh to retry.'
							: !view.cashback?.size
								? rewardData.purchaseCashback.length
									? 'No recorded purchase cashback for these filters.'
									: 'No purchase-level cashback has been recorded. Statement earnings are in Rewards.'
								: 'Diagonal stripes show recorded purchase cashback.'}
			</p>
		{/if}
		{#if view.categoryExclusionUnavailable}
			<p class="text-sm text-muted-foreground" role="status">
				The excluded category is unavailable in the spending catalog.
			</p>
		{:else if controls.presentation === 'overview'}
			<section
				aria-label={view.title}
				class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6"
			>
				{#each view.summary as row (row.key)}
					{@const account =
						groupBy === 'account' ? accounts.find((a) => a.id === row.key) : undefined}
					{@const coverage = account
						? data.coverage.find((c) => c.account_id === account.id)
						: undefined}
					{@const share = shareOf(row.value)}
					<article
						class="flex min-w-0 flex-col gap-1 rounded-md border p-2"
						class:opacity-60={row.value === null && view.isFlow}
						title={row.value === null
							? !view.isFlow && coverage
								? coverageText(coverage).details
								: undefined
							: controls.hideAmounts || share === null
								? undefined
								: `${money(row.value)} · ${formatShare(share)}`}
					>
						<div class="flex items-start gap-2 text-xs">
							{#if iconFor(row.key) && (groupBy === 'account' || groupBy === 'bank')}<img
									src={iconFor(row.key)}
									alt=""
									class="size-5 shrink-0 rounded-sm bg-white p-0.5"
								/>
							{:else if iconFor(row.key)}<span
									class="series-icon mt-0.5 shrink-0"
									style:mask-image={`url("${iconFor(row.key)}")`}
									aria-hidden="true"
								></span>{:else}{@const Icon = iconComponent(row.key)}<Icon
									size={16}
									class="shrink-0"
								/>{/if}
							<span class="break-words font-medium">
								{labelFor(
									row.key,
									view.isFlow ? viewState.dateStart : viewState.dateEnd,
									viewState.dateEnd
								)}
							</span>
						</div>
						<div class="text-lg font-semibold tabular-nums">
							{row.value === null
								? view.isFlow
									? money(0)
									: 'Unavailable'
								: percent && share !== null
									? controls.hideAmounts
										? 'Hidden'
										: formatShare(share)
									: money(row.value)}
						</div>
						{#if percent && share !== null}
							<div class="h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
								<div class="h-full rounded-full bg-primary" style:width={`${share * 100}%`}></div>
							</div>
						{/if}
						<p class="text-xs text-muted-foreground">
							{#if account?.closed}Closed ·
							{/if}
							{#if view.isFlow}{row.value === null ? 'No categorized activity' : view.title}
							{:else if depositAsOf(row.key) !== undefined}Not spendable{depositAsOf(row.key)
									? ` · as of ${depositAsOf(row.key)}`
									: ''}
							{:else if row.value === null}{coverage
									? coverageText(coverage).label
									: 'Not verified'}{#if coverage?.status === 'investment-unvalued' && coverage.reasons.length}{` · ${coverageText(coverage).details}`}{/if}
							{:else if pricedAsOf(row.key)}{pricedAsOf(row.key)}
							{:else if coverage?.asOf}Checked {coverage.asOf.slice(0, 10)}
							{:else}Verified subtotal{/if}
						</p>
					</article>
				{/each}
			</section>
		{:else}
			<BalanceChart
				data={view.data}
				cashback={view.cashback}
				{percent}
				average={view.average}
				averageLabel={view.cumulative
					? view.isFlow
						? 'Average running total'
						: 'Average closing balance'
					: `Average per ${controls.bucket}`}
				markers={controls.showMarkers
					? visibleMarkers(markers, viewState.dateStart, viewState.dateEnd)
					: []}
				hideAmounts={controls.hideAmounts}
				bucket={controls.bucket}
				kind={controls.kind}
				net={view.isFlow || groupBy === 'balance_type'}
				mutedKeys={groupBy === 'balance_type' ? ['liabilities'] : []}
				coveredRange={view.isFlow ? range : undefined}
				{labelFor}
				{iconFor}
				{iconComponent}
				legendKeys={view.keys}
				slotFor={(key) =>
					groupBy === 'category' && key.startsWith('merchant:')
						? view.keys.indexOf(key)
						: paletteKeys.indexOf(groupBy === 'category' ? ownerOf(key) : key)}
				hidden={view.hidden}
				applicable={view.applicable}
				onToggle={toggleSeries}
			/>
		{/if}
		{#if !view.applicable.length}<p class="text-sm text-muted-foreground" role="status">
				No matching data in this date range.
			</p>{/if}
		{#if view.taxYears?.length}
			<section aria-label="Yearly tax rate" class="flex flex-col gap-2">
				<div class="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
					{#each view.taxYears as year (year.year)}
						<article class="flex min-w-0 flex-col gap-1 rounded-md border p-2">
							<div class="text-xs font-medium">{year.year} tax rate</div>
							<div class="text-lg font-semibold tabular-nums">
								{controls.hideAmounts
									? 'Hidden'
									: year.rate === null
										? 'Unavailable'
										: formatShare(year.rate)}
							</div>
							<p class="text-xs text-muted-foreground">
								{money(year.taxes)} taxes{year.refunds ? `, ${money(year.refunds)} refunded` : ''}
								on {money(year.income)} taxable income
							</p>
						</article>
					{/each}
				</div>
				<p class="text-xs text-muted-foreground">
					Recorded taxes less refunds, over recorded taxable income, within the selected dates. A
					refund counts in the year it arrives.
				</p>
			</section>
		{:else if controls.taxOnly && view.isFlow && controls.bucket !== 'year'}
			<p class="text-xs text-muted-foreground" role="status">
				Choose Yearly to see the tax rate for each year.
			</p>
		{/if}

		{#if groupBy === 'trip'}
			{#if tripLoading || !tripData || tripData.unavailable}
				<p class="text-xs text-muted-foreground" role="status">
					{tripLoading
						? 'Loading trip information. Amounts remain in the total.'
						: 'Trip information is unavailable. Refresh to retry; amounts remain in the total.'}
				</p>
			{/if}
			{#if tripSavedAt}<p class="text-xs text-muted-foreground">
					Showing trip information saved {new Date(tripSavedAt).toLocaleString()}.
				</p>{/if}
			{#if tripReadFailed && tripData && !tripData.unavailable}<p
					class="text-xs text-muted-foreground"
					role="status"
				>
					Could not refresh trips. Previous trip information is still shown.
				</p>{/if}
			{#if view.staleTripAssignments.length}
				<details class="rounded-lg border p-3">
					<summary class="cursor-pointer text-sm font-medium">
						Review {view.staleTripAssignments.length} stale trip decisions
					</summary>
					<p class="mt-2 text-xs text-muted-foreground">
						These references no longer match an eligible owned expense. They do not change totals.
					</p>
					<ul class="mt-2 space-y-1 break-all text-xs text-muted-foreground">
						{#each view.staleTripAssignments as assignment (assignment.id)}
							<li>
								<code>
									{assignment.piece_kind === 'share'
										? 'share:' + assignment.share_id
										: 'txn:' + assignment.txn_source + ':' + assignment.txn_source_id}
								</code>
							</li>
						{/each}
					</ul>
				</details>
			{/if}
		{/if}
		{#if view.isFlow && view.uncategorized > 0}
			<p class="text-xs text-muted-foreground" role="status">
				{view.uncategorized.toLocaleString('en-US')} uncategorized {view.uncategorized === 1
					? 'entry omitted'
					: 'entries omitted'} from flows
				{groupBy === 'category'
					? 'in this date range, across all categories'
					: 'within these dates and account filters'}.
			</p>
		{/if}
		{#if markersError}<p class="text-sm text-destructive" role="alert">
				{markersError}
				<button
					class="underline"
					onclick={() => {
						void loadMarkers().catch(() => {
							markersError = 'Markers are unavailable. Try again later.';
						});
					}}
				>
					Retry markers
				</button>
			</p>{/if}
	{/if}
</main>

{#if markersOpen && !controls.hideAmounts}
	<MarkersDialog
		open={markersOpen}
		{markers}
		onSave={saveMarker}
		onDelete={deleteMarker}
		onReload={loadMarkers}
		onClose={() => (markersOpen = false)}
	/>
{/if}
