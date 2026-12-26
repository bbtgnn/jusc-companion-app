<script lang="ts">
	import { onMount, onDestroy } from 'svelte';

	import Button from '$lib/ui/button.svelte';
	import {
		CardDetector,
		type Backend,
		type Detection
	} from '$lib/classes/cardDetector';
	import { PileFinder } from '$lib/classes/pileFinder';
	import { ReadingSchedule } from '$lib/classes/readingSchedule';
	import { TestLog, type TestRun } from '$lib/classes/testLog';
	import { TopCardTracker, type TopCard } from '$lib/classes/topCardTracker';

	//

	/** Side of the drawing over the video */
	const VIEW_SIZE = 448;

	/** Longest time between two readings, in milliseconds, for the tracker */
	const MAX_READING_GAP = 4000;

	interface PlayedCard extends TopCard {
		/**
		 * Milliseconds since the pile stopped moving. If it hadn't yet, it's an
		 * estimate: the card was uncovered between the last reading without both its
		 * corners and the first one with them
		 */
		delay: number;
		isMoving: boolean;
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
	let stopRequested = false;

	// In the address, so that it's kept when the browser reloads the page
	let preferred: Backend = 'jspi';

	let log: TestLog | undefined;
	let runs: Array<TestRun> = [];

	let detection: Detection | null = null;
	let motion = 0;
	let current: TopCard | null = null;
	/** Latest first */
	let played: Array<PlayedCard> = [];
	$: medianDelay = getMedianDelay(played);

	//

	onMount(() => {
		const { searchParams } = new URL(location.href);
		const build = searchParams.get('build');
		if (build && build in BUILDS) preferred = build as Backend;
		log = new TestLog();
		runs = log.runs;

		document.addEventListener('visibilitychange', updateVisibility);
		return () =>
			document.removeEventListener('visibilitychange', updateVisibility);
	});

	/** The page is reloaded, to start the other build with the memory free */
	function changeBuild(event: Event) {
		const { value } = event.currentTarget as HTMLSelectElement;
		location.search = `?build=${value}`;
	}

	async function start() {
		status = 'loading';
		error = '';
		stopRequested = false;
		let isLogged = false;
		try {
			// The camera goes first: it needs the permission of the user
			stream = await openCamera();
			video.srcObject = stream;
			await video.play();
			log?.start(detector?.backend ?? preferred);
			isLogged = true;
			detector ??= await CardDetector.load(
				preferred,
				(value) => (progress = value)
			);
			log?.ready(detector.backend);

			if (!destroyed) {
				status = 'running';
				keepScreenOn();
				await readCards(detector);
			}
		} catch (e) {
			console.error(e);
			error = describeError(e);
		}
		if (isLogged) log?.end(destroyed ? 'left' : 'stopped');
		runs = log?.runs ?? [];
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

	// If the browser kills the page while it's hidden, it isn't a crash
	function updateVisibility() {
		if (status === 'idle') return;
		log?.end(document.hidden ? 'left' : 'crash');
		// The browser turns the lock off when the page is hidden
		if (!document.hidden && status === 'running') keepScreenOn();
	}

	function leave() {
		if (status !== 'idle') log?.end('left');
	}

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
		const schedule = new ReadingSchedule(video);
		const finder = new PileFinder();
		const track = stream?.getVideoTracks()[0];
		let readings = 0;
		// Latest first
		let history: Array<{ time: number; codes: Array<string> }> = [];
		let previousTime = 0;
		// Time without the pauses, when the page is hidden: otherwise the tracker
		// would forget the pile
		let trackerTime = 0;

		schedule.watch();
		try {
			while (!destroyed && !stopRequested && track?.readyState === 'live') {
				// Paused by the browser while the page is hidden
				const time = await new Promise(requestAnimationFrame);
				if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) continue;

				log?.update(readings);
				motion = schedule.motion.average;
				if (!schedule.isReadingDue(time)) continue;

				// They change while the model runs
				const { motion: currentMotion, lastMotion } = schedule;
				const { isMoving } = currentMotion;
				const { region } = finder;
				detection = await detector.detect(video, region);
				readings++;

				trackerTime += Math.min(time - previousTime, MAX_READING_GAP);
				previousTime = time;
				const card = tracker.update(detection.pips, trackerTime, (area) =>
					currentMotion.isMovingIn(area)
				);
				schedule.update(tracker.isSettled);
				finder.update(detection.pips, region, isMoving);

				history = [{ time, codes: getUncovered(detection) }, ...history];
				history.length = Math.min(history.length, 20);
				if (card) {
					const { code, confidence } = card;
					const last = history.findIndex(({ codes }) => !codes.includes(code));
					const start = !isMoving
						? lastMotion
						: last > 0
						? (history[last].time + history[last - 1].time) / 2
						: time;
					const delay = performance.now() - start;
					played = [{ code, confidence, delay, isMoving }, ...played];
				}
				current = tracker.current;
				runs = log?.runs ?? [];
			}
		} finally {
			schedule.stop();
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

	/** Cards with more than one visible corner: no hand is covering them */
	function getUncovered({ pips }: Detection): Array<string> {
		const codes = pips.map((pip) => pip.code);
		return codes.filter((code, i) => codes.indexOf(code) !== i);
	}

	/** Half of the cards were read faster than this */
	function getMedianDelay(cards: Array<PlayedCard>): number | null {
		const delays = cards.map((card) => card.delay).sort((a, b) => a - b);
		return delays[Math.floor(delays.length / 2)] ?? null;
	}

	const BUILDS: Record<Backend, string> = {
		jspi: 'GPU nuova',
		webgpu: 'GPU vecchia',
		wasm: 'CPU'
	};

	const ENDS: Record<TestRun['end'], string> = {
		crash: '💥 Crash',
		stopped: 'Fermata',
		left: 'Pagina chiusa'
	};

	function formatTime(date: number): string {
		return new Date(date).toLocaleTimeString('it', {
			hour: '2-digit',
			minute: '2-digit'
		});
	}
</script>

<svelte:head>
	<title>Test fotocamera</title>
</svelte:head>

<svelte:window on:pagehide={leave} />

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
			viewBox="0 0 {VIEW_SIZE} {VIEW_SIZE}"
			aria-hidden="true"
		>
			<!-- Guide for the pile -->
			<rect
				x={VIEW_SIZE / 8}
				y={VIEW_SIZE / 8}
				width={VIEW_SIZE * 0.75}
				height={VIEW_SIZE * 0.75}
				rx="11"
				fill="none"
				stroke="white"
				stroke-width="2"
				stroke-dasharray="11 8"
			/>
			{#if status === 'running' && detection}
				{#each detection.pips as pip}
					<g class={pip.code === current?.code ? 'top' : 'other'}>
						<rect
							x={(pip.x - pip.width / 2) * VIEW_SIZE}
							y={(pip.y - pip.height / 2) * VIEW_SIZE}
							width={pip.width * VIEW_SIZE}
							height={pip.height * VIEW_SIZE}
							fill="none"
							stroke-width="3"
						/>
						<text
							x={pip.x * VIEW_SIZE}
							y={(pip.y - pip.height / 2) * VIEW_SIZE - 6}
							text-anchor="middle"
							font-size="16"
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
			<label class="flex flex-row items-center justify-between space-x-4">
				<span>Versione</span>
				<select
					class="grow min-w-0 border-2 border-black rounded-lg"
					value={preferred}
					disabled={status === 'loading'}
					on:change={changeBuild}
				>
					<option value="jspi">GPU nuova (iOS 27)</option>
					<option value="webgpu">GPU vecchia (crash su iPhone)</option>
					<option value="wasm">CPU (lenta)</option>
				</select>
			</label>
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
					<dt>Lettura intera</dt>
					<dd>{Math.round(detection.totalTime)} ms</dd>
					<dt>Letture</dt>
					<dd>{runs[0]?.readings ?? 0}</dd>
					<dt>Durata</dt>
					<dd>{Math.round(runs[0]?.seconds ?? 0)} s</dd>
					<dt>Movimento</dt>
					<dd>{motion.toFixed(1)}</dd>
				</dl>
			</div>
			<Button color="red" on:click={() => (stopRequested = true)}>Ferma</Button>
		{/if}

		{#if played.length > 0}
			<div>
				<div class="flex flex-row items-baseline justify-between">
					<h2 class="display text-xl">Carte lette: {played.length}</h2>
					<button class="underline p-2" on:click={() => (played = [])}
						>Azzera</button
					>
				</div>
				{#if medianDelay !== null}
					<p>Ritardo mediano: {Math.round(medianDelay)} ms</p>
				{/if}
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
									{card.isMoving ? '~' : ''}{Math.round(card.delay)} ms
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		{/if}

		{#if status === 'idle' && runs.length > 0}
			<div>
				<h2 class="display text-xl">Ultime prove</h2>
				<table class="w-full text-right tabular-nums">
					<thead>
						<tr>
							<th class="text-left">Ora</th>
							<th class="text-left">Vers.</th>
							<th class="text-left">Fine</th>
							<th>Letture</th>
							<th>Durata</th>
						</tr>
					</thead>
					<tbody>
						{#each runs as run}
							<tr class="border-t border-black">
								<td class="text-left">{formatTime(run.date)}</td>
								<td class="text-left">{BUILDS[run.backend]}</td>
								<td class="text-left">{ENDS[run.end]}</td>
								<td>{run.readings}</td>
								<td>{Math.round(run.seconds)} s</td>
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
