// Consistent online backup of the SQLite database (safe while the API is running).
//   node scripts/backup-db.mjs            -> ./backups/gojulex-YYYYMMDD-HHMMSS.db
//   BACKUP_DIR=/data/backups BACKUP_KEEP=14 node scripts/backup-db.mjs
// Uses SQLite's VACUUM INTO, which writes a transactionally consistent copy
// (a plain file copy of a live WAL database can be torn). Run it from cron /
// a scheduled task, and copy the backups off the server.
import fs from 'fs';
import path from 'path';
import { prisma } from '../src/db.js';

const dir = path.resolve(process.env.BACKUP_DIR || './backups');
const keep = Math.max(1, Number(process.env.BACKUP_KEEP || 14));
fs.mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const target = path.join(dir, `gojulex-${stamp}.db`).replace(/\\/g, '/');

try {
  // VACUUM INTO does not accept bound parameters; the path is built from our own constants only.
  if (target.includes("'")) throw new Error('Backup path must not contain a single quote.');
  await prisma.$executeRawUnsafe(`VACUUM INTO '${target}'`);
  const size = (fs.statSync(target).size / 1024).toFixed(0);
  console.log(`Backup written: ${target} (${size} KB)`);

  const old = fs.readdirSync(dir).filter((f) => /^gojulex-.*\.db$/.test(f)).sort().reverse().slice(keep);
  old.forEach((f) => fs.unlinkSync(path.join(dir, f)));
  if (old.length) console.log(`Pruned ${old.length} old backup(s); keeping ${keep}.`);
} catch (e) {
  console.error('Backup failed:', e.message);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
