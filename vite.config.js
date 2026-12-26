import { sveltekit } from '@sveltejs/kit/vite';

/** @type {import('vite').UserConfig} */
const config = {
	plugins: [sveltekit()],
	resolve: {
		// Without this, a 28 MB file of onnxruntime-web would end up in the build:
		// it's loaded from a CDN instead (see cardDetector.ts)
		conditions: ['onnxruntime-web-use-extern-wasm']
	},
	esbuild: {
		// Used by onnxruntime-web only, which is loaded on demand: the rest of the
		// app still works on browsers without it
		supported: { bigint: true }
	}
};

export default config;
