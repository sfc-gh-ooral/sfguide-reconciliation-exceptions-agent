// Captures landing-page screenshots (docs/images) and catalog cards (docs/catalog, 960x600 JPG)
// from the hosted example in docs/try, served locally under the GitHub Pages base path.
// Usage: npm run build:example && node scripts/capture-screenshots.mjs   (needs python3 with Pillow for the cards)
import { execSync, spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PORT = 4719;
const BASE = `http://127.0.0.1:${PORT}/sfguide-reconciliation-exceptions-agent/try`; // must match basePath in next.config.ts
const CARD_ID = 'reconciliation-exceptions-agent';
mkdirSync('docs/images', { recursive: true }); mkdirSync('docs/catalog', { recursive: true });
execSync('rm -rf /tmp/rec-pages && mkdir -p /tmp/rec-pages && cp -R docs /tmp/rec-pages/sfguide-reconciliation-exceptions-agent');
const server = spawn('python3', ['-m', 'http.server', String(PORT), '--bind', '127.0.0.1'], { cwd: '/tmp/rec-pages', stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 1200));

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, colorScheme: 'light' });
const page = await ctx.newPage();
const shots = [];
const shot = async (name) => { const f = `docs/images/${name}.jpg`; await page.screenshot({ path: f, type: 'jpeg', quality: 85 }); shots.push(f); };
const go = async (path) => { await page.goto(BASE + path); await page.waitForTimeout(1500); };
const btn = (name) => page.getByRole('button', { name, exact: true });

await go('/'); await shot('01-overview');

await go('/matching/');
await btn('1.00').click(); await btn('1 day').click(); await btn('80').click();
await btn('Rerun matching').click(); await page.waitForSelector('text=Rerun replayed', { timeout: 20000 }); await page.waitForTimeout(400);
await shot('02-matching-rerun');

await go('/queue/'); await shot('03-exception-queue');

await go('/break/?id=BK-GL002313-BL002307');
await btn('Explain this break').click(); await page.waitForSelector('text=Root cause', { timeout: 20000 });
await page.waitForSelector('text=Suggested code', { timeout: 20000 }); await page.waitForTimeout(400);
await page.evaluate(() => window.scrollTo(0, 230)); await page.waitForTimeout(300);
await shot('04-break-confirm-disagrees');

await go('/break/?id=BK-BL002308');
await btn('Explain this break').click(); await page.waitForSelector('text=Suggested code', { timeout: 20000 }); await page.waitForTimeout(300);
await page.evaluate(() => window.scrollTo(0, 230)); await page.waitForTimeout(300);
await shot('05-break-bounced-between-teams');

await go('/break/?id=BK-GL002307-BL002301'); await page.evaluate(() => window.scrollTo(0, 230)); await page.waitForTimeout(300);
await shot('06-break-name-mismatch');

await go('/queue/');
await page.getByRole('button', { name: 'Which breaks over 10 days old involve the same counterparty?' }).click();
await page.waitForSelector('text=Q: Which breaks', { timeout: 20000 }); await page.waitForTimeout(400);
await page.locator('text=Ask about the queue').scrollIntoViewIfNeeded(); await page.evaluate(() => window.scrollBy(0, -90)); await page.waitForTimeout(300);
await shot('07-ask-the-queue');

// Phone width
const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: 'dark' });
const pp = await phone.newPage(); await pp.goto(BASE + '/'); await pp.waitForTimeout(1500);
await pp.screenshot({ path: 'docs/images/08-phone-dark.jpg', type: 'jpeg', quality: 80 });
await browser.close(); server.kill();

// Cards: the first six screenshots, resized to 960x600 and kept under 100 KB.
execSync(`python3 - <<'EOF'
from PIL import Image
import os
names = ${JSON.stringify(shots.slice(0, 6))}
for i, f in enumerate(names, 1):
    im = Image.open(f).convert('RGB').resize((960, 600), Image.LANCZOS)
    out = 'docs/catalog/${CARD_ID}-%d.jpg' % i
    for q in range(88, 40, -4):
        im.save(out, 'JPEG', quality=q, optimize=True, progressive=True)
        if os.path.getsize(out) < 100_000: break
    print(out, os.path.getsize(out))
EOF`, { stdio: 'inherit' });
console.log('screenshots:', shots.length + 1);
