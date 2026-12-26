<script lang="ts">
	import { onDestroy } from 'svelte';

	import Button from '$lib/ui/button.svelte';
	import {
		CardDetector,
		INPUT_SIZE,
		type Detection
	} from '$lib/classes/cardDetector';
	import { TopCardTracker, type TopCard } from '$lib/classes/topCardTracker';

	//

	/** Below this the image is considered still (see `Detection.motion`) */
	const STILL_MOTION = 4;

	interface PlayedCard extends TopCard {
		/** Milliseconds since the pile stopped moving, `null` if it hadn't yet */
		delay: number | null;
	}

	//

	let status: 'idle' | 'loading' | 'running' = 'idle';
	let error = '';
	let progress = 0;

	let video: HTMLVideoElement;
	let stream: MediaStream | null = null;
	let detector: CardDetector | null = null;
	let wakeLock: { release(): Promise<void> } | undefined;
	let destroyed = false;

	let detection: Detection | null = null;
	/** Milliseconds between two readings */
	let frameTime = 0;
	let current: TopCard | null = null;
	/** Latest first */
	let played: Array<PlayedCard> = [];

	//

	async function start() {
		status = 'loading';
		error = '';
		try {
			// The camera goes first: it needs the permission of the user
			stream = await openCamera();
			video.srcObject = stream;
			await video.play();
			detector ??= await CardDetector.load((value) => (progress = value));
			if (destroyed) return stop();

			status = 'running';
			keepScreenOn();
			await readCards(detector);
		} catch (e) {
			console.error(e);
			error = describeError(e);
		}
		stop();
	}

	function stop() {
		stream?.getTracks().forEach((track) => track.stop());
		stream = null;
		wakeLock?.release();
		wakeLock = undefined;
		status = 'idle';
		if (destroyed) {
			detector?.release();
			detector = null;
		}
	}

	onDestroy(() => {
		destroyed = true;
		// While running, the reading loop ends by itself and then stops everything
		if (status === 'idle') stop();
	});

	//

	function openCamera() {
		// Browsers hide the camera on pages that aren't served over https
		if (!navigator.mediaDevices) {
			throw new Error('La fotocamera funziona solo su https o localhost.');
		}
		return navigator.mediaDevices.getUserMedia({
			audio: false,
			video: {
				facingMode: { ideal: 'environment' },
				width: { ideal: 1280 },
				height: { ideal: 960 }
			}
		});
	}

	function describeError(e: unknown): string {
		if (e instanceof DOMException && e.name === 'NotAllowedError') {
			return 'Permesso per la fotocamera negato.';
		}
		if (e instanceof DOMException && e.name === 'NotFoundError') {
			return 'Nessuna fotocamera trovata.';
		}
		return e instanceof Error ? e.message : String(e);
	}

	async function keepScreenOn() {
		// It may be unsupported or refused (e.g. low battery): the test works anyway
		wakeLock = await navigator.wakeLock
			?.request('screen')
			.catch(() => undefined);
		if (status !== 'running') wakeLock?.release();
	}

	//

	async function readCards(detector: CardDetector) {
		const tracker = new TopCardTracker();
		const track = stream?.getVideoTracks()[0];
		let previousTime = 0;
		let lastMotion = performance.now();
		let isMoving = false;

		while (!destroyed && track?.readyState === 'live') {
			// Paused by the browser while the page is hidden
			const time = await new Promise(requestAnimationFrame);
			if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) continue;

			detection = await detector.detect(video);
			frameTime = previousTime ? time - previousTime : 0;
			previousTime = time;

			isMoving = detection.motion > STILL_MOTION;
			if (isMoving) lastMotion = time;

			const now = performance.now();
			const card = tracker.update(detection.pips, now);
			if (card) {
				const delay = isMoving ? null : now - lastMotion;
				played = [{ ...card, delay }, ...played];
			}
			current = tracker.current;
		}
	}

	//

	const SUITS: Record<string, string> = { C: '♣', D: '♦', H: '♥', S: '♠' };

	function formatCard(code: string): string {
		return code.slice(0, -1) + SUITS[code.slice(-1)];
	}

	function isRed(code: string): boolean {
		return /[DH]$/.test(code);
	}

	function formatPercent(value: number): string {
		return `${Math.round(value * 100)}%`;
	}
</script>

<svelte:head>
	<title>Test fotocamera</title>
</svelte:head>

<!--  -->

<div class="grow flex flex-col flex-nowrap items-stretch overflow-y-auto">
	<!-- Same central square that is read by the model -->
	<div
		class="relative w-full max-w-[60vh] aspect-square mx-auto shrink-0 bg-black overflow-hidden"
	>
		<!-- svelte-ignore a11y-media-has-caption -->
		<video
			bind:this={video}
			class="absolute inset-0 w-full h-full object-cover"
			playsinline
			muted
		/>
		<svg
			class="absolute inset-0 w-full h-full"
			viewBox="0 0 {INPUT_SIZE} {INPUT_SIZE}"
			aria-hidden="true"
		>
			<!-- Guide for the pile -->
			<rect
				x="80"
				y="80"
				width={INPUT_SIZE - 160}
				height={INPUT_SIZE - 160}
				rx="16"
				fill="none"
				stroke="white"
				stroke-width="3"
				stroke-dasharray="16 12"
			/>
			{#if status === 'running' && detection}
				{#each detection.pips as pip}
					<g class={pip.code === current?.code ? 'top' : 'other'}>
						<rect
							x={pip.x - pip.width / 2}
							y={pip.y - pip.height / 2}
							width={pip.width}
							height={pip.height}
							fill="none"
							stroke-width="4"
						/>
						<text
							x={pip.x}
							y={pip.y - pip.height / 2 - 8}
							text-anchor="middle"
							font-size="22"
							font-weight="700"
							>{formatCard(pip.code)} {formatPercent(pip.confidence)}</text
						>
					</g>
				{/each}
			{/if}
		</svg>
	</div>

	<div class="p-6 space-y-6 flex flex-col flex-nowrap items-stretch">
		{#if error}
			<p role="alert" class="font-bold">⚠️ {error}</p>
		{/if}

		{#if status !== 'running'}
			<Button color="blue" disabled={status === 'loading'} on:click={start}>
				<div class="p-3">
					{#if status === 'idle'}
						Avvia fotocamera
					{:else if progress > 0 && progress < 1}
						Scarico il modello: {formatPercent(progress)}
					{:else}
						Preparo il modello…
					{/if}
				</div>
			</Button>
			{#if status === 'idle' && !detector}
				<p>
					La prima volta scarica circa 45 MB. Le immagini restano sul telefono.
				</p>
			{/if}
		{:else if detection}
			<div class="flex flex-row items-center justify-between">
				<p
					class="display text-6xl"
					class:text-red-600={current && isRed(current.code)}
				>
					{current ? formatCard(current.code) : '—'}
				</p>
				<dl class="grid grid-cols-[auto_auto] gap-x-3 text-right tabular-nums">
					<dt>Confidenza</dt>
					<dd>{current ? formatPercent(current.confidence) : '—'}</dd>
					<dt>Modello ({detector?.backend})</dt>
					<dd>{Math.round(detection.inferenceTime)} ms</dd>
					<dt>Tra due letture</dt>
					<dd>{Math.round(frameTime)} ms</dd>
					<dt>Movimento</dt>
					<dd>{detection.motion.toFixed(1)}</dd>
				</dl>
			</div>
		{/if}

		{#if played.length > 0}
			<div>
				<div class="flex flex-row items-baseline justify-between">
					<h2 class="display text-xl">Carte lette: {played.length}</h2>
					<button class="underline p-2" on:click={() => (played = [])}
						>Azzera</button
					>
				</div>
				<table class="w-full text-right tabular-nums">
					<thead>
						<tr>
							<th class="text-left">N.</th>
							<th class="text-left">Carta</th>
							<th>Confidenza</th>
							<th>Ritardo</th>
						</tr>
					</thead>
					<tbody>
						{#each played as card, i (played.length - i)}
							<tr class="border-t border-black">
								<td class="text-left">{played.length - i}</td>
								<td
									class="text-left font-bold"
									class:text-red-600={isRed(card.code)}
									>{formatCard(card.code)}</td
								>
								<td>{formatPercent(card.confidence)}</td>
								<td>
									{card.delay === null
										? 'in movimento'
										: `${Math.round(card.delay)} ms`}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}
	</div>
</div>

<style lang="postcss">
	.top {
		stroke: theme('colors.pop.green');
		fill: theme('colors.pop.green');
	}
	.other {
		stroke: theme('colors.pop.orange');
		fill: theme('colors.pop.orange');
	}
	text {
		stroke: none;
	}
</style>
