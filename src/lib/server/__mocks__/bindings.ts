// What `vi.mock('#lib/server/bindings.ts')` loads.
export const env: Record<string, unknown> = {};

/** Replace the Worker bindings. Returns nothing to spread, so an event literal can call it inline. */
export function bind(next: object = {}): object {
	for (const key of Object.keys(env)) delete env[key];
	Object.assign(env, next);
	return {};
}
