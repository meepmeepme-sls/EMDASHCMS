/**
 * Pure (browser-safe) product option helpers. Used by the product page for display
 * and by `shop.ts` on the server for the price that's actually charged.
 */

export const FALLBACK_IMAGE = "/images/lncr-logo.png";

/** Separator used to join multiple option choices into one cart "option" string. */
export const OPTION_SEPARATOR = " / ";

export interface OptionValue {
	label: string;
	/** Absolute unit price for this choice (replaces the product price). */
	price?: number;
	/** Amount added to the product price for this choice. */
	add?: number;
}

export interface OptionGroup {
	name: string;
	values: OptionValue[];
}

/**
 * Options are stored as JSON in `options_json`. Each value may be:
 *   - an object: {"label": "Top Lid (TPU)", "price": 10} or {"label": "ER4 receiver", "add": 20}
 *   - a legacy string, where a price is read from the label:
 *       "Include Radiomaster ER4 ELRS (+$20)"  -> add 20
 *       "Weapon Upright Pair (TPU) — $12.00"   -> price 12
 */
export function parseOptions(raw: unknown): OptionGroup[] {
	let data: unknown = raw;
	if (typeof raw === "string") {
		if (!raw.trim()) return [];
		try {
			data = JSON.parse(raw);
		} catch {
			return [];
		}
	}
	if (!Array.isArray(data)) return [];

	const groups: OptionGroup[] = [];
	for (const group of data) {
		if (!group || typeof group !== "object") continue;
		const g = group as { name?: unknown; values?: unknown };
		const name = typeof g.name === "string" ? g.name : "Option";
		const rawValues = Array.isArray(g.values) ? g.values : [];
		const values: OptionValue[] = [];
		for (const v of rawValues) {
			if (typeof v === "string") {
				values.push(parseLegacyValue(v));
			} else if (v && typeof v === "object" && typeof (v as any).label === "string") {
				const o = v as { label: string; price?: unknown; add?: unknown };
				values.push({
					label: o.label,
					price: isMoney(o.price) ? o.price : undefined,
					add: isMoney(o.add) ? o.add : undefined,
				});
			}
		}
		if (values.length > 0) groups.push({ name, values });
	}
	return groups;
}

export function isMoney(n: unknown): n is number {
	return typeof n === "number" && Number.isFinite(n) && n >= 0 && n < 100000;
}

function parseLegacyValue(label: string): OptionValue {
	const add = label.match(/\(\s*\+\s*\$\s*(\d+(?:\.\d{1,2})?)\s*\)\s*$/);
	if (add) return { label, add: Number(add[1]) };
	const abs = label.match(/[—–-]\s*\$\s*(\d+(?:\.\d{1,2})?)\s*$/);
	if (abs) return { label, price: Number(abs[1]) };
	return { label };
}

/** Unit price (dollars) for a product with a set of chosen option labels (one per group, in order). */
export function unitPriceFor(basePrice: number, groups: OptionGroup[], chosen: string[]): number {
	let price = basePrice;
	let add = 0;
	groups.forEach((group, i) => {
		const value = group.values.find((v) => v.label === chosen[i]);
		if (!value) return;
		if (value.price !== undefined) price = value.price;
		if (value.add !== undefined) add += value.add;
	});
	return Math.round((price + add) * 100) / 100;
}

export function parseImages(imagesJson: unknown, featured: unknown): string[] {
	const fallback = typeof featured === "string" && featured ? featured : FALLBACK_IMAGE;
	if (typeof imagesJson !== "string" || !imagesJson.trim()) return [fallback];
	try {
		const parsed = JSON.parse(imagesJson);
		const list = Array.isArray(parsed) ? parsed.filter((s) => typeof s === "string" && s) : [];
		return list.length > 0 ? list : [fallback];
	} catch {
		return [fallback];
	}
}
