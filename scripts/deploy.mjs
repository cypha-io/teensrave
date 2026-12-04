#!/usr/bin/env node
// Build and deploy TeensRave to Cloudflare Workers without baking local secrets into the bundle.
//
// @opennextjs/cloudflare embeds values from .env* files into the worker. Local files point at the Neon *dev*
// branch, so they are moved aside for the build; production values come only from Worker secrets
// (`wrangler secret put …`) and the vars in wrangler.jsonc.
//
// Usage: npm run deploy                    build + deploy production (teensrave.com, Neon production branch)
//        npm run deploy -- --env staging  build + deploy staging (workers.dev, Neon dev branch)
//        npm run deploy -- --dry          build + secret scan only
import { execSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = process.cwd();
const dry = process.argv.includes('--dry');
const envIdx = process.argv.indexOf('--env');
const targetEnv = envIdx > -1 ? process.argv[envIdx + 1] : '';
if (targetEnv && !/^[a-z][a-z0-9-]*$/.test(targetEnv)) throw new Error(`Invalid --env ${targetEnv}`);

const ENV_FILES = ['.env', '.env.local', '.env.production', '.env.production.local', '.env.development', '.env.development.local'];
const SECRET_VARS = ['DATABASE_URL', 'JWT_SECRET', 'CHALE_API_KEY', 'CLOUDINARY_API_SECRET', 'CLOUDINARY_API_KEY', 'ADMIN_PASSWORD', 'CLOUDFLARE_EMAIL_TOKEN'];
const stash = mkdtempSync(path.join(tmpdir(), 'teensrave-deploy-env-'));
const moved = [];

function restore() {
  while (moved.length) {
    const f = moved.pop();
    renameSync(path.join(stash, f), path.join(root, f));
  }
}
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    restore();
    process.exit(130);
  });
}

const blank = Object.fromEntries(SECRET_VARS.map((name) => [name, '']));
const run = (cmd) => execSync(cmd, { stdio: 'inherit', env: { ...process.env, ...blank } });

/** Fail if anything secret-looking ended up in the build output. */
function scan(dir) {
  const bad = [];
  const patterns = [
    /postgres(ql)?:\/\/[A-Za-z0-9_.-]+:[^"'\s@$`{}]+@[A-Za-z0-9.-]+/i,
    /npg_[A-Za-z0-9]{8,}/,
    /evt_[A-Za-z0-9]{20,}/, // Chale API key
    /JWT_SECRET["']?\s*[:=]\s*["'][^"']{8,}/,
    /CLOUDINARY_API_SECRET["']?\s*[:=]\s*["'][^"']{8,}/,
  ];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = path.join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.size < 20 * 1024 * 1024 && /\.(m?js|json|html|txt|map)$/.test(name)) {
        const text = readFileSync(p, 'utf8');
        // The Neon driver's docs placeholder (postgresql://user:password@host.tld/…) is not a secret.
        const checked = text.replace(/postgres(ql)?:\/\/user:password@host\.tld/gi, '');
        for (const re of patterns) if (re.test(checked)) bad.push(`${path.relative(root, p)} matches ${re}`);
      }
    }
  };
  walk(dir);
  return bad;
}

try {
  for (const f of ENV_FILES) {
    if (existsSync(path.join(root, f))) {
      renameSync(path.join(root, f), path.join(stash, f));
      moved.push(f);
    }
  }
  console.log(`▶ Building for Cloudflare (local env files set aside: ${moved.join(', ') || 'none'})`);
  run('npx opennextjs-cloudflare build');

  const leaks = scan(path.join(root, '.open-next'));
  if (leaks.length) {
    console.error('✖ Refusing to deploy: secrets found in the build output:\n  ' + leaks.join('\n  '));
    process.exitCode = 1;
  } else {
    console.log('✔ Build output contains no connection strings or secrets');
  }
} finally {
  restore();
}

if (!process.exitCode && !dry) {
  console.log(`▶ Deploying to Cloudflare Workers${targetEnv ? ` (env: ${targetEnv})` : ' (production)'}`);
  run(`npx opennextjs-cloudflare deploy${targetEnv ? ` --env ${targetEnv}` : ''}`);

  // Pages were prerendered without a database; request each twice so the cache holds live data.
  const base = targetEnv ? null : 'https://teensrave.com';
  if (base) {
    for (const page of ['/', '/events', '/gallery', '/experience']) {
      for (let i = 0; i < 2; i++) await fetch(base + page).catch(() => {});
    }
    console.log('✔ Warmed the page cache');
  }
}
