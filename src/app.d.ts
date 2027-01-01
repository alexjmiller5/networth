// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace Cloudflare {
		// Worker secrets and switches, which `wrangler types` cannot see.
		interface Env {
			SOMA_HUB_URL: string;
			SOMA_MARKER_CUTOVER?: string;
		}
	}

	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
	}
}

export {};
