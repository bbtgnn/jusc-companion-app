// See https://kit.svelte.dev/docs/types#app
// for information about these interfaces
// and what to do when importing types
declare namespace App {
	// interface Locals {}
	// interface Platform {}
	// interface PrivateEnv {}
	// interface PublicEnv {}
	// interface Session {}
}

// Screen Wake Lock API: missing from the DOM types of TypeScript 4.7
interface Navigator {
	readonly wakeLock?: {
		request(type: 'screen'): Promise<{ release(): Promise<void> }>;
	};
}
