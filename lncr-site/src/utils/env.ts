import { getSecret } from "astro:env/server";

/**
 * Server-only environment access.
 *
 * `process.env` is NOT populated from `.env` by `astro dev`, so reading it
 * directly made the site silently fall back to "sandbox" checkout. `getSecret`
 * reads `.env` in dev and `process.env` at runtime in production.
 */
export function env(key: string): string | undefined {
	const value = getSecret(key);
	if (typeof value !== "string") return undefined;
	const trimmed = value.trim();
	return trimmed === "" ? undefined : trimmed;
}

/** True only for `astro dev`. Simulated checkout is never allowed in a production build. */
export const IS_DEV = import.meta.env.DEV;

/** Returns the Stripe secret key, or undefined if it's missing or still a placeholder. */
export function getStripeSecretKey(): string | undefined {
	const key = env("STRIPE_SECRET_KEY");
	if (!key) return undefined;
	if (!/^(sk|rk)_(live|test)_[A-Za-z0-9]{10,}$/.test(key)) return undefined;
	if (/placeholder|demo|your/i.test(key)) return undefined;
	return key;
}

/** Placeholder Drive links from `.env.example` / the seed must never be shown to buyers. */
export function isUsableDriveUrl(url: string | undefined | null): url is string {
	if (!url) return false;
	if (url.includes("YOUR_CAD_FOLDER_ID")) return false;
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:";
	} catch {
		return false;
	}
}

/** Canonical site origin for Stripe redirects. Prefer the configured URL over the request's Host header. */
export function getSiteOrigin(request: Request): string {
	const configured = env("PUBLIC_SITE_URL");
	if (configured) return configured.replace(/\/$/, "");
	return new URL(request.url).origin;
}
