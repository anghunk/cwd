import { Context } from 'hono';
import { Bindings } from '../../bindings';

async function ensureStatsTables(env: Bindings) {
	await env.CWD_DB.prepare(
		'CREATE TABLE IF NOT EXISTS page_stats (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT NOT NULL DEFAULT "", post_slug TEXT NOT NULL, post_title TEXT, post_url TEXT, pv INTEGER NOT NULL DEFAULT 0, last_visit_at INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE(site_id, post_slug))'
	).run();

	await env.CWD_DB.prepare(
		'CREATE TABLE IF NOT EXISTS page_visit_daily (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, domain TEXT, count INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, site_id TEXT NOT NULL DEFAULT "")'
	).run();

	await env.CWD_DB.prepare(
		'CREATE TABLE IF NOT EXISTS Likes (id INTEGER PRIMARY KEY AUTOINCREMENT, site_id TEXT NOT NULL DEFAULT "", page_slug TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, UNIQUE(site_id, page_slug, user_id))'
	).run();
}

export const saveStatsData = async (env: Bindings, data: any) => {
	await ensureStatsTables(env);

	const stmts: any[] = [];

	if (Array.isArray(data.page_stats)) {
		for (const item of data.page_stats) {
			const fields = [
				'post_slug',
				'post_title',
				'post_url',
				'pv',
				'last_visit_at',
				'created_at',
				'updated_at',
				'site_id'
			];
			const values = [
				item.post_slug,
				item.post_title,
				item.post_url,
				item.pv,
				item.last_visit_at,
				item.created_at,
				item.updated_at,
				item.site_id || ""
			];
			if (item.id) {
				fields.unshift('id');
				values.unshift(item.id);
			}
			const placeholders = fields.map(() => '?').join(', ');
			stmts.push(
				env.CWD_DB.prepare(
					`INSERT OR REPLACE INTO page_stats (${fields.join(', ')}) VALUES (${placeholders})`
				).bind(...values)
			);
		}
	}

	if (Array.isArray(data.page_visit_daily)) {
		// 旧备份同一天可能有多条记录。先按唯一索引归并，重复导入时覆盖汇总值。
		const daily = new Map<string, {
			id?: number;
			date: string;
			domain: string | null;
			site_id: string;
			count: number;
			created_at: number;
			updated_at: number;
		}>();
		for (const item of data.page_visit_daily) {
			const site = item.site_id || '';
			const domain = item.domain || null;
			const key = JSON.stringify([item.date, site, domain]);
			const row = daily.get(key);
			if (row) {
				row.count += Number(item.count);
				row.created_at = Math.min(row.created_at, item.created_at);
				row.updated_at = Math.max(row.updated_at, item.updated_at);
			} else {
				daily.set(key, { ...item, site_id: site, domain, count: Number(item.count) });
			}
		}
		for (const row of daily.values()) {
			stmts.push(
				env.CWD_DB.prepare(
					`INSERT INTO page_visit_daily (id, date, domain, count, created_at, updated_at, site_id)
					 VALUES (CASE WHEN EXISTS (SELECT 1 FROM page_visit_daily WHERE id = ?) THEN NULL ELSE ? END, ?, ?, ?, ?, ?, ?)
					 ON CONFLICT(date, site_id, COALESCE(domain, '')) DO UPDATE SET
					   count = excluded.count, created_at = excluded.created_at, updated_at = excluded.updated_at`
				).bind(row.id || null, row.id || null, row.date, row.domain, row.count, row.created_at, row.updated_at, row.site_id)
			);
		}
	}

	if (Array.isArray(data.likes)) {
		for (const item of data.likes) {
			const fields = ['page_slug', 'user_id', 'created_at', 'site_id'];
			const values = [item.page_slug, item.user_id, item.created_at, item.site_id || ""];
			if (item.id) {
				fields.unshift('id');
				values.unshift(item.id);
			}
			const placeholders = fields.map(() => '?').join(', ');
			stmts.push(
				env.CWD_DB.prepare(
					`INSERT OR REPLACE INTO Likes (${fields.join(', ')}) VALUES (${placeholders})`
				).bind(...values)
			);
		}
	}

	const BATCH_SIZE = 50;
	for (let i = 0; i < stmts.length; i += BATCH_SIZE) {
		const batch = stmts.slice(i, i + BATCH_SIZE);
		await env.CWD_DB.batch(batch);
	}
};

export const importStats = async (c: Context<{ Bindings: Bindings }>) => {
	try {
		const body = await c.req.json();
		if (!body || typeof body !== 'object') {
			return c.json({ message: '数据格式错误' }, 400);
		}

		await saveStatsData(c.env, body);

		const statsCount =
			(body.page_stats?.length || 0) +
			(body.page_visit_daily?.length || 0) +
			(body.likes?.length || 0);
		return c.json({ message: `成功导入 ${statsCount} 条统计数据` });
	} catch (e: any) {
		console.error(e);
		return c.json({ message: e.message || '导入统计数据失败' }, 500);
	}
};
