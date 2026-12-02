import { chromium } from 'playwright';
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1902, height: 1536 } });
await p.goto('file:///srv/kei/work/campus-nav-3d/docs/audit/campus-plan.svg', { waitUntil: 'load' });
await p.waitForTimeout(800);
await p.screenshot({ path: '.tmp/campus-plan.png', animations: 'disabled', timeout: 60000 });
await b.close();
console.log('ok');
