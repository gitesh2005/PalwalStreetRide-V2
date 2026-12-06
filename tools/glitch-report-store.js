import { createHash, randomUUID } from 'node:crypto';
import { link, mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const reportFolder = fileURLToPath(new URL('../glitch-reports/', import.meta.url));
export const maxReportBytes = 1024 * 1024;
const reportId = /^[a-f0-9]{32}$/;

function isReport(entry) {
 return entry && typeof entry === 'object' && typeof entry.timestamp === 'string' &&
  Number.isFinite(Date.parse(entry.timestamp)) && Array.isArray(entry.vehicle?.position) &&
  entry.vehicle.position.length === 3 && entry.vehicle.position.every(Number.isFinite);
}

function reportPath(id, folder) {
 if (!reportId.test(String(id))) throw new Error('Use a report ID from the glitch report list.');
 return join(folder, id + '.json');
}

async function writeReport(path, report, replace = false) {
 const temporary = path + '.' + randomUUID() + '.tmp';
 try {
  await writeFile(temporary, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
  if (replace) await rename(temporary, path);
  else await link(temporary, path);
 } finally {
  await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
 }
}

export async function saveOpenReport(entry, folder = reportFolder) {
 if (!isReport(entry)) throw new TypeError('Invalid glitch capture.');
 const { id: suppliedId, status, resolution, resolvedAt, ...snapshot } = entry;
 const id = reportId.test(String(suppliedId)) ? suppliedId : createHash('sha256')
  .update(JSON.stringify([entry.timestamp, entry.vehicle.position, entry.camera?.position, entry.note, entry.screenshot]))
  .digest('hex').slice(0, 32);
 const path = reportPath(id, folder);
 const report = { id, status: 'open', ...snapshot };
 await mkdir(folder, { recursive: true });
 try {
  await writeReport(path, report);
  return { id, added: true };
 } catch (error) {
  if (error.code !== 'EEXIST') throw error;
  return { id, added: false };
 }
}

export async function listGlitchReports(folder = reportFolder) {
 const files = await readdir(folder).catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return [];
 });
 const reports = await Promise.all(files.filter(file => reportId.test(file.slice(0, -5)) && file.endsWith('.json'))
  .map(async file => JSON.parse(await readFile(join(folder, file), 'utf8'))));
 return reports.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

export async function resolveGlitchReport(id, resolution, folder = reportFolder) {
 if (!resolution?.trim()) throw new Error('Describe the verified fix in the resolution note.');
 const path = reportPath(id, folder);
 const report = JSON.parse(await readFile(path, 'utf8'));
 if (report.status === 'resolved') return report;
 const resolved = { ...report, status: 'resolved', resolvedAt: new Date().toISOString(), resolution: resolution.trim() };
 await writeReport(path, resolved, true);
 return resolved;
}

async function main([command, value, ...rest]) {
 switch (command) {
  case 'import': {
   if (!value) throw new Error('Provide an exported glitch report JSON file.');
   const content = JSON.parse((await readFile(value, 'utf8')).replace(/^\uFEFF/, ''));
   const entries = Array.isArray(content) ? content : Array.isArray(content?.entries) ? content.entries : [content];
   if (!entries.every(isReport)) throw new Error('The file contains an invalid glitch capture.');
   let added = 0;
   for (const entry of entries) if ((await saveOpenReport(entry)).added) added++;
   console.log(`Imported ${added} of ${entries.length} reports. Existing reports were kept.`);
   break;
  }
  case 'resolve': {
   const report = await resolveGlitchReport(value, rest.join(' '));
   console.log(`${report.id}  ${report.status}  ${report.resolution}`);
   break;
  }
  case 'list': {
   const reports = await listGlitchReports();
   for (const { id, status, timestamp, district, note } of reports) {
    console.log(`${id}  ${status}  ${timestamp}  ${district?.name ?? ''}  ${note ?? ''}`);
   }
   if (!reports.length) console.log('No saved reports.');
   break;
  }
  default:
   throw new Error('Use list, import <file>, or resolve <id> <verified fix>.');
 }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
 main(process.argv.slice(2)).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
 });
}
