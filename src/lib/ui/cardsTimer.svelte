<script lang="ts" context="module">
	import { get, writable } from 'svelte/store';
	import { Timer } from '$lib/classes/timer';

	// The running timer: only one can run at a time
	export const activeTimer = writable<Timer | null>(null);

	export function stopActiveTimer() {
		get(activeTimer)?.stop();
		activeTimer.set(null);
	}
</script>

<script lang="ts">
	import { createEventDispatcher, onDestroy } from 'svelte';

	import Button from './button.svelte';

	//

	export let duration: number;
	export let cards: number;

	//

	let currentTime = duration;
	let completed = false;

	//

	const dispatch = createEventDispatcher<{
		end: null;
		click: null;
	}>();

	//

	const timer = new Timer(
		duration,
		() => {
			currentTime = duration;
			completed = true;
			$activeTimer = null;
			dispatch('end');
		},
		(elapsed) => {
			currentTime = duration - elapsed;
		}
	);

	let locked = false;
	$: locked = $activeTimer === timer;

	let disabled = false;
	$: disabled = completed || ($activeTimer !== null && $activeTimer !== timer);

	function start() {
		$activeTimer = timer;
		timer.start();
		dispatch('click');
	}

	onDestroy(() => {
		if ($activeTimer === timer) stopActiveTimer();
	});

	//

	function formatTime(millis: number): string {
		const secs = Math.ceil(millis / 1000);
		const minutes = Math.floor(secs / 60);
		const minutesStr = minutes.toString().padStart(2, '0');
		const seconds = secs % 60;
		const secondsStr = seconds.toString().padStart(2, '0');
		return `${minutesStr}:${secondsStr}`;
	}
</script>

<!--  -->

<Button on:click={start} {disabled} bind:locked lock disableOnLock>
	<div class="p-3 flex flex-row flex-nowrap justify-between">
		<p>
			<strong>{formatTime(currentTime)}</strong> | <strong>{cards}</strong> carte
		</p>
		{#if completed}
			<p>✅</p>
		{/if}
	</div>
</Button>
