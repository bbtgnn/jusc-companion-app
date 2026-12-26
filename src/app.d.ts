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

// Missing from the DOM types of TypeScript 4.7
interface Navigator {
	// Screen Wake Lock API
	readonly wakeLock?: {
		request(type: 'screen'): Promise<{ release(): Promise<void> }>;
	};
	// Audio Session API: only in Safari
	readonly audioSession?: { type: string };
	// WebGPU: only used to know if it's available
	readonly gpu?: object;
}
