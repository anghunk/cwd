import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiClient } from './api.js';

test('submitComment exposes whether Turnstile was consumed', async (t) => {
	const originalFetch = globalThis.fetch;
	t.after(() => {
		globalThis.fetch = originalFetch;
	});

	globalThis.fetch = async () =>
		new Response(
			JSON.stringify({
				message: '评论频繁，等10s后再试',
				turnstileConsumed: false,
			}),
			{ status: 429, statusText: 'Too Many Requests' }
		);

	const api = createApiClient({
		apiBaseUrl: 'https://comments.example.com',
		postSlug: '/post',
	});

	await assert.rejects(
		api.submitComment({
			name: 'Reader',
			email: 'reader@example.com',
			content: 'hello',
			turnstileToken: 'token',
		}),
		(error) => {
			assert.equal(error.status, 429);
			assert.equal(error.turnstileConsumed, false);
			return true;
		}
	);
});

test('visit tracking defaults to 30 minutes per site and page after a successful report', async (t) => {
	const storage = new Map();
	const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
	Object.defineProperty(globalThis, 'localStorage', {
		configurable: true,
		value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
	});
	t.after(() => {
		if (original) Object.defineProperty(globalThis, 'localStorage', original);
		else delete globalThis.localStorage;
	});
	let now = 1000;
	t.mock.method(Date, 'now', () => now);
	let calls = 0;
	t.mock.method(globalThis, 'fetch', async () => {
		if (++calls === 1) return new Response(null, { status: 500 });
		return Response.json({ success: true, pv: calls });
	});
	const config = { apiBaseUrl: 'https://api.example.org', postSlug: '/a' };
	const visit = (overrides) => createApiClient({ ...config, ...overrides }).trackVisit();
	assert.equal(await visit(), undefined);
	assert.equal((await visit()).pv, 2);
	assert.equal(await visit(), undefined);
	assert.equal((await visit({ siteId: 'blog' })).pv, 3);
	assert.equal((await visit({ postSlug: '/b' })).pv, 4);
	now += 1_799_999;
	assert.equal(await visit(), undefined);
	assert.equal(await visit({ analytics: { enabled: true } }), undefined);
	now += 1;
	assert.equal((await visit()).pv, 5);
	assert.equal(await visit({ analytics: { enabled: false } }), undefined);
	assert.equal(await visit(), undefined);
	assert.equal((await visit({ analytics: { dedupInterval: 0 } })).pv, 6);
	assert.equal((await visit({ analytics: { dedupInterval: 0 } })).pv, 7);
});
