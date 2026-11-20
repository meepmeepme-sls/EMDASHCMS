/**
 * Server-side cart resolution. Pricing is resolved here from the CMS.
 * Never trust a price, title, or "is digital" flag sent by the browser.
 */
import { getEmDashEntry } from "emdash";
import { OPTION_SEPARATOR, isMoney, parseImages, parseOptions, unitPriceFor } from "./product-options";

export const MAX_LINE_QUANTITY = 20;
export const MAX_CART_LINES = 25;

export function isPurchasable(data: { badge?: unknown; price?: unknown }): boolean {
	return data.badge !== "coming_soon" && data.badge !== "sold_out" && isMoney(Number(data.price));
}

export interface ResolvedLine {
	slug: string;
	title: string;
	optionLabel?: string;
	unitAmountCents: number;
	quantity: number;
	image: string;
	isDigital: boolean;
}

export type ResolveResult = { ok: true; lines: ResolvedLine[] } | { ok: false; error: string };

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;

/**
 * Validates a cart sent by the browser and re-prices every line from the CMS.
 * Accepts items shaped like `{ slug, option?, quantity }`; any other fields are ignored.
 */
export async function resolveCart(rawItems: unknown): Promise<ResolveResult> {
	if (!Array.isArray(rawItems) || rawItems.length === 0) {
		return { ok: false, error: "Your cart is empty." };
	}
	if (rawItems.length > MAX_CART_LINES) {
		return { ok: false, error: "Too many items in cart." };
	}

	// Merge duplicates so quantity caps can't be bypassed by splitting lines.
	const merged = new Map<string, { slug: string; option: string; quantity: number }>();
	for (const item of rawItems) {
		if (!item || typeof item !== "object") return { ok: false, error: "Invalid cart item." };
		const it = item as { slug?: unknown; option?: unknown; quantity?: unknown };
		const slug = typeof it.slug === "string" ? it.slug : "";
		const option = typeof it.option === "string" ? it.option.slice(0, 300) : "";
		const quantity = Number(it.quantity);
		if (!SLUG_RE.test(slug)) return { ok: false, error: "Invalid product in cart." };
		if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, error: "Invalid quantity in cart." };
		const key = `${slug}\u0000${option}`;
		const prev = merged.get(key);
		merged.set(key, { slug, option, quantity: (prev?.quantity ?? 0) + quantity });
	}

	const lines: ResolvedLine[] = [];
	for (const { slug, option, quantity } of merged.values()) {
		const { entry } = await getEmDashEntry("products", slug);
		if (!entry) {
			return { ok: false, error: "An item in your cart is no longer available. Please remove it and try again." };
		}

		const data = entry.data as Record<string, any>;
		const title = String(data.title || slug);
		if (!isPurchasable(data)) {
			return { ok: false, error: `"${title}" isn't available to order yet. Please remove it from your cart.` };
		}

		const groups = parseOptions(data.options_json);
		const chosen = option ? option.split(OPTION_SEPARATOR) : [];
		if (groups.length > 0) {
			if (chosen.length !== groups.length) return { ok: false, error: `Please choose options for "${title}".` };
			for (let i = 0; i < groups.length; i++) {
				if (!groups[i].values.some((v) => v.label === chosen[i])) {
					return { ok: false, error: `The selected option for "${title}" is no longer available.` };
				}
			}
		} else if (chosen.length > 0) {
			return { ok: false, error: `"${title}" has no options. Please re-add it to your cart.` };
		}

		const unit = unitPriceFor(Number(data.price), groups, chosen);
		const isDigital = Boolean(data.google_drive_url);
		// A digital licence only needs to be bought once.
		const qty = isDigital ? 1 : quantity;
		if (qty > MAX_LINE_QUANTITY) {
			return { ok: false, error: `Maximum ${MAX_LINE_QUANTITY} of "${title}" per order. Contact us for bulk orders.` };
		}

		lines.push({
			slug,
			title,
			optionLabel: groups.length > 0 ? option : undefined,
			unitAmountCents: Math.round(unit * 100),
			quantity: qty,
			image: parseImages(data.images_json, data.featured_image)[0],
			isDigital,
		});
	}

	return { ok: true, lines };
}
