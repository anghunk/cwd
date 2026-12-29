import { env } from 'cloudflare:test';
import type { Bindings } from '../bindings';
import { saveStatsData } from '../api/admin/importStats';
import { describe, expect, it, vi } from 'vitest';
import { ensureSchema } from './dbMigration';

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));

function createMockEnv(commentColumns: Array<{ name: string }>) {
	const executedSql: string[] = [];
	const prepare = vi.fn((sql: string) => ({
		async first() { return { present: 1 }; },
		async all() {
			if (sql === 'PRAGMA table_info(Comment)') {
				return { results: commentColumns };
			}
			return { results: [{ name: 'site_id' }] };
		},
		async run() {
			executedSql.push(sql);
			return { success: true };
		},
	}));

	return {
		env: { CWD_DB: { prepare } } as any,
		executedSql,
	};
}

describe('ensureSchema Comment.post_url migration', () => {
	it('adds post_url to an existing Comment table when it is missing', async () => {
		const { env, executedSql } = createMockEnv([{ name: 'id' }, { name: 'post_slug' }]);

		await ensureSchema(env);

		expect(executedSql).toContain('ALTER TABLE Comment ADD COLUMN post_url TEXT');
	});

	it('does not alter Comment when post_url already exists', async () => {
		const { env, executedSql } = createMockEnv([{ name: 'id' }, { name: 'post_url' }]);

		await ensureSchema(env);

		expect(executedSql).not.toContain('ALTER TABLE Comment ADD COLUMN post_url TEXT');
	});
});

it('merges duplicate daily counts on migration and repeat backup imports', async () => {
	const bindings = env as Bindings;
	const db = bindings.CWD_DB;
	await db.exec('CREATE TABLE Comment (site_id TEXT, post_url TEXT)');
	await db.exec('CREATE TABLE page_visit_daily (id INTEGER PRIMARY KEY, date TEXT, domain TEXT, count INTEGER, created_at INTEGER, updated_at INTEGER)');
	await db.exec("INSERT INTO page_visit_daily VALUES (1,'2026-01-01',NULL,2,2,3),(2,'2026-01-01','',4,1,5),(3,'2026-01-01','a',1,1,1)");
	expect(await ensureSchema(bindings)).toBe(true);
	expect(await ensureSchema(bindings)).toBe(true);
	const read = () => db.prepare('SELECT count, created_at, updated_at FROM page_visit_daily ORDER BY count DESC').all();
	expect((await read()).results).toEqual([
		{ count: 6, created_at: 1, updated_at: 5 },
		{ count: 1, created_at: 1, updated_at: 1 },
	]);
	const backup = { page_visit_daily: [2, 5].map((count) => ({ date: '2026-01-01', domain: null, count, created_at: 1, updated_at: 5 })) };
	await saveStatsData(bindings, backup);
	await saveStatsData(bindings, backup);
	expect((await read()).results.map((row) => row.count)).toEqual([7, 1]);
	const row = { id: 80, date: '2026-02-01', count: 3, created_at: 1, updated_at: 5 };
	await saveStatsData(bindings, { page_visit_daily: [row, { ...row, date: '2026-02-02' }] });
	expect(await db.prepare('SELECT date FROM page_visit_daily WHERE id = 80').first('date')).toBe(row.date);
	expect((await read()).results).toHaveLength(4);
});
