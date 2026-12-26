const typography = require('@tailwindcss/typography');
const forms = require('@tailwindcss/forms');
const { fontFamily } = require('tailwindcss/defaultTheme');

const config = {
	content: ['./src/**/*.{html,js,svelte,ts}'],

	theme: {
		extend: {
			// Plain sans, for small text. For headings and buttons, use the
			// `display` class (see app.postcss)
			fontFamily: {
				sans: ['Inter', ...fontFamily.sans]
			}
		}
	},

	plugins: [forms, typography]
};

module.exports = config;
