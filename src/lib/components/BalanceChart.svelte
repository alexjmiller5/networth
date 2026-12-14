<script lang="ts">
	import { onMount } from 'svelte';
	import * as MarkerTooltip from '$lib/components/ui/tooltip';
	import {
		markerBuckets,
		markerText,
		markerLabelBounds,
		assignLane,
		type Marker
	} from '$lib/finance/markers';
	import { cashbackShare, type CashbackBars } from '$lib/finance/cashback';
	import { formatMoney, formatMoneyTick } from '$lib/finance/display';
	import IconHelp from '@tabler/icons-svelte/icons/help';
	import IconChevronRight from '@tabler/icons-svelte/icons/chevron-right';
	import {
		colorForSlot,
		needsNet,
		tooltipTotal,
		rollingAverageDataset
	} from '$lib/finance/chartStyle';
	import {
		Chart,
		LineController,
		LineElement,
		PointElement,
		BarController,
		BarElement,
		LinearScale,
		TimeScale,
		CategoryScale,
		Tooltip,
		Legend,
		Filler,
		type ChartDataset,
		type Plugin
	} from 'chart.js';
	import 'chartjs-adapter-dayjs-4';
	import dayjs from 'dayjs';
	import { averageValue, netTotals, type StackedSeries, type Bucket } from '$lib/finance/series';

	Chart.register(
		LineController,
		LineElement,
		PointElement,
		BarController,
		BarElement,
		LinearScale,
		TimeScale,
		CategoryScale,
		Tooltip,
		Legend,
		Filler
	);

	interface Props {
		markers?: Marker[];
		cashback?: CashbackBars;
		average?: (number | null)[];
		averageLabel?: string;
		hideAmounts?: boolean;
		data: StackedSeries;
		bucket?: Bucket;
		kind?: 'area' | 'bar' | 'line';
		net?: boolean;
		/** Independent observations can have different source dates within a bucket. */
		independent?: boolean;
		mutedKeys?: string[];
		coveredRange?: { start: string; end: string };
		/** Overlay a dashed net-total line on area and line charts with mixed signs. */
		legendKeys: string[];
		hidden: string[];
		applicable: string[];
		onToggle: (key: string) => void;
		labelFor?: (key: string, start?: string, end?: string) => string;
		/** Stable palette slot per series key - keeps an entity's color fixed
		 * when filtering or reordering changes the series array. */
		slotFor?: (key: string) => number;
		/** Icon URL per series key (already tinted) - becomes the legend and
		 * tooltip marker via a canvas point style. */
		iconFor?: (key: string) => string | undefined;
		iconComponent?: (key: string) => typeof IconHelp;
		/** Tooltip and tick formatting; dollars unless a native unit is plotted. */
		format?: (value: number) => string;
		tickFormat?: (value: number) => string;
		ariaLabel?: string;
		/** Series with a breakdown: a click on their bars or legend chevron opens it. */
		drillable?: string[];
		onDrill?: (key: string) => void;
	}
	const {
		markers = [],
		cashback,
		average = [],
		averageLabel,
		data,
		bucket = 'day',
		hideAmounts = false,
		kind = 'bar',
		net = false,
		independent = false,
		mutedKeys = [],
		coveredRange,
		legendKeys,
		hidden,
		applicable,
		onToggle,
		labelFor = (k) => k,
		slotFor,
		iconFor = () => undefined,
		iconComponent = () => IconHelp,
		format,
		tickFormat,
		ariaLabel = 'Financial series for the selected date range',
		drillable = [],
		onDrill
	}: Props = $props();

	let canvas: HTMLCanvasElement;
	let chart: Chart | null = null;
	let markerLabels = $state<
		{ x: number; top: number; left: number; width: number; marker: Marker }[]
	>([]);
	const visibleMarkers = $derived(
		markers.filter((m) => markerBuckets(m, data.dates, bucket) !== null)
	);
	const markerTooltip = (items: { dataIndex: number }[]) =>
		visibleMarkers
			.filter((m) => {
				const bounds = markerBuckets(m, data.dates, bucket)!;
				return items[0]?.dataIndex >= bounds.start && items[0]?.dataIndex <= bounds.end;
			})
			.map((m) => markerText(m, hideAmounts));
	function markerPlugin(chartTheme: ReturnType<typeof readTheme>): Plugin {
		let positions: typeof markerLabels = [];
		let topPadding = 0;
		let refitQueued = false;
		let refits = 0;
		const laneHeight = 26;
		const laneGap = 10;
		const pixel = (c: Chart, i: number) =>
			c.scales.x.getPixelForValue(dayjs(data.dates[i]).valueOf());
		return {
			id: 'eventMarkers',
			resize() {
				refits = 0;
			},
			afterLayout(c) {
				const placed: { lane: number; left: number; right: number }[] = [];
				positions = [];
				for (const marker of [...visibleMarkers].sort((a, b) => a.date.localeCompare(b.date))) {
					const x = pixel(c, markerBuckets(marker, data.dates, bucket)!.start);
					if (x < c.chartArea.left || x > c.chartArea.right) continue;
					const label = hideAmounts ? 'Hidden marker' : marker.title;
					c.ctx.save();
					c.ctx.font = `12px ${getComputedStyle(c.canvas).fontFamily}`;
					const { left, width } = markerLabelBounds(
						x,
						c.ctx.measureText(label).width,
						c.chartArea.left,
						c.chartArea.right
					);
					c.ctx.restore();
					const lane = assignLane(placed, left - laneGap, left + width + laneGap);
					placed.push({ lane, left: left - laneGap, right: left + width + laneGap });
					positions.push({ x, left, width, top: lane * laneHeight + 2, marker });
				}
				markerLabels = positions;
				const needed = positions.length
					? Math.max(...positions.map((p) => p.top)) + laneHeight + 6
					: 0;
				if (needed === topPadding || refitQueued || refits >= 3) return;
				refitQueued = true;
				requestAnimationFrame(() => {
					refitQueued = false;
					if (chart !== c || !c.options.layout) return;
					topPadding = needed;
					refits++;
					c.options.layout.padding = { top: needed };
					c.update('none');
				});
			},
			beforeDatasetsDraw(c) {
				c.ctx.save();
				c.ctx.fillStyle = chartTheme.mutedInk;
				c.ctx.globalAlpha = 0.12;
				const half =
					data.dates.length > 1
						? Math.abs(pixel(c, 1) - pixel(c, 0)) / 2
						: (c.chartArea.right - c.chartArea.left) / 2;
				for (const marker of visibleMarkers.filter((m) => m.end !== null)) {
					const bounds = markerBuckets(marker, data.dates, bucket)!;
					const left = Math.max(c.chartArea.left, pixel(c, bounds.start) - half);
					const right = Math.min(c.chartArea.right, pixel(c, bounds.end) + half);
					c.ctx.fillRect(left, c.chartArea.top, right - left, c.chartArea.bottom - c.chartArea.top);
				}
				c.ctx.restore();
			},
			afterDatasetsDraw(c) {
				c.ctx.save();
				c.ctx.strokeStyle = chartTheme.mutedInk;
				c.ctx.lineWidth = 1;
				c.ctx.setLineDash([4, 4]);
				for (const p of positions) {
					c.ctx.beginPath();
					let y = p.top + 24;
					const lowerLabels = positions
						.filter(
							(other) =>
								other.top > p.top && p.x >= other.left - 2 && p.x <= other.left + other.width + 2
						)
						.sort((a, b) => a.top - b.top);
					for (const label of lowerLabels) {
						c.ctx.moveTo(p.x, y);
						c.ctx.lineTo(p.x, Math.max(y, label.top - 2));
						y = Math.max(y, label.top + 24);
					}
					c.ctx.moveTo(p.x, y);
					c.ctx.lineTo(p.x, c.chartArea.bottom);
					c.ctx.stroke();
				}
				c.ctx.restore();
			}
		};
	}

	const cashbackColumns = $derived(
		cashback?.size
			? data.dates.map((date, index) => {
					const segments = data.series.filter((series) => (series.data[index] ?? 0) < 0);
					const spending = segments.reduce((sum, series) => sum - series.data[index]!, 0);
					const purchases = segments.flatMap((series) => cashback.get(series.key)?.get(date) ?? []);
					return {
						spending,
						purchases,
						amount: purchases.reduce((sum, purchase) => sum + purchase.cashback, 0)
					};
				})
			: []
	);
	const formatPercent = new Intl.NumberFormat('en-US', {
		style: 'percent',
		maximumFractionDigits: 2
	}).format;
	function cashbackPlugin(ink: string, surface: string): Plugin {
		return {
			id: 'cashbackHatching',
			afterDatasetsDraw(c) {
				const { ctx, scales } = c;
				const baseline = scales.y.getPixelForValue(0);
				for (const [index, column] of cashbackColumns.entries()) {
					if (column.amount <= 0) continue;
					const element = c.getDatasetMeta(0).data[index];
					if (!(element instanceof BarElement)) continue;
					const { x, width } = element.getProps(['x', 'width'], true);
					if (x === null || width <= 0) continue;
					const bottom = scales.y.getPixelForValue(-column.spending);
					const height = (bottom - baseline) * cashbackShare(column.amount, column.spending);
					const top = bottom - height;
					const left = x - width / 2;
					const radius = Math.min(3, height, width / 2);
					ctx.save();
					ctx.beginPath();
					ctx.roundRect(left, top, width, height, [0, 0, radius, radius]);
					ctx.clip();
					ctx.fillStyle = surface;
					ctx.globalAlpha = 0.8;
					ctx.fillRect(left, top, width, height);
					ctx.beginPath();
					ctx.rect(left, top, width, height);
					ctx.clip();
					ctx.strokeStyle = ink;
					ctx.globalAlpha = 0.75;
					ctx.lineWidth = 1.4;
					ctx.beginPath();
					for (let offset = -height; offset <= width; offset += 5) {
						ctx.moveTo(left + offset, bottom);
						ctx.lineTo(left + offset + height, top);
					}
					ctx.stroke();
					ctx.restore();
				}
			}
		};
	}

	// Icons as tiny canvases: Chart.js draws image point styles at natural
	// size, so pre-render at legend size; repaint (coalesced into one rAF)
	// when the image lands.
	const iconCanvases = new Map<string, HTMLCanvasElement>();
	let repaintQueued = false;
	function scheduleRepaint(): void {
		if (repaintQueued) return;
		repaintQueued = true;
		requestAnimationFrame(() => {
			repaintQueued = false;
			chart?.update('none');
		});
	}
	function iconCanvas(url: string, tint: string): HTMLCanvasElement {
		const cacheKey = `${url}:${tint}`;
		let c = iconCanvases.get(cacheKey);
		if (c) return c;
		c = document.createElement('canvas');
		c.width = 14;
		c.height = 14;
		iconCanvases.set(cacheKey, c);
		const img = new Image();
		img.onload = () => {
			const ctx = c!.getContext('2d');
			if (ctx) {
				ctx.drawImage(img, 0, 0, 14, 14);
				ctx.globalCompositeOperation = 'source-in';
				ctx.fillStyle = tint;
				ctx.fillRect(0, 0, 14, 14);
			}
			scheduleRepaint();
		};
		img.src = url;
		return c;
	}

	// Chart colors come from the CSS tokens in layout.css, so Chart.js always
	// paints with the palette the current theme resolved.
	function readTheme() {
		const style = getComputedStyle(document.documentElement);
		const token = (name: string): string => style.getPropertyValue(name).trim();
		return {
			series: Array.from({ length: 24 }, (_, i) => i + 1).map((i) => token(`--chart-${i}`)),
			saturation: Number(token('--chart-saturation')),
			lightness: Number(token('--chart-lightness')),
			surface: token('--card'),
			ink: token('--foreground'),
			mutedInk: token('--muted-foreground'),
			gridline: token('--border')
		};
	}

	const money = (v: number): string =>
		hideAmounts ? 'Hidden' : format ? format(v) : formatMoney(v, false);
	const moneyTick = (v: number): string =>
		hideAmounts ? '' : tickFormat ? tickFormat(v) : formatMoneyTick(v, false);

	const tooltipTitle = (items: { dataIndex: number }[]): string => {
		const raw = data.dates[items[0]?.dataIndex ?? -1];
		if (!raw) return '';
		if (bucket === 'year' || bucket === 'month') {
			const label = dayjs(raw).format(bucket === 'year' ? 'YYYY' : 'MMMM YYYY');
			const end = dayjs(raw).endOf(bucket).format('YYYY-MM-DD');
			return coveredRange && (raw < coveredRange.start || end > coveredRange.end)
				? `${label} (partial)`
				: label;
		}
		if (bucket === 'week') return `Week of ${dayjs(raw).format('MMM D, YYYY')}`;
		return dayjs(raw).format('ddd, MMM D, YYYY');
	};

	let theme = $state<ReturnType<typeof readTheme> | null>(null);
	const selectedAverage = $derived(averageValue(data));
	const slots = $derived(new Map(legendKeys.map((key, i) => [key, i])));
	function color(key: string): string {
		if (theme && mutedKeys.includes(key)) return theme.mutedInk;
		return theme
			? colorForSlot(
					slotFor?.(key) ?? slots.get(key) ?? 0,
					theme.series,
					theme.saturation,
					theme.lightness
				)
			: 'currentColor';
	}
	function render(): void {
		if (!canvas || !theme) return;
		const chartTheme = theme;
		chart?.destroy();
		const pointStyle = (key: string) => {
			const url = iconFor(key);
			return url ? iconCanvas(url, color(key)) : 'rectRounded';
		};
		const showNet = kind !== 'bar' && needsNet(data, net);
		// The exact segment under the pointer, not the whole index column the tooltip reads.
		const drillTarget = (event: { native: Event | null }, c: Chart) => {
			const hit = event.native
				? c.getElementsAtEventForMode(event.native, 'nearest', { intersect: true }, true)[0]
				: undefined;
			const key = hit && data.series[hit.datasetIndex]?.key;
			return key && drillable.includes(key) ? key : undefined;
		};

		// The net line lives in its own stack group so the stacked y-scale never
		// adds it to the account bands - it plots the true total.
		const netDataset = showNet
			? [
					{
						label: 'Net',
						type: 'line' as const,
						data: netTotals(data),
						stack: 'net',
						borderColor: chartTheme.ink,
						backgroundColor: chartTheme.ink,
						pointStyle: 'line' as const,
						borderDash: [6, 4],
						borderWidth: 2,
						pointRadius: 0,
						pointHoverRadius: 5,
						pointBorderColor: chartTheme.surface,
						pointBorderWidth: 2,
						fill: false,
						tension: 0.2,
						order: -1
					}
				]
			: [];
		const averageDataset =
			average.length && kind === 'bar'
				? [rollingAverageDataset(average, chartTheme.ink, chartTheme.surface)]
				: [];

		chart = new Chart(canvas, {
			type: kind === 'bar' ? 'bar' : 'line',
			data: {
				labels: data.dates,
				datasets: data.series
					.map((s, i) => ({
						label: labelFor(s.key),
						data: s.data,
						pointStyle: pointStyle(s.key),
						...(kind === 'bar'
							? {
									// neighbors separated by surface, not strokes
									backgroundColor: color(s.key),
									borderColor: chartTheme.surface,
									borderWidth: { top: 2, right: 0, bottom: 0, left: 0 },
									borderRadius: 3,
									borderSkipped: false,
									maxBarThickness: 24
								}
							: {
									fill: kind === 'area' ? 'stack' : false,
									borderColor: color(s.key),
									backgroundColor: color(s.key),
									borderWidth: 2,
									pointRadius: independent ? 5 : 0,
									pointHoverRadius: 5,
									pointBorderColor: chartTheme.surface,
									pointBorderWidth: 2,
									tension: 0.2
								})
					}))
					.concat(netDataset as never[], averageDataset as never[]) as ChartDataset<'bar'>[]
			},
			options: {
				layout: {
					padding: { top: 0 }
				},
				responsive: true,
				maintainAspectRatio: false,
				animation: false,
				interaction: { mode: 'index', intersect: false },
				onClick: (event, _elements, c) => {
					const key = drillTarget(event, c);
					if (key) onDrill?.(key);
				},
				onHover: (event, _elements, c) => {
					c.canvas.style.cursor = drillTarget(event, c) ? 'pointer' : '';
				},
				scales: {
					x: {
						type: 'time',
						stacked: !independent,
						offset: kind === 'bar',
						grid: { display: false },
						border: { color: chartTheme.gridline },
						time: {
							unit: bucket,
							isoWeekday: 1,
							displayFormats: { day: 'MMM D', week: 'MMM D', month: 'MMM YYYY', year: 'YYYY' }
						},
						ticks: {
							color: chartTheme.mutedInk,
							maxRotation: 0,
							autoSkip: true,
							maxTicksLimit: 10,
							font: { size: 12 }
						}
					},
					y: {
						stacked: !independent,
						beginAtZero: true,
						grid: { color: chartTheme.gridline, lineWidth: 1 },
						border: { display: false },
						ticks: {
							color: chartTheme.mutedInk,
							font: { size: 12 },
							callback: (v) => moneyTick(Number(v))
						}
					}
				},
				plugins: {
					legend: {
						display: false,
						position: 'bottom',
						labels: {
							color: chartTheme.ink,
							usePointStyle: true,
							pointStyleWidth: 16,
							boxHeight: 14,
							font: { size: 12 }
						}
					},
					tooltip: {
						filter: (item) =>
							item.dataset.stack === 'average' ||
							Math.round(Math.abs(item.parsed.y ?? 0) * 100) !== 0,
						usePointStyle: true,
						backgroundColor: chartTheme.surface,
						titleColor: chartTheme.ink,
						bodyColor: chartTheme.ink,
						footerColor: chartTheme.mutedInk,
						footerFont: { weight: 'normal' },
						borderColor: chartTheme.gridline,
						borderWidth: 1,
						padding: 10,
						itemSort: (a, b) => (b.parsed.y ?? 0) - (a.parsed.y ?? 0),
						callbacks: {
							beforeBody: markerTooltip,
							title: tooltipTitle,
							label: (item) => {
								const key = data.series[item.datasetIndex]?.key;
								const start = data.dates[item.dataIndex];
								const end =
									bucket === 'year'
										? dayjs(start).endOf('year').format('YYYY-MM-DD')
										: bucket === 'month'
											? dayjs(start).endOf('month').format('YYYY-MM-DD')
											: bucket === 'week'
												? dayjs(start).add(6, 'day').format('YYYY-MM-DD')
												: start;
								return `${key ? labelFor(key, start, end) : item.dataset.label}: ${money(item.parsed.y ?? 0)}`;
							},
							afterBody: (items) => {
								const column = cashbackColumns[items[0]?.dataIndex];
								if (hideAmounts || !column?.purchases.length) return [];
								const { amount, spending, purchases } = column;
								const lines = [
									`Recorded cashback: ${money(amount)} (${formatPercent(amount / spending)} of bar)`
								];
								for (const purchase of purchases.slice(0, 4)) {
									const label =
										purchase.label.length > 32 ? purchase.label.slice(0, 31) + '…' : purchase.label;
									lines.push(`${label}: ${formatPercent(purchase.rate)}`);
								}
								if (purchases.length > 4)
									lines.push(`+${purchases.length - 4} purchases · use a smaller bucket`);
								return lines;
							},
							footer: (items) => {
								if (independent) return [];
								// the Net row already IS the total - don't double-count it
								const total = tooltipTotal(items);
								const i = items[0]?.dataIndex ?? -1;
								const missing = data.series
									.filter((s) => s.data[i] === null && !hidden.includes(s.key))
									.map((s) => labelFor(s.key));
								return [
									`Total: ${money(total)}`,
									...(missing.length ? [`Unavailable: ${missing.join(', ')}`] : [])
								];
							}
						}
					}
				}
			},
			plugins: [
				...(cashback?.size ? [cashbackPlugin(chartTheme.ink, chartTheme.surface)] : []),
				markerPlugin(chartTheme)
			]
		});
	}

	onMount(() => {
		theme = readTheme();
		const observer = new MutationObserver(() => {
			theme = readTheme();
		});
		observer.observe(document.documentElement, {
			attributes: true,
			attributeFilter: ['class', 'style']
		});
		return () => {
			observer.disconnect();
			chart?.destroy();
			chart = null;
		};
	});
	$effect(() => {
		void data;
		void average;
		void bucket;
		void kind;
		void hideAmounts;
		void format;
		void tickFormat;
		void markers;
		void cashback;
		render();
	});
</script>

{#if averageLabel}
	<p class="text-xs text-muted-foreground" role="status">
		{averageLabel}: {selectedAverage === null ? 'Unavailable' : money(selectedAverage!)}
	</p>
{/if}
<div class="relative h-[360px] w-full sm:h-[460px]">
	<canvas bind:this={canvas} aria-label={ariaLabel}></canvas>
	<MarkerTooltip.Provider>
		{#each markerLabels as position (position.marker.id)}
			<MarkerTooltip.Root ignoreNonKeyboardFocus={false}>
				<MarkerTooltip.Trigger
					class="absolute h-6 truncate rounded bg-card px-1 text-center text-xs text-foreground outline-offset-2 focus-visible:outline-2"
					style={`left:${position.left}px;top:${position.top}px;width:${position.width}px`}
					aria-label={markerText(position.marker, hideAmounts)}
				>
					{hideAmounts ? 'Hidden marker' : position.marker.title}
				</MarkerTooltip.Trigger>
				<MarkerTooltip.Content class="block max-w-xs wrap-break-word">
					{markerText(position.marker, hideAmounts)}
				</MarkerTooltip.Content>
			</MarkerTooltip.Root>
		{/each}
	</MarkerTooltip.Provider>
</div>

<div
	class="mt-3 flex max-h-48 flex-wrap justify-center gap-x-3 gap-y-1 overflow-y-auto"
	aria-label="Chart legend"
>
	{#each legendKeys as key (key)}
		<span class="flex max-w-full items-center">
			<button
				type="button"
				class="flex min-h-9 max-w-full items-center gap-1.5 rounded px-1 text-xs disabled:opacity-40"
				aria-pressed={!hidden.includes(key)}
				disabled={!applicable.includes(key)}
				onclick={() => onToggle(key)}
				title={applicable.includes(key)
					? `Toggle ${labelFor(key)}`
					: `${labelFor(key)}: no data in this view`}
			>
				{#if iconFor(key)}<span
						class="series-icon"
						style:color={color(key)}
						style:mask-image={`url("${iconFor(key)}")`}
						aria-hidden="true"
					></span>{:else}{@const Icon = iconComponent(key)}<Icon
						size={16}
						color={color(key)}
					/>{/if}
				<span class:line-through={hidden.includes(key)} class="break-words text-left"
					>{labelFor(key)}</span
				>
			</button>
			{#if onDrill && drillable.includes(key)}<button
					type="button"
					class="-ml-1 flex h-9 w-7 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground disabled:opacity-40"
					disabled={!applicable.includes(key)}
					aria-label={`Show the ${labelFor(key)} breakdown`}
					title={`Show the ${labelFor(key)} breakdown`}
					onclick={() => onDrill(key)}><IconChevronRight size={14} /></button
				>{/if}
		</span>
	{/each}
</div>
