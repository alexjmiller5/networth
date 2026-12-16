// Run against an owned synthetic browser target, never a production page:
// bun scripts/test-dashboard.mjs <CDP page websocket> <local dev URL>
import assert from 'node:assert/strict';
const [socketUrl, url] = process.argv.slice(2);
if (!socketUrl || !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/$/.test(url ?? '')) {
	throw new Error('Provide a CDP page websocket and a local dev URL');
}
const socket = new WebSocket(socketUrl);
await new Promise((resolve) => socket.addEventListener('open', resolve, { once: true }));
let seq = 0;
const pending = new Map();
socket.addEventListener('message', ({ data }) => {
	const message = JSON.parse(data);
	if (message.id) {
		const callback = pending.get(message.id);
		pending.delete(message.id);
		callback?.(message);
	}
});
function send(method, params = {}) {
	return new Promise((resolve, reject) => {
		const id = ++seq;
		pending.set(id, (message) => (message.error ? reject(message.error) : resolve(message.result)));
		socket.send(JSON.stringify({ id, method, params }));
	});
}
async function evaluate(expression) {
	const result = await send('Runtime.evaluate', {
		expression,
		returnByValue: true,
		awaitPromise: true
	});
	if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
	return result.result.value;
}
async function until(expression) {
	for (let attempt = 0; attempt < 100; attempt++) {
		try {
			if (await evaluate(expression)) return;
		} catch (error) {
			if (!/navigated|context.*destroyed|Cannot find context/i.test(error.message ?? ''))
				throw error;
		}
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	throw new Error(`Timed out: ${expression}`);
}
async function click(selector) {
	await until(`document.querySelector(${JSON.stringify(selector)})`);
	await evaluate(`(async () => {
		document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'nearest', behavior:'instant'});
		await new Promise(resolve => requestAnimationFrame(resolve));
	})()`);
	await until(`(() => {
		const element = document.querySelector(${JSON.stringify(selector)});
		const r = element.getBoundingClientRect();
		return element.contains(document.elementFromPoint(r.x+r.width/2, r.y+r.height/2));
	})()`);
	const rect = await evaluate(
		`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`
	);
	await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...rect });
	await send('Input.dispatchMouseEvent', {
		type: 'mousePressed',
		button: 'left',
		buttons: 1,
		clickCount: 1,
		...rect
	});
	await send('Input.dispatchMouseEvent', {
		type: 'mouseReleased',
		button: 'left',
		buttons: 0,
		clickCount: 1,
		...rect
	});
}

const moneyChart = 'canvas[aria-label^="Financial series"]';
const rewardChart = '[aria-label="Reward chart"] canvas';
const mode = '[aria-label="Chart data"]';
const presets = [
	{
		id: 'balances',
		name: 'Balances',
		description: '',
		measure: 'balances',
		groupBy: 'balance_type',
		bucket: 'month',
		dashboard: { order: 1 }
	},
	{
		id: 'spending',
		name: 'Spending',
		description: '',
		measure: 'spending',
		groupBy: 'category',
		bucket: 'month',
		dashboard: { order: 2 }
	},
	{
		id: 'rewards',
		name: 'Rewards',
		description: '',
		measure: 'balances',
		groupBy: 'account',
		bucket: 'month',
		dashboard: { order: 3, centsPerPoint: 1 }
	}
];
const rewardSnapshot = (amount, date) => ({
	basis: 'available',
	status: 'available',
	selected: { exact_amount: amount, source_date: date, period_start: null }
});
const rewards = {
	legacyBalances: [],
	cashRewards: [
		{ componentId: 'example-points', date: '2030-01-20', amount: 7, kind: 'regular' },
		{ componentId: 'travel-points', date: '2030-01-21', amount: 5, kind: 'bonus' }
	],
	purchaseCashback: [
		{
			source: 'example',
			sourceId: 'purchase',
			componentId: 'example-points',
			date: '2030-01-20',
			amount: 3
		},
		{
			source: 'example',
			sourceId: 'second-purchase',
			componentId: 'example-points',
			date: '2030-01-20',
			amount: 4
		}
	],
	programs: [
		{
			id: 'example-program',
			label: 'Example Cash',
			account_id: 'card',
			provider: 'Example bank',
			components: [
				{
					id: 'example-points',
					role: 'cash_reward',
					unit: 'USD',
					currency: 'USD',
					balanceGroups: [{ basis: 'available', status: 'available' }],
					balanceHistory: [rewardSnapshot('125', '2030-01-20')],
					balances: [
						{
							id: 'first',
							basis: 'available',
							exact_amount: '125',
							source_date: '2030-01-20',
							scraped_at: '2030-01-21T00:00:00Z',
							supersedes_id: null
						}
					],
					diagnostics: [],
					events: []
				}
			]
		},
		{
			id: 'travel-program',
			account_id: 'travel',
			provider: 'Bank of America',
			label: 'BofA Travel Rewards',
			components: [
				{
					id: 'travel-points',
					role: 'redeemable',
					unit: 'points',
					currency: null,
					balanceGroups: [],
					balances: [],
					events: [],
					diagnostics: []
				}
			]
		},
		{
			id: 'points-program',
			account_id: 'points',
			provider: 'Example bank',
			label: 'Ordinary Points',
			components: [
				{
					id: 'ordinary-points',
					balanceHistory: [
						rewardSnapshot('5000', '2030-01-20'),
						rewardSnapshot('6000', '2030-02-01')
					],
					role: 'redeemable',
					unit: 'points',
					currency: null,
					balanceGroups: [],
					balances: [],
					events: [],
					diagnostics: []
				}
			]
		}
	]
};
async function choose(label) {
	await click(mode);
	const option = `[role="option"][data-value="${label}"]`;
	await until(`document.querySelector(${JSON.stringify(option)})`);
	await click(option);
}
let injection;
try {
	await send('Page.enable');
	await send('Page.bringToFront');
	await send('Page.navigate', { url: 'about:blank' });

	await send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'all' });
	({ identifier: injection } = await send('Page.addScriptToEvaluateOnNewDocument', {
		source: `
      const initial = { hideAmounts: true, bucket: 'week', activePreset: 'ALL' };
      if (!localStorage.getItem('networth-ui')) localStorage.setItem('networth-ui', JSON.stringify(initial));
      window.rewardReads = 0;
      window.financeReads = 0;
			window.hatches = [];
			window.netOverlayPainted = new WeakSet();
			window.testMouse = null;
			addEventListener("mousemove", (event) => { window.testMouse = [event.clientX,event.clientY,event.target.tagName]; }, true);
			window.chartText = [];
			const draw = CanvasRenderingContext2D.prototype;
			const oldRect = draw.rect, oldStroke = draw.stroke, oldText = draw.fillText;
			const oldBegin = draw.beginPath, oldMove = draw.moveTo, oldLine = draw.lineTo, oldClear = draw.clearRect;
			const oldDash = draw.setLineDash;
			draw.setLineDash = function(dash) {
				if (dash.length === 2 && dash[0] === 6 && dash[1] === 4) window.netOverlayPainted.add(this.canvas);
				return oldDash.apply(this, arguments);
			};
			draw.clearRect = function() {
				if (this.canvas.getAttribute('aria-label')?.startsWith('Financial series')) window.hatches = [];
				window.netOverlayPainted.delete(this.canvas);
				return oldClear.apply(this, arguments);
			};
			draw.beginPath = function() {
				this.testDirections = [];
				return oldBegin.apply(this, arguments);
			};
			draw.moveTo = function(x, y) {
				this.testLineStart = { x, y };
				return oldMove.apply(this, arguments);
			};
			draw.lineTo = function(x, y) {
				const from = this.testLineStart;
				if (from && from.x !== x && from.y !== y)
					this.testDirections.push(Math.sign((y - from.y) / (x - from.x)));
				this.testLineStart = { x, y };
				return oldLine.apply(this, arguments);
			};
			draw.rect = function(x, y, w, h) {
				this.testRect = { x, y, w, h };
				return oldRect.apply(this, arguments);
			};
			draw.stroke = function() {
				if (this.globalAlpha === 0.75 && this.testRect) window.hatches.push({ ...this.testRect, directions: this.testDirections });
				return oldStroke.apply(this, arguments);
			};
			draw.fillText = function(text) {
				window.chartText.push(text);
				return oldText.apply(this, arguments);
			};
      const originalFetch = window.fetch;
      window.fetch = async (input, options) => {
        const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
        if (path === '/api/finance') {
          window.financeReads++;
          if (sessionStorage.getItem('test-delay-finance')) {
            await new Promise(resolve => { window.releaseFinance = resolve; });
          }
          if (sessionStorage.getItem('test-fail-finance')) return new Response(null, { status: 503 });
          return Response.json({
          accounts: [
            { id: 'card', bank: 'Example bank', name: 'Example card', type: 'credit_card', currency: 'USD' },
            { id: 'checking', bank: 'Example bank', name: 'Example checking', type: 'checking', currency: 'USD' }
          ],
          txns: [{ source: 'example', source_id: 'purchase', date: '2030-01-20', amount: -100,
            account_id: 'card', name: 'Example store', category: 'Travel', categoryKind: 'spending' },
            { source: 'example', source_id: 'second-purchase', date: '2030-01-20', amount: -100,
              account_id: 'card', name: 'Example cafe', category: 'Food', categoryKind: 'spending' },
            { account_id: 'checking', date: '2030-01-20', amount: 300, synthetic: true }],
          categories: [
            { id: 'travel', name: 'Travel', kind: 'spending', icon: '', sort: 0 },
            { id: 'food', name: 'Food', kind: 'spending', icon: '', sort: 1 },
            { id: 'dining', name: 'Dining', parentId: 'food', kind: 'spending', icon: '', sort: 2 }],
          coverage: [
            {account_id:'card', asOf:'2030-01-20T16:00:00Z', status:'verified', basis:'money', reasons:[]},
            {account_id:'checking', asOf:'2030-01-20T16:00:00Z', status:'verified', basis:'money', reasons:[]},
            {account_id:'older-account', asOf:'2030-01-08T16:00:00Z', status:'verified', basis:'money', reasons:[]},
            {account_id:'latest-account', asOf:'2030-02-01T18:00:00Z', valuedAsOf:'2030-02-13', status:'verified', basis:'money', reasons:[]},
            {account_id:'unreviewed-account', asOf:null, status:'unverified', basis:'money', reasons:[]}
          ],
          points: [
            { program: 'Example legacy points', points: 25, scrapedAt: '2030-01-01' },
            { program: 'Example legacy points', points: 50, scrapedAt: '2030-02-01' }
          ]
          });
        }
        if (path === '/api/views') {
 const views=JSON.parse(sessionStorage.getItem('test-server-views')||'null')??${JSON.stringify(presets.slice(0, 2).map((p) => ({ id: p.id, name: p.name, partial: true, filters: { chartData: 'money', measure: p.measure === 'balances' ? 'balances' : 'activity', flows: ['spending'], groupBy: p.groupBy, bucket: p.bucket } })))};
 if(!options?.body)return Response.json(views);
 const row=JSON.parse(options.body);
 if(options.method==='POST')views.push(row);
 if(options.method==='PUT')views[views.findIndex(v=>v.id===row.id)]=row;
 if(options.method==='DELETE')views.splice(views.findIndex(v=>v.id===row.id),1);
 sessionStorage.setItem('test-server-views',JSON.stringify(views));
 return Response.json({id:row.id});
 }
        if (path === '/api/markers') return Response.json({ markers: [
          {id:'marker-1', date:'2030-01-20', end:null, title:'Example event'},
          {id:'marker-2', date:'2030-01-20', end:'2030-01-22', title:'Overlapping event'}
        ] });
        if (path === '/api/rewards') { window.rewardReads++; if (sessionStorage.getItem('test-cache-rewards')) return new Response(null, { status: 503 }); return Response.json(sessionStorage.getItem('test-no-purchase-cashback') ? {...${JSON.stringify(rewards)}, purchaseCashback: []} : ${JSON.stringify(rewards)}); }
        if (path.startsWith('/api/')) throw new Error('Unexpected API request: ' + path);
        return originalFetch(input, options);
      };
    `
	}));
	await send('Emulation.setDeviceMetricsOverride', {
		width: 390,
		height: 844,
		deviceScaleFactor: 1,
		mobile: false
	});
	await send('Page.navigate', { url });
	await until(`document.querySelector(${JSON.stringify(moneyChart)})`);
	const actionsAboveDates = `(() => {
		const refresh = [...document.querySelectorAll('button')].find((button) => button.innerText.trim() === 'Refresh');
		const endDate = document.querySelector('[aria-label="Pick end date"]');
		const controls = document.querySelector('[aria-label="Reward chart controls"]') ?? document.querySelector('[aria-label="Chart controls"]');
		const row = refresh.parentElement.getBoundingClientRect();
		const date = endDate.getBoundingClientRect();
		return row.top >= controls.getBoundingClientRect().bottom && row.bottom <= date.top &&
			Math.abs(refresh.getBoundingClientRect().right - date.right) < 2;
	})()`;
	assert.ok(
		await evaluate(actionsAboveDates),
		'Money actions sit below the filters and above the right date picker'
	);
	await send('Emulation.setDeviceMetricsOverride', {
		width: 1280,
		height: 900,
		deviceScaleFactor: 1,
		mobile: false
	});
	await until('innerWidth === 1280');
	assert.ok(
		await evaluate(`(() => {
		const account = document.querySelector('[aria-label="Accounts"]').getBoundingClientRect();
		const actions = document.querySelector('[aria-label="Chart actions"]').getBoundingClientRect();
		return Math.abs(account.top - actions.top) < 2 && account.right < actions.left;
	})()`),
		'Filters and actions share the same desktop row'
	);
	await send('Emulation.setDeviceMetricsOverride', {
		width: 390,
		height: 844,
		deviceScaleFactor: 1,
		mobile: false
	});
	await until('innerWidth === 390');

	const updated = '[aria-label^="Last updated"]';
	assert.equal(
		await evaluate(`document.querySelector(${JSON.stringify(updated)})?.textContent?.trim()`),
		'Last updated 2030-02-01',
		'Most recent finance review date, independent of market prices'
	);
	await click(updated);
	await until(
		"document.body.innerText.includes('Older-account') || document.body.innerText.includes('older-account')"
	);
	assert.match(await evaluate('document.body.innerText'), /older-account[^]*2030-01-08/);
	assert.match(await evaluate('document.body.innerText'), /unreviewed-account[^]*No review date/);
	await click(updated);
	assert.equal(
		await evaluate(`!!document.querySelector(${JSON.stringify(mode)})`),
		true,
		'Money and Rewards share a chart selector'
	);
	assert.equal(await evaluate('window.rewardReads'), 0, 'Money does not fetch the Rewards chart');
	assert.equal(
		await evaluate(
			`!!document.querySelector('a[href="/benefits"],a[href="/investments"],a[href="/rewards"],#benefits-details,#investments-details')`
		),
		false
	);
	assert.doesNotMatch(
		await evaluate('document.body.innerText'),
		/Points · all programs|Balance coverage · selected accounts|Statement reward return|Choose a question/
	);
	const markers = 'button[aria-label*="Hidden marker"]';
	await until(`document.querySelectorAll(${JSON.stringify(markers)}).length === 2`);
	assert.equal(
		await evaluate(`document.querySelector('[aria-label="Markers in view"]') === null`),
		true,
		'Chart markers have no separate list below the chart'
	);
	assert.ok(
		await evaluate(
			`new Set([...document.querySelectorAll(${JSON.stringify(markers)})].map(node => node.style.top)).size === 2`
		),
		'Overlapping markers use different lanes'
	);
	const markerButton = '[aria-label="Chart actions"] button[aria-pressed]:first-child';
	await click(markerButton);
	await until(`!document.querySelector(${JSON.stringify(markers)})`);
	await click(markerButton);
	await until(`document.querySelectorAll(${JSON.stringify(markers)}).length === 2`);
	assert.equal(
		await evaluate(`document.querySelector('[aria-label="Transaction filter"]').offsetHeight`),
		await evaluate(`document.querySelector('[aria-label="Group by"]').offsetHeight`)
	);
	assert.equal(
		await evaluate(
			`document.querySelector('[aria-label="Chart controls"]').firstElementChild.textContent.trim()`
		),
		'Saved views'
	);
	await until(`document.querySelector('[aria-label="Money measure"]')`);
	const shared = await evaluate(
		`['Date range', 'Bucket'].map(label => document.querySelector('[aria-label="'+label+'"]').innerText)`
	);
	async function selectOption(label, value) {
		await click(`[aria-label="${label}"]`);
		const option = `[role="option"][data-value="${value}"]`;
		await until(`document.querySelector(${JSON.stringify(option)})`);
		await click(option);
	}
	await selectOption('Accounts', 'closed');
	await click('button[data-popover-trigger]:not([aria-label])');
	await until(`document.querySelector('[aria-label="View name"]')`);
	await click('[aria-label="View name"]');
	await send('Input.insertText', { text: 'Closed weekly' });
	await click('form:has([aria-label="View name"]) button[type="submit"]');
	await until(
		`document.querySelector('[aria-label="Saved views"]')?.innerText.includes('Closed weekly')`
	);
	await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
	await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
	await selectOption('Accounts', 'open');
	await selectOption('Bucket', 'month');
	const previousPage = await evaluate('performance.timeOrigin');
	await send('Page.reload');
	await until(`performance.timeOrigin !== ${previousPage}`);
	await until(`document.querySelector('[aria-label="Bucket"]')?.innerText.trim() === 'Daily'`);
	await click('button[data-popover-trigger]:not([aria-label])');
	await until(
		`document.querySelector('[aria-label="Saved views"]')?.innerText.includes('Closed weekly')`
	);
	assert.deepEqual(await evaluate("Object.keys(JSON.parse(localStorage.getItem('networth-ui')))"), [
		'hideAmounts'
	]);
	assert.equal(await evaluate("localStorage.getItem('networth-saved-views')"), null);
	await click('[aria-label="Saved views"] li:last-child button:first-child');
	await until(
		`document.querySelector('[aria-label="Accounts"]')?.innerText.trim() === 'Closed accounts'`
	);
	assert.equal(
		await evaluate(`document.querySelector('[aria-label="Bucket"]').innerText.trim()`),
		'Weekly'
	);
	const chartStyle = (selector) =>
		evaluate(`(() => {
		const canvas = document.querySelector(${JSON.stringify(selector)});
		const { width, height } = canvas.getBoundingClientRect();
		return { width, height, background: getComputedStyle(canvas.parentElement.parentElement).backgroundColor };
	})()`);
	const moneyStyle = await chartStyle(moneyChart);
	await choose('rewards');
	await until(`document.querySelector(${JSON.stringify(rewardChart)})`);
	assert.equal(await evaluate('location.pathname'), '/');
	assert.equal(await evaluate('document.querySelectorAll("canvas").length'), 1);
	assert.equal(await evaluate('window.rewardReads'), 1);
	assert.match(await evaluate('document.body.innerText'), /All cash accounts · cash rewards/);
	assert.ok(
		await evaluate(actionsAboveDates),
		'Rewards actions sit below the filters and above the right date picker'
	);
	assert.deepEqual(
		await chartStyle(rewardChart),
		moneyStyle,
		'Rewards and Money use the same plot surface and size'
	);
	assert.match(await evaluate('document.body.innerText'), /Show amounts/);
	assert.deepEqual(
		await evaluate(
			`['Date range', 'Bucket'].map(label => document.querySelector('[aria-label="'+label+'"]').innerText)`
		),
		shared
	);
	assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'), 'fits at 390px');
	if (process.env.NETWORTH_TEST_SCREENSHOT) {
		const image = await send('Page.captureScreenshot', { format: 'png' });
		await Bun.write(process.env.NETWORTH_TEST_SCREENSHOT, Buffer.from(image.data, 'base64'));
	}
	await click('[aria-label="Cash rewards accounts"]');
	await until(`document.querySelectorAll('[role="menuitemcheckbox"]').length === 2`);
	assert.deepEqual(
		await evaluate(
			`[...document.querySelectorAll('[role="menuitemcheckbox"]')].map(node => node.innerText.trim())`
		),
		['Example Cash', 'BofA Travel Rewards']
	);
	await evaluate(
		`document.querySelectorAll('[role="menuitemcheckbox"]')[1].setAttribute('data-test-cash-account', '')`
	);
	await click('[data-test-cash-account]');
	await until(
		`document.querySelector('[aria-label="Cash rewards accounts"]').innerText.includes('Example Cash')`
	);
	await click('[data-test-cash-account]');
	await until(
		`document.querySelector('[aria-label="Cash rewards accounts"]').innerText.includes('All cash accounts')`
	);
	await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
	await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape' });
	await click('button[title="Toggle Cash bonuses"]');
	await until(
		`document.querySelector('button[title="Toggle Cash bonuses"]')?.getAttribute('aria-pressed') === 'false'`
	);
	await click('button[title="Toggle Cash bonuses"]');
	await until(
		`document.querySelector('button[title="Toggle Cash bonuses"]')?.getAttribute('aria-pressed') === 'true'`
	);

	await choose('money');
	await until(`document.querySelector(${JSON.stringify(moneyChart)})`);
	assert.equal(await evaluate('document.querySelectorAll("canvas").length'), 1);
	await choose('rewards');
	await until(`document.querySelector(${JSON.stringify(rewardChart)})`);
	assert.equal(await evaluate('window.rewardReads'), 1, 'Switching back uses loaded observations');
	await choose('money');
	await selectOption('Accounts', 'all');
	await selectOption('Group by', 'category');
	await until(
		`document.querySelector('[aria-label="Money measure"]').textContent.includes('Net flow')`
	);
	await evaluate(
		`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Show amounts').click()`
	);
	await evaluate(
		`[...document.querySelectorAll('button')].find(b => b.innerText.trim() === 'Cashback').click()`
	);
	await until('window.hatches.length > 0');
	assert.equal(await evaluate('window.hatches.length'), 1, 'One stripe band per stacked bar');
	assert.deepEqual(
		await evaluate('[...new Set(window.hatches[0].directions)]'),
		[-1],
		'Stripes rise to the right'
	);
	const point = await evaluate(`(async () => {
		const canvas = document.querySelector(${JSON.stringify(moneyChart)});
		canvas.scrollIntoView({block: 'center', behavior: 'instant'});
		await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		const chart = canvas.getBoundingClientRect();
		const hatch = window.hatches.at(-1);
		return {x: chart.left + hatch.x + hatch.w/2, y: chart.top + chart.height/2};
	})()`);
	await until(
		`document.elementFromPoint(${point.x}, ${point.y}) === document.querySelector(${JSON.stringify(moneyChart)})`
	);
	await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
	try {
		await until(`window.chartText.includes('Recorded cashback: $7.00 (3.5% of bar)')`);
	} catch (error) {
		console.error({
			point,
			actualMouse: await evaluate('window.testMouse'),
			lastCanvasText: await evaluate('window.chartText.slice(-30)')
		});
		throw error;
	}
	assert.ok(await evaluate(`window.chartText.includes('Example store: 3%')`));
	assert.ok(await evaluate(`window.chartText.includes('Example cafe: 4%')`));

	await evaluate("sessionStorage.setItem('test-no-purchase-cashback', 'yes')");
	await evaluate(
		"localStorage.setItem('networth-ui',JSON.stringify({showCashback:true,groupBy:'category',measure:'activity',activePreset:'ALL',bucket:'week'}))"
	);
	const cashbackPage = await evaluate('performance.timeOrigin');
	await send('Page.reload');
	await until(
		`performance.timeOrigin !== ${cashbackPage} && document.body.innerText.includes('No purchase-level cashback has been recorded. Statement earnings are in Rewards.')`
	);
	await evaluate("sessionStorage.removeItem('test-no-purchase-cashback')");

	await choose('rewards');
	await until(`document.querySelector(${JSON.stringify(rewardChart)})`);
	await evaluate("sessionStorage.setItem('test-cache-rewards', 'yes')");
	await evaluate(
		"localStorage.setItem('networth-ui',JSON.stringify({chartData:'rewards',activePreset:'ALL',bucket:'week'}))"
	);
	const rewardPage = await evaluate('performance.timeOrigin');
	await send('Page.reload');
	await until(
		`performance.timeOrigin !== ${rewardPage} && window.rewardReads === 1 && document.querySelector(${JSON.stringify(rewardChart)})`
	);
	assert.doesNotMatch(await evaluate('document.body.innerText'), /Showing saved rewards data from/);

	const presetButtons = '[aria-label="Saved views"]';
	const savedViewsTrigger = 'button[data-popover-trigger]:not([aria-label])';
	assert.equal(
		await evaluate(`!!document.querySelector(${JSON.stringify(presetButtons)})`),
		false,
		'Preset controls stay inside the closed Saved views menu'
	);
	async function applyPreset(index) {
		await click(savedViewsTrigger);
		await until(
			`document.querySelector(${JSON.stringify(presetButtons)})?.closest('[data-popover-content]')`
		);
		assert.deepEqual(
			await evaluate(
				`[...document.querySelectorAll(${JSON.stringify(presetButtons + ' li button:first-child')})].map(b=>b.textContent.trim())`
			),
			['Balances', 'Spending', 'Closed weekly']
		);
		assert.ok(
			await evaluate(
				`document.querySelector('[aria-label="Saved views"]')?.textContent.includes('Closed weekly')`
			)
		);
		await click(`${presetButtons} li:nth-child(${index}) button:first-child`);
		await until(`!document.querySelector(${JSON.stringify(presetButtons)})`);
	}
	await applyPreset(1);
	await until(
		`document.querySelector('[aria-label="Group by"]').textContent.includes('By balance type')`
	);
	await until(
		`document.querySelector('button[title="Toggle Liabilities"]') && document.querySelector('button[title="Toggle Cash"]')`
	);
	const summary = 'header [title^="Sum of the visible"]';
	assert.equal(
		await evaluate(`!!document.querySelector(${JSON.stringify(summary)})`),
		false,
		'Money header has no amount or balance subtotal caption'
	);
	const netOverlay = `window.netOverlayPainted.has(document.querySelector(${JSON.stringify(moneyChart)}))`;
	assert.equal(await evaluate(netOverlay), false, 'Stacked bars do not draw the dashed net line');
	assert.equal(
		await evaluate(
			`!!document.querySelector('[aria-label^="Show the "][aria-label$=" breakdown"]')`
		),
		false
	);
	await selectOption('Balance type', 'cash');
	await until(
		`document.querySelector('button[title="Toggle Cash"]') && !document.querySelector('button[title="Toggle Liabilities"]')`
	);
	await selectOption('Balance type', 'all');
	await selectOption('View', 'line');
	await until(netOverlay);
	await selectOption('View', 'bar');
	await until(`!(${netOverlay})`);
	await applyPreset(2);
	await until(`document.querySelector('[aria-label="Bucket"]').textContent.includes('Monthly')`);
	await selectOption('Category breakdown', 'food');
	await until(
		`document.querySelector('[aria-label="Category breakdown"]').textContent.includes('Food')`
	);
	await selectOption('Category breakdown', '*');
	await selectOption('Money measure', 'income');
	await until(
		`document.querySelector('[aria-label="Money measure"]').textContent.includes('Income')`
	);
	await selectOption('Money measure', 'spending');
	await selectOption('Bucket', 'year');
	await selectOption('Group by', 'account');
	await until(
		`document.querySelector('[aria-label="Money measure"]').textContent.includes('Spending')`
	);
	assert.equal(
		await evaluate(`!!document.querySelector(${JSON.stringify(summary)})`),
		false,
		'Spending header also omits the amount summary'
	);
	await choose('rewards');
	await selectOption('Measure', 'balances');
	await until(`document.querySelector('[aria-label="Available reward balances"] canvas')`);
	assert.equal(await evaluate('document.querySelectorAll("canvas").length'), 1);
	assert.ok(
		await evaluate(
			`document.querySelector('[aria-label="Date range"]').textContent.includes('ALL')`
		),
		'Presets preserve the date range'
	);
	assert.ok(
		await evaluate(
			`document.querySelector('[aria-label="Available reward balances"]').innerText.includes('1¢ per point')`
		)
	);
	await until(
		`document.querySelector('button[title="Toggle Ordinary Points"]') && document.querySelector('button[title="Toggle Example Cash"]')`
	);
	await click('button[title="Toggle Ordinary Points"]');
	await until(
		`document.querySelector('button[title="Toggle Ordinary Points"]').getAttribute('aria-pressed') === 'false'`
	);
	assert.ok(await evaluate('document.documentElement.scrollWidth <= innerWidth'));

	await choose('money');
	await evaluate("sessionStorage.setItem('test-delay-finance', 'yes')");
	const before = await evaluate('performance.timeOrigin');
	await send('Page.reload');
	await until(
		`performance.timeOrigin !== ${before} && window.releaseFinance && document.querySelector('header time[aria-label="Data from"]')`
	);
	const refreshButton = 'button[title^="Reload the latest data from the hub"]';
	assert.ok(
		await evaluate(`!!document.querySelector('${refreshButton}').querySelector('.animate-spin')`),
		'Initial background refresh uses the Refresh spinner'
	);
	assert.equal(
		await evaluate(`!!document.querySelector('#dashboard-loading')`),
		false,
		'The cached dashboard has no loading screen'
	);
	const cachedPage = await evaluate('performance.timeOrigin');
	const cachedAt = await evaluate(
		`document.querySelector('header time[aria-label="Data from"]').dateTime`
	);
	assert.equal(
		await evaluate(
			`[...document.querySelectorAll('a')].some(a => a.textContent.trim() === 'Reconnect')`
		),
		false
	);
	await evaluate("sessionStorage.removeItem('test-delay-finance'); window.releaseFinance()");
	await until(
		`document.querySelector('header time[aria-label="Data from"]').dateTime !== ${JSON.stringify(cachedAt)}`
	);
	assert.equal(
		await evaluate('window.financeReads'),
		1,
		'Cached display and automatic update share one read'
	);
	assert.equal(
		await evaluate('performance.timeOrigin'),
		cachedPage,
		'Fresh data updates without reloading the page'
	);
	await until(`!document.querySelector('${refreshButton}').querySelector('.animate-spin')`);
	const freshAt = await evaluate(
		`document.querySelector('header time[aria-label="Data from"]').dateTime`
	);
	await click('button[title^="Reload the latest data from the hub"]');
	await until(
		`window.financeReads === 2 && document.querySelector('header time[aria-label="Data from"]').dateTime !== ${JSON.stringify(freshAt)}`
	);

	const lastGoodPage = await evaluate('performance.timeOrigin');
	await evaluate(
		"sessionStorage.setItem('test-delay-finance', 'yes'); sessionStorage.setItem('test-fail-finance', 'yes')"
	);
	await send('Page.reload');
	await until(
		`performance.timeOrigin !== ${lastGoodPage} && window.releaseFinance && document.querySelector('${refreshButton}')?.querySelector('.animate-spin')`
	);
	const lastGoodDate = await evaluate(
		`document.querySelector('header time[aria-label="Data from"]').dateTime`
	);
	await evaluate('window.releaseFinance()');
	await until(`!document.querySelector('${refreshButton}').querySelector('.animate-spin')`);
	assert.equal(
		await evaluate(`document.querySelector('header time[aria-label="Data from"]').dateTime`),
		lastGoodDate
	);
	await evaluate(
		"sessionStorage.removeItem('test-fail-finance'); sessionStorage.removeItem('test-delay-finance')"
	);
	// Import from an older browser, edit a shared preset, and confirm deletion.
	await evaluate(
		`localStorage.setItem('networth-saved-views', JSON.stringify([{name:'Imported',filters:{dateStart:'2030-01-01',dateEnd:'2030-02-01',bucket:'week'}}]))`
	);
	await click(savedViewsTrigger);
	await until(
		`!localStorage.getItem('networth-saved-views') && document.querySelector('[aria-label="Edit view Imported"]')`
	);
	await click('[aria-label="Edit view Balances"]');
	await until(`!document.querySelector('[aria-label="View name"]')`);
	await selectOption('Bucket', 'year');
	await click(savedViewsTrigger);
	await until(`document.querySelector('[aria-label="View name"]')?.value==='Balances'`);
	await click('[aria-label="View name"]');
	await send('Input.dispatchKeyEvent', {
		type: 'keyDown',
		key: 'End',
		code: 'End',
		windowsVirtualKeyCode: 35
	});
	await send('Input.insertText', { text: ' annual' });
	await click('form:has([aria-label="View name"]) button[type="submit"]:enabled');
	await until(`document.querySelector('[aria-label="Edit view Balances annual"]')`);
	assert.equal(
		await evaluate(`JSON.parse(sessionStorage.getItem('test-server-views'))[0].filters.bucket`),
		'year'
	);
	await click('[aria-label="Delete view Imported"]');
	await click('[data-popover-content] form button[type="submit"]');
	await until(`!document.querySelector('[aria-label="Edit view Imported"]')`);
	for (const width of [390, 1280]) {
		await send('Emulation.setDeviceMetricsOverride', {
			width,
			height: 844,
			deviceScaleFactor: 1,
			mobile: false
		});
		for (const value of ['light', 'dark']) {
			await send('Emulation.setEmulatedMedia', {
				features: [{ name: 'prefers-color-scheme', value }]
			});
			await until(
				`(()=>{const box=document.querySelector('[data-popover-content]')?.getBoundingClientRect();return innerWidth===${width} && box && box.x>=0 && box.right<=innerWidth && box.bottom<=innerHeight})()`
			);
		}
	}
	await send('Emulation.setEmulatedMedia', { features: [] });

	console.log(
		'PASS: chart modes, account review dates, saved views, marker lanes, cashback hatching and tooltip, and mobile layout'
	);
} finally {
	if (injection) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection });
	socket.close();
}
