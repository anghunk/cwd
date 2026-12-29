import { defineWorkersConfig } from '@cloudflare/vitest-pool-workers/config';

export default defineWorkersConfig({
	test: {
		poolOptions: {
			workers: {
				miniflare: { d1Databases: ['CWD_DB'] },
				wrangler: { configPath: './wrangler.jsonc' },
			},
		},
	},
});
