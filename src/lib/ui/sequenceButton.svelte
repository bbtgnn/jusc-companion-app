<script lang="ts">
	import { onMount, createEventDispatcher } from 'svelte';
	import type { HowlSrc } from './loopButton.svelte';
	import { Howl } from 'howler';

	import Button, { type ButtonColor } from './button.svelte';

	//

	export let srcSet: Array<HowlSrc>;

	export let grow = false;
	export let color: ButtonColor = 'white';
	export let disabled = false;

	//

	// How many sounds have been played
	let index = 0;
	let howls: Array<Howl> = [];

	onMount(() => {
		howls = srcSet.map((src) => new Howl({ src, preload: true, html5: true }));
		return () => howls.forEach((howl) => howl.unload());
	});

	//

	function stopCurrent() {
		howls[index - 1]?.stop();
	}

	export function reset() {
		stopCurrent();
		index = 0;
	}

	$: if (disabled) reset();

	// After the last sound there is nothing left to play, until the next reset
	let isFinished: boolean;
	$: isFinished = index >= srcSet.length;

	//

	const dispatch = createEventDispatcher();

	function click() {
		stopCurrent();
		howls[index].play();
		index++;
		dispatch('click', {});
	}
</script>

<!--  -->

<Button {grow} {color} on:click={click} disabled={disabled || isFinished}>
	<slot {index} />
</Button>
