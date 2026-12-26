<script lang="ts">
	import '../app.postcss';
</script>

<!--  -->

<div
	class="screen w-full h-screen flex flex-col items-stretch flex-nowrap overflow-hidden"
>
	<slot />
</div>

<style>
	/* On phones 100vh also counts the area behind the browser toolbar */
	@supports (height: 100dvh) {
		.screen {
			height: 100dvh;
		}
	}
</style>
