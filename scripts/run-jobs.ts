// Run all scheduled jobs once (reminders, chasers, offer expiry, etc.). Usage: npm run jobs [-- --monthly]
import fs from 'fs';
import path from 'path';
(() => {
  const p = path.resolve(process.cwd(), '.env');
  if (!fs.existsSync(p)) return;
  for (const line of fs.readFileSync(p, 'utf8').split('\n')) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^"(.*)"$/, '$1');
  }
})();
import('../src/lib/jobs').then(async ({ runAllJobs }) => {
  const r = await runAllJobs({ forceMonthly: process.argv.includes('--monthly') });
  console.log('Jobs complete:', r);
  const { resetDbHandle } = await import('../src/lib/db');
  resetDbHandle();
  process.exit(0);
});
