<script lang="ts">
	import { onMount } from 'svelte';
	import { Howl } from 'howler';
	import { assets } from '$app/paths';

	import CardsTimer, { activeTimer } from '$lib/ui/cardsTimer.svelte';

	//

	// Creating timers

	type CardsTimerConfig = {
		cards: number;
		/** Seconds */
		duration: number;
	};

	const baseConfig: Array<CardsTimerConfig> = [
		{ duration: 60 * 10, cards: 2 },
		{ duration: 60 * 8, cards: 3 },
		{ duration: 60 * 7, cards: 4 },
		{ duration: 60 * 6, cards: 5 },
		{ duration: 60 * 5, cards: 6 },
		{ duration: 60 * 4, cards: 7 },
		{ duration: 60 * 3, cards: 8 },
		{ duration: 60 * 2, cards: 9 },
		{ duration: 60 + 48, cards: 10 },
		{ duration: 60 + 48, cards: 11 },
		{ duration: 60 + 48, cards: 12 },
		{ duration: 60 + 48, cards: 13 }
	];

	// Sound played when the time is up

	let timeUp: Howl;

	onMount(() => {
		timeUp = new Howl({
			src: [`${assets}/time-up.mp3`, `${assets}/time-up.ogg`],
			preload: true,
			html5: true
		});
		return () => timeUp.unload();
	});

	// Keeping the screen on while a timer runs: if the phone goes to sleep, the
	// page is paused and the sound can't play on time

	onMount(() => {
		let wakeLock: Promise<{ release(): Promise<void> } | void> | null = null;

		function update() {
			// The browser drops the lock whenever the page gets hidden, so it must
			// be requested again when the page is back
			const needed = $activeTimer !== null && !document.hidden;
			if (needed && !wakeLock) {
				// It may be unsupported or refused (e.g. low battery): the timer works anyway
				wakeLock = Promise.resolve(navigator.wakeLock?.request('screen')).catch(
					() => undefined
				);
			} else if (!needed && wakeLock) {
				wakeLock.then((lock) => lock?.release());
				wakeLock = null;
			}
		}

		const unsubscribe = activeTimer.subscribe(update);
		document.addEventListener('visibilitychange', update);

		return () => {
			unsubscribe();
			document.removeEventListener('visibilitychange', update);
			wakeLock?.then((lock) => lock?.release());
		};
	});
</script>

<!--  -->

<div class="px-6 py-9 space-y-6 flex flex-col flex-nowrap items-stretch">
	{#each baseConfig as timer}
		<CardsTimer
			duration={timer.duration * 1000}
			cards={timer.cards}
			on:end={() => timeUp.play()}
		/>
	{/each}
</div>
