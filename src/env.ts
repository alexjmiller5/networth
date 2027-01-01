import { defineEnvVars } from '@sveltejs/kit/env';

// A missing value passes: a rejected one fails `vite build`, and CI builds
// without the secrets.
const optional = (value: string | undefined) => value;

// Every variable read through $app/env, secrets included. An undeclared one
// never reaches it.
export const variables = defineEnvVars({
	SOMA_HUB_URL: { schema: optional },
	SOMA_HUB_TOKEN: { schema: optional },
	TIINGO_API_KEY: { schema: optional },
	ALPHA_VANTAGE_API_KEY: { schema: optional }
});
