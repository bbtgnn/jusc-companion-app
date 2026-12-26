const typography = require('@tailwindcss/typography');
const forms = require('@tailwindcss/forms');
const { fontFamily } = require('tailwindcss/defaultTheme');

const config = {
	content: ['./src/**/*.{html,js,svelte,ts}'],

	theme: {
		extend: {
			// All bright enough for black text.
			// Green is for pressed buttons, red for the ones that stop something
			colors: {
				pop: {
					cream: '#FFF4DC',
					yellow: '#FFD60A',
					pink: '#FF6FB5',
					blue: '#4CC9F0',
					orange: '#FF9A3D',
					red: '#FF5A4F',
					green: '#5CF08A'
				}
			},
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
