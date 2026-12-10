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
const rewardChart = 'canvas[aria-label^="Example Points rewards"]';
const mode = '[aria-label="Chart data"]';
const rewards = {
	legacyBalances: [],
	programs: [
		{
			id: 'example-program',
			label: 'Example Points',
			components: [
				{
					id: 'example-points',
					role: 'redeemable',
					unit: 'points',
					balanceGroups: [{ basis: 'available', status: 'available' }],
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
	await send('Storage.clearDataForOrigin', { origin: new URL(url).origin, storageTypes: 'all' });
	({ identifier: injection } = await send('Page.addScriptToEvaluateOnNewDocument', {
		source: `
      const initial = { hideAmounts: true, bucket: 'week', activePreset: 'ALL' };
      if (!localStorage.getItem('networth-ui')) localStorage.setItem('networth-ui', JSON.stringify(initial));
      window.rewardReads = 0;
      const originalFetch = window.fetch;
      window.fetch = async (input, options) => {
        const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
        if (path === '/api/finance') return Response.json({
          accounts: [], txns: [], categories: [],
          coverage: [
            {account_id:'older-account', asOf:'2030-01-08T16:00:00Z', status:'verified', basis:'money', reasons:[]},
            {account_id:'latest-account', asOf:'2030-02-01T18:00:00Z', valuedAsOf:'2030-02-13', status:'verified', basis:'money', reasons:[]},
            {account_id:'unreviewed-account', asOf:null, status:'unverified', basis:'money', reasons:[]}
          ],
          points: [
            { program: 'Example legacy points', points: 25, scrapedAt: '2030-01-01' },
            { program: 'Example legacy points', points: 50, scrapedAt: '2030-02-01' }
          ]
        });
        if (path === '/api/questions') return Response.json([]);
        if (path === '/api/markers') return Response.json({ markers: [
          {id:'marker-1', date:'2030-01-20', end:null, title:'Example event'},
          {id:'marker-2', date:'2030-01-20', end:'2030-01-22', title:'Overlapping event'}
        ] });
        if (path === '/api/rewards') { window.rewardReads++; return Response.json(${JSON.stringify(rewards)}); }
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
	assert.ok(
		await evaluate(
			`new Set([...document.querySelectorAll(${JSON.stringify(markers)})].map(node => node.style.top)).size === 2`
		),
		'Overlapping markers use different lanes'
	);
	assert.equal(
		await evaluate(`document.querySelector('[aria-label="Transaction filter"]').offsetHeight`),
		await evaluate(`document.querySelector('[aria-label="Group by"]').offsetHeight`)
	);
	assert.equal(await evaluate(`!!document.querySelector('[aria-label="Measure"]')`), false);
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
	await until(`document.querySelector('[aria-label="Bucket"]')?.innerText.trim() === 'Monthly'`);
	await click('button[data-popover-trigger]:not([aria-label])');
	await until(
		`document.querySelector('[aria-label="Saved views"]')?.innerText.includes('Closed weekly')`
	);
	await click('[aria-label="Saved views"] li button:first-child');
	await until(
		`document.querySelector('[aria-label="Accounts"]')?.innerText.trim() === 'Closed accounts'`
	);
	assert.equal(
		await evaluate(`document.querySelector('[aria-label="Bucket"]').innerText.trim()`),
		'Weekly'
	);
	await choose('rewards');
	await until(`document.querySelector(${JSON.stringify(rewardChart)})`);
	assert.equal(await evaluate('location.pathname'), '/');
	assert.equal(await evaluate('document.querySelectorAll("canvas").length'), 1);
	assert.equal(await evaluate('window.rewardReads'), 1);
	assert.match(await evaluate('document.body.innerText'), /Example Points/);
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
	await choose('money');
	await until(`document.querySelector(${JSON.stringify(moneyChart)})`);
	assert.equal(await evaluate('document.querySelectorAll("canvas").length'), 1);
	await choose('rewards');
	await until(`document.querySelector(${JSON.stringify(rewardChart)})`);
	assert.equal(await evaluate('window.rewardReads'), 1, 'Switching back uses loaded observations');
	console.log(
		'PASS: chart modes, account review dates, saved views, marker lanes, and mobile layout'
	);
} finally {
	if (injection) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection });
	socket.close();
}
