<script lang="ts">
	import { onMount } from 'svelte';
	import Button from '$lib/ui/button.svelte';
	import { assets } from '$app/paths';

	import LoopButton, {
		howls,
		stopHowl,
		fadeHowl
	} from '$lib/ui/loopButton.svelte';
	import SequenceButton from '$lib/ui/sequenceButton.svelte';

	//

	const tracks = {
		papi: {
			id: 'papi',
			src: [`${assets}/tracks/papi.mp3`]
		},
		mamacita: {
			id: 'mamacita',
			src: [`${assets}/tracks/mamacita.mp3`]
		},
		mambo: {
			id: 'mambo',
			src: [`${assets}/tracks/mambo.mp3`]
		}
	};

	const numbersPath = `${assets}/tracks/numbers`;
	const numbersSrc = [
		`${numbersPath}/01-uno.mp3`,
		`${numbersPath}/02-dos.mp3`,
		`${numbersPath}/03-tres.mp3`,
		`${numbersPath}/04-cuatro.mp3`,
		`${numbersPath}/05-cinco.mp3`,
		`${numbersPath}/06-seis.mp3`,
		`${numbersPath}/07-siete.mp3`,
		`${numbersPath}/08-ocho.mp3`,
		`${numbersPath}/09-nueve.mp3`,
		`${numbersPath}/10-diez.mp3`,
		`${numbersPath}/11-once.mp3`
	];

	//

	let isPapiPlaying: boolean;
	$: isPapiPlaying = $howls[tracks.papi.id]?.isPlaying;

	function stopPapi() {
		stopHowl($howls[tracks.papi.id]);
	}

	function stopMamacita() {
		stopHowl($howls[tracks.mamacita.id]);
	}

	//

	let numbers: SequenceButton;

	function startPapi() {
		stopMamacita();
		// Starting papi again also starts the count again
		numbers.reset();
		raisePapi(0);
	}

	// Papi gets quieter while a number is playing, so that it's heard well

	const LOW_VOLUME = 0.3;
	const LOWER_DURATION = 80;
	const RAISE_DURATION = 600;
	// Keeps papi low between numbers, when they are counted quickly
	const RAISE_DELAY = 400;

	let raiseTimeout: ReturnType<typeof setTimeout>;

	function lowerPapi() {
		clearTimeout(raiseTimeout);
		fadeHowl($howls[tracks.papi.id], LOW_VOLUME, LOWER_DURATION);
	}

	function raisePapi(delay = RAISE_DELAY) {
		clearTimeout(raiseTimeout);
		raiseTimeout = setTimeout(
			() => fadeHowl($howls[tracks.papi.id], 1, RAISE_DURATION),
			delay
		);
	}

	onMount(() => {
		// On iPhone, Web Audio would be muted by the silent switch
		if (navigator.audioSession) navigator.audioSession.type = 'playback';
		return () => clearTimeout(raiseTimeout);
	});

	//
</script>

<!--  -->

<div class="px-6 py-9 flex flex-col flex-nowrap items-stretch grow space-y-6">
	<!-- Papi & related -->
	<LoopButton
		color="pink"
		name="papi"
		src={tracks.papi.src}
		html5={false}
		on:click={startPapi}
		grow>Papi</LoopButton
	>

	<SequenceButton
		bind:this={numbers}
		color="yellow"
		disabled={!isPapiPlaying}
		srcSet={numbersSrc}
		on:play={lowerPapi}
		on:silence={() => raisePapi()}
		grow
		let:index
	>
		{index}</SequenceButton
	>

	<div class="grow shrink-0 flex flex-row flex-nowrap space-x-6">
		<LoopButton
			name="mamacita"
			color="orange"
			disabled={!isPapiPlaying}
			grow
			src={tracks.mamacita.src}
			on:click={stopPapi}>Mamacita</LoopButton
		>
		<Button color="red" grow disabled={!isPapiPlaying} on:click={stopPapi}
			>Stop</Button
		>
	</div>

	<div class="h-3" />

	<!-- Mambo salentino -->
	<LoopButton
		color="blue"
		name="mambo"
		grow
		lock
		disableOnLock
		src={tracks.mambo.src}>Mambo Salentino</LoopButton
	>
</div>
