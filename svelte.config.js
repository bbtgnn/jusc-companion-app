import adapter from '@sveltejs/adapter-static';
import preprocess from 'svelte-preprocess';

// `vite build` and `vite preview` must use the same base path
const dev = process.argv.includes('dev');

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://github.com/sveltejs/svelte-preprocess
	// for more information about preprocessors
	preprocess: [
		preprocess({
			postcss: true
		})
	],

	kit: {
		// Published on github pages by .github/workflows/deploy.yml
		adapter: adapter({
			// default options are shown
			pages: 'build',
			assets: 'build',
			fallback: null,
			precompress: false
		}),

		paths: {
			base: dev ? '' : '/jusc-companion-app'
		},

		prerender: {
			// This can be false if you're using a fallback (i.e. SPA mode)
			default: true
		},

		// Needed for github pages
		trailingSlash: 'always'
	}
};

export default config;
