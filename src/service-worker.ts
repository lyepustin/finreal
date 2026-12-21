/// <reference types="@sveltejs/kit" />
/// <reference lib="webworker" />

import { build, files, version } from '$service-worker';

const worker = self as unknown as ServiceWorkerGlobalScope;
const CACHE_NAME = `finreal-${version}`;
const PRECACHE = [...build, ...files];

worker.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE_NAME);
			await cache.addAll(PRECACHE);
			await worker.skipWaiting();
		})()
	);
});

worker.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			const keys = await caches.keys();
			await Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)));
			await worker.clients.claim();
		})()
	);
});

worker.addEventListener('push', (event) => {
	let payload: { title?: string; body?: string; url?: string } = {};
	try {
		payload = event.data ? event.data.json() : {};
	} catch {
		payload = { body: event.data?.text() };
	}

	event.waitUntil(
		worker.registration.showNotification(payload.title || 'Finreal', {
			body: payload.body || 'Tienes movimientos sin categorizar',
			icon: '/android-chrome-192x192.png',
			badge: '/favicon-32x32.png',
			data: { url: payload.url || '/' }
		})
	);
});

worker.addEventListener('notificationclick', (event) => {
	event.notification.close();
	const targetUrl = event.notification.data?.url || '/';

	event.waitUntil(
		(async () => {
			const clients = await worker.clients.matchAll({
				type: 'window',
				includeUncontrolled: true
			});

			for (const client of clients) {
				if ('focus' in client) {
					await client.focus();
					if ('navigate' in client) {
						await client.navigate(targetUrl);
						return;
					}
				}
			}

			await worker.clients.openWindow(targetUrl);
		})()
	);
});
