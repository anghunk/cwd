import { env } from 'cloudflare:test';
import { Hono } from 'hono';
import type { Bindings } from '../../bindings';
import { ensureSchema } from '../../utils/dbMigration';
import { trackVisit } from './trackVisit';
import { getPagePv } from './getPagePv';

import { describe, it, expect, vi } from 'vitest'
import { getComments } from './getComments'

vi.mock('nodemailer', () => ({ createTransport: vi.fn() }));

describe('getComments slug normalization', () => {
  const createMockContext = (slug: string) => {
    const bindMock = vi.fn().mockReturnValue({
      all: vi.fn().mockResolvedValue({ results: [] }),
      first: vi.fn().mockResolvedValue(null)
    })
    
    const prepareMock = vi.fn().mockReturnValue({
      bind: bindMock
    })

    const c = {
      req: {
        query: (key: string) => {
           if (key === 'post_slug') return slug
           return undefined
        }
      },
      env: {
        CWD_DB: {
          prepare: prepareMock
        }
      },
      json: vi.fn(),
      executionCtx: {
        waitUntil: vi.fn()
      }
    } as any
    
    return { c, prepareMock, bindMock }
  }

  it('should query both variants for relative path without trailing slash', async () => {
    const { c, bindMock } = createMockContext('/1.html')
    
    await getComments(c)
    
    // We expect the bind to be called with arguments including both variants
    // The first call to bind should be for the main query (or we check all calls)
    const calls = bindMock.mock.calls
    const allArgs = calls.flat()
    
    expect(allArgs).toContain('/1.html')
    expect(allArgs).toContain('/1.html/')
  })

  it('should query both variants for relative path with trailing slash', async () => {
    const { c, bindMock } = createMockContext('/1.html/')
    
    await getComments(c)
    
    const calls = bindMock.mock.calls
    const allArgs = calls.flat()
    
    expect(allArgs).toContain('/1.html')
    expect(allArgs).toContain('/1.html/')
  })
  
  it('should query both variants for full URL', async () => {
    const { c, bindMock } = createMockContext('https://example.com/foo')
    
    await getComments(c)
    
    const calls = bindMock.mock.calls
    const allArgs = calls.flat()
    
    expect(allArgs).toContain('https://example.com/foo')
    expect(allArgs).toContain('https://example.com/foo/')
  })

  it('should handle root path correctly', async () => {
    const { c, bindMock } = createMockContext('/')
    
    await getComments(c)
    
    const calls = bindMock.mock.calls
    const allArgs = calls.flat()
    
    expect(allArgs).toContain('/')
  })
})

describe('public visit statistics', () => {
	const bindings = env as Bindings;
	const db = bindings.CWD_DB;
	const app = new Hono<{ Bindings: Bindings }>().post('/visit', trackVisit).get('/pv', getPagePv);
	const visit = (postSlug: string, siteId = '') =>
		app.request('/visit', { method: 'POST', body: JSON.stringify({ postSlug, siteId }) }, bindings);

	it('returns incremented PV and counts concurrent visits by site and domain', async () => {
		await db.exec('CREATE TABLE Comment (site_id TEXT, post_url TEXT)');
		await ensureSchema(bindings);
		const responses = await Promise.all(Array.from({ length: 5 }, () => visit('/article')));
		const counts = await Promise.all(responses.map((res) => res.json<{ pv: number }>().then((body) => body.pv)));
		expect(counts.sort()).toEqual([1, 2, 3, 4, 5]);
		expect(await (await visit('/article', 'blog')).json()).toEqual({ success: true, pv: 1 });
		await visit('https://example.org/article');
		expect((await db.prepare('SELECT count FROM page_visit_daily ORDER BY count').all()).results).toEqual([
			{ count: 1 }, { count: 1 }, { count: 5 },
		]);
		expect(await (await app.request('/pv?post_slug=/article', {}, bindings)).json()).toMatchObject({ pv: 5 });
	});

	it('rejects empty slugs and rolls back page PV if daily accounting fails', async () => {
		await db.exec('CREATE TABLE Comment (site_id TEXT, post_url TEXT)');
		await ensureSchema(bindings);
		expect((await visit('')).status).toBe(400);
		await db.exec('DROP INDEX uq_daily_visit');
		expect((await visit('/failed')).status).toBe(500);
		expect(await db.prepare('SELECT * FROM page_stats').first()).toBeNull();
	});
});
