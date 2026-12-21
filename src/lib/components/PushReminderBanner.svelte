<script lang="ts">
	import { onMount } from 'svelte';
	import { env } from '$env/dynamic/public';
	import { urlBase64ToUint8Array } from '$lib/utils/push';

	let visible = $state(false);
	let busy = $state(false);
	let message = $state<string | null>(null);
	let subscribed = $state(false);

	function isStandaloneDisplay(): boolean {
		const nav = window.navigator as Navigator & { standalone?: boolean };
		return window.matchMedia('(display-mode: standalone)').matches || nav.standalone === true;
	}

	async function currentSubscription(): Promise<PushSubscription | null> {
		if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
		const registration = await navigator.serviceWorker.ready;
		return registration.pushManager.getSubscription();
	}

	onMount(async () => {
		if (!isStandaloneDisplay()) return;
		if (!env.PUBLIC_VAPID_PUBLIC_KEY) return;
		if (!('Notification' in window) || !('serviceWorker' in navigator)) return;

		try {
			const existing = await currentSubscription();
			subscribed = Boolean(existing) && Notification.permission === 'granted';
			visible = !subscribed && Notification.permission !== 'denied';
		} catch (error) {
			console.error('Could not inspect push subscription', error);
		}
	});

	async function enableReminders() {
		if (busy) return;
		busy = true;
		message = null;

		try {
			const publicKey = env.PUBLIC_VAPID_PUBLIC_KEY;
			if (!publicKey) {
				throw new Error('Push is not configured');
			}

			const permission = await Notification.requestPermission();
			if (permission !== 'granted') {
				visible = permission !== 'denied';
				message = 'Las notificaciones están desactivadas en este iPhone.';
				return;
			}

			const registration = await navigator.serviceWorker.ready;
			const subscription =
				(await registration.pushManager.getSubscription()) ??
				(await registration.pushManager.subscribe({
					userVisibleOnly: true,
					applicationServerKey: urlBase64ToUint8Array(publicKey)
				}));

			const response = await fetch('/api/push/subscribe', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(subscription.toJSON())
			});

			if (!response.ok) {
				throw new Error('Could not save the push subscription');
			}

			subscribed = true;
			visible = false;
		} catch (error) {
			console.error(error);
			message = 'No se pudieron activar los recordatorios.';
		} finally {
			busy = false;
		}
	}

	async function sendTest() {
		if (busy) return;
		busy = true;
		message = null;
		try {
			const response = await fetch('/api/push/test', { method: 'POST' });
			if (!response.ok) throw new Error('Test push failed');
			message = 'Aviso de prueba enviado.';
		} catch (error) {
			console.error(error);
			message = 'No se pudo enviar el aviso de prueba.';
		} finally {
			busy = false;
		}
	}
</script>

{#if visible}
	<div class="mb-3 rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-900/40 dark:bg-blue-950/40 dark:text-blue-100">
		<p class="font-medium">Recordatorio diario</p>
		<p class="mt-1 text-blue-800 dark:text-blue-200">
			A las 14:00 te avisamos si quedan movimientos sin categorizar este mes.
		</p>
		<button
			type="button"
			class="mt-3 w-full rounded-lg bg-blue-600 px-3 py-2 font-medium text-white disabled:opacity-50"
			disabled={busy}
			onclick={enableReminders}
		>
			{busy ? 'Activando…' : 'Activar recordatorios'}
		</button>
		{#if message}
			<p class="mt-2">{message}</p>
		{/if}
	</div>
{:else if subscribed}
	<div class="mb-3 flex items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm dark:border-gray-700 dark:bg-slate-900">
		<p class="text-gray-600 dark:text-gray-300">Recordatorios diarios activos</p>
		<button
			type="button"
			class="rounded-lg border border-gray-300 px-3 py-1.5 text-gray-700 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200"
			disabled={busy}
			onclick={sendTest}
		>
			Probar aviso
		</button>
	</div>
	{#if message}
		<p class="mb-3 text-sm text-gray-600 dark:text-gray-300">{message}</p>
	{/if}
{/if}
