// The official plugin catalog, as the app reads it: the signed catalog.json
// the catalog Worker serves (flow-studio/catalog). The app verifies the
// signature; this page only lists what it offers, so it reads the payload.
// Cached by Cloudflare for a few minutes: publishing packs updates the page
// with no redeploy.

export const CATALOG_URL = 'https://plugins.sidewinderlabs.dev/catalog.json';
const CACHE_SECONDS = 300;

const PLATFORMS: Record<string, string> = {
	'desktop-windows-x64': 'Windows',
	'desktop-linux-x64': 'Linux',
	'server-linux-x64': 'Docker',
};

export interface CatalogPlugin {
	id: string;
	title: string;
	detail: string;
	category: string; // connector, or other
	enterprise: boolean;
	connectionTypes: string[];
	version: string;
	works: string; // "SFS 2.3 and later"
	platforms: string[]; // where the newest version has a build
}

interface RawVersion {
	version: string;
	requires_api?: string;
	sfs_min?: string;
	packs?: { platform: string }[];
}
interface RawPlugin {
	id: string;
	name?: string;
	description?: string;
	category?: string | null;
	edition?: string;
	provides?: { connection_types?: string[] } | null;
	versions?: RawVersion[];
}

const num = (v: string) => v.split(/[.\-+]/).map((x) => parseInt(x, 10) || 0);
const newer = (a: RawVersion, b: RawVersion) => {
	const x = num(a.version), y = num(b.version);
	for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
	return 0;
};

/** ">=2.3,<3" → "SFS 2.3 and later"; a pack without a plugin-API range fits its sfs_min. */
function works(v: RawVersion): string {
	const min = v.requires_api?.match(/>=\s*(\d+(?:\.\d+)?)/)?.[1] ?? v.sfs_min?.split('.').slice(0, 2).join('.');
	return min ? `SFS ${min} and later` : '';
}

/** "Curve fitting for Sidewinder Flow Studio — fit, evaluate, plot" →
 *  ["Curve fitting", "Fit, evaluate, plot"]. */
function split(p: RawPlugin): [string, string] {
	const [head, tail = ''] = (p.description || p.name || p.id).split(/\s+for Sidewinder Flow Studio\s*[:—-]?\s*/i);
	return [head, tail ? tail[0].toUpperCase() + tail.slice(1) : ''];
}

export async function getCatalog(): Promise<{ plugins: CatalogPlugin[]; updated: string | null } | null> {
	try {
		const res = await fetch(CATALOG_URL, {
			headers: { accept: 'application/json' },
			cf: { cacheTtl: CACHE_SECONDS, cacheEverything: true },
		} as RequestInit);
		if (!res.ok) return null;
		const doc = (await res.json()) as { payload?: string };
		if (!doc.payload) return null;
		const cat = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(doc.payload), (c) => c.charCodeAt(0)))) as {
			generated_at?: string;
			plugins?: RawPlugin[];
		};
		const plugins = (cat.plugins ?? [])
			.filter((p) => p.versions?.length)
			.map((p): CatalogPlugin => {
				const latest = [...p.versions!].sort(newer)[0];
				return {
					id: p.id,
					title: split(p)[0],
					detail: split(p)[1],
					category: p.category || 'other',
					enterprise: p.edition === 'enterprise',
					connectionTypes: p.provides?.connection_types ?? [],
					version: latest.version,
					works: works(latest),
					platforms: [...new Set((latest.packs ?? []).map((k) => PLATFORMS[k.platform]).filter(Boolean))],
				};
			})
			.sort((a, b) => a.title.localeCompare(b.title));
		return { plugins, updated: cat.generated_at ?? null };
	} catch {
		return null;
	}
}
