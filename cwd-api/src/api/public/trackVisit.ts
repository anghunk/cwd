import type { Context } from 'hono';
import type { Bindings } from '../../bindings';
import { decodePostSlug } from '../../utils/decodePostSlug';

type TrackVisitBody = {
	postSlug?: string;
	postTitle?: string;
	postUrl?: string;
	siteId?: string;
};

function extractDomain(source: string | null | undefined): string | null {
	if (!source) {
		return null;
	}
	const value = source.trim();
	if (!value) {
		return null;
	}
	if (!/^https?:\/\//i.test(value)) {
		return null;
	}
	try {
		const url = new URL(value);
		return url.hostname.toLowerCase();
	} catch {
		return null;
	}
}

export const trackVisit = async (c: Context<{ Bindings: Bindings }>) => {
	try {
		const body = (await c.req.json().catch(() => ({}))) as TrackVisitBody;

		const rawPostSlug = typeof body.postSlug === 'string' ? body.postSlug.trim() : '';
		const postSlug = decodePostSlug(rawPostSlug);
		const rawPostTitle = typeof body.postTitle === 'string' ? body.postTitle.trim() : '';
		const rawPostUrl = typeof body.postUrl === 'string' ? body.postUrl.trim() : '';
		const rawSiteId = typeof body.siteId === 'string' ? body.siteId.trim() : '';

		if (!postSlug) {
			return c.json({ message: 'postSlug is required' }, 400);
		}

		const now = Date.now();
		const today = new Date(now).toISOString().slice(0, 10);
		const domain = extractDomain(rawPostUrl) || extractDomain(postSlug);

		const db = c.env.CWD_DB;
		const [page] = await db.batch<{ pv: number }>([
			db.prepare(
				`INSERT INTO page_stats (site_id, post_slug, post_title, post_url, pv, last_visit_at, created_at, updated_at)
				 VALUES (?, ?, ?, ?, 1, ?, ?, ?)
				 ON CONFLICT(site_id, post_slug) DO UPDATE SET
				   pv = pv + 1, last_visit_at = excluded.last_visit_at, updated_at = excluded.updated_at,
				   post_title = excluded.post_title, post_url = excluded.post_url
				 RETURNING pv`
			).bind(rawSiteId, postSlug, rawPostTitle || null, rawPostUrl || null, now, now, now),
			db.prepare(
				`INSERT INTO page_visit_daily (date, site_id, domain, count, created_at, updated_at)
				 VALUES (?, ?, ?, 1, ?, ?)
				 ON CONFLICT(date, site_id, COALESCE(domain, '')) DO UPDATE SET
				   count = count + 1, updated_at = excluded.updated_at`
			).bind(today, rawSiteId, domain, now, now),
		]);

		return c.json({ success: true, pv: page.results[0].pv });
	} catch (e: any) {
		return c.json({ message: e.message || '记录访问数据失败' }, 500);
	}
};
