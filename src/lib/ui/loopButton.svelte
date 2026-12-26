<script lang="ts" context="module">
	import { writable } from 'svelte/store';
	import { Howl } from 'howler';

	export type HowlSrc = string | Array<string>;

	export interface HowlRecord {
		base: Howl;
		copy: Howl;
		isPlaying: boolean;
	}

	export type HowlRecords = Record<string, HowlRecord>;

	export const howls = writable<HowlRecords>({});

	export function stopHowl(howl: HowlRecord) {
		howl.base.stop();
		howl.copy.stop();
	}

	/** On iPhone it only works for sounds with `html5={false}` */
	export function fadeHowl(
		record: HowlRecord | undefined,
		volume: number,
		duration: number
	) {
		if (!record) return;
		for (const howl of [record.base, record.copy]) {
			const current = howl.volume();
			if (current !== volume) howl.fade(current, volume, duration);
		}
	}
</script>

<script lang="ts">
	import { onMount, createEventDispatcher } from 'svelte';

	import Button, { type ButtonColor } from './button.svelte';
	import Spinner from './spinner.svelte';

	//

	export let name: string;

	export let src: HowlSrc;
	export let loop = false;
	/**
	 * `true` streams the file. `false` loads it all in memory and plays it with
	 * Web Audio: needed to fade it, because iPhones ignore the volume of streams
	 */
	export let html5 = true;

	export let grow = false;
	export let color: ButtonColor = 'white';
	export let lock = false;
	export let disableOnLock = false;

	export let disabled = false;

	//

	let howl: Howl;
	let howlCopy: Howl;
	let hasFailed = false;

	onMount(() => {
		createHowls();
		return () => {
			howls.update((records) => {
				delete records[name];
				return records;
			});
			unloadHowls();
		};
	});

	//

	function createHowls() {
		hasFailed = false;
		howl = createHowl(src);
		howlCopy = createHowl(src);
		$howls[name] = {
			base: howl,
			copy: howlCopy,
			isPlaying: false
		};
	}

	function unloadHowls() {
		howl.unload();
		howlCopy.unload();
	}

	function createHowl(src: HowlSrc) {
		return new Howl({
			src,
			preload: true,
			html5,
			loop,
			onstop: updateIsPlaying,
			onend: updateIsPlaying,
			onplay: updateIsPlaying,
			onloaderror: onError,
			onplayerror: onError
		});
	}

	function onError() {
		hasFailed = true;
		updateIsPlaying();
		// Nothing is playing, so the button must be clickable again
		if (disableOnLock && !$howls[name]?.isPlaying) locked = false;
	}

	// The state is read from both howls, not deduced from the event: a `stop` on
	// a howl that is still loading is fired later, when the other may be playing
	function updateIsPlaying() {
		howls.update((records) => {
			const record = records[name];
			if (record) {
				record.isPlaying = record.base.playing() || record.copy.playing();
			}
			return records;
		});
	}

	//

	function play() {
		// Howler never retries a failed sound: it has to be created again
		if (hasFailed) {
			unloadHowls();
			createHowls();
		}

		if (!howl.playing()) {
			howlCopy.stop();
			howl.play();
		} else if (!howlCopy.playing()) {
			howl.stop();
			howlCopy.play();
		}
	}

	function stop() {
		howl.stop();
		howlCopy.stop();
	}

	//

	const dispatch = createEventDispatcher();

	function click() {
		play();
		dispatch('click', {});
	}

	//

	let isPlaying: boolean;
	$: isPlaying = $howls[name]?.isPlaying;

	//

	let locked = false;

	$: if (!isPlaying && disableOnLock) {
		locked = false;
	}
</script>

<Button
	{grow}
	{color}
	on:click={click}
	{lock}
	{disableOnLock}
	bind:disabled
	bind:locked
	on:release={stop}
>
	<slot />
	<!--  -->
	{#if isPlaying}
		<div
			class="absolute right-4 inset-y-0 flex items-center overflow-hidden pointer-events-none"
		>
			<Spinner />
		</div>
	{/if}
</Button>
