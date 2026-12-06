import { normalizePath } from 'vite';
import { GLITCH_REPORT_ENDPOINT } from '../src/app-features.js';
import { maxReportBytes, reportFolder, saveOpenReport } from './glitch-report-store.js';
const viteDefaultDeny = ['.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**'];

export function glitchReportArchive(folder = reportFolder) {
 const privateFiles = normalizePath(folder).replace(/\/$/, '') + '/**';
 return {
  name: 'palwal-glitch-report-archive',
  config() {
   return { server: {
    fs: { deny: [...viteDefaultDeny, '**/glitch-reports/**', privateFiles] },
    watch: { ignored: [privateFiles] },
   } };
  },
  configureServer(server) {
   server.middlewares.use(async (req, res, next) => {
    if (req.url !== GLITCH_REPORT_ENDPOINT) return next();
    const send = (status, data) => {
     res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
     res.end(JSON.stringify(data));
    };
    if (req.method !== 'POST') return send(405, { error: 'POST required' });
    const { host, origin } = req.headers;
    if (!host || (origin !== 'http://' + host && origin !== 'https://' + host)) {
     return send(403, { error: 'Submit from the local game' });
    }
    if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
     return send(415, { error: 'JSON required' });
    }
    const chunks = [];
    let size = 0;
    try {
     for await (const chunk of req.iterator({ destroyOnReturn: false })) {
      size += chunk.length;
      if (size > maxReportBytes) {
       req.resume();
       return send(413, { error: 'Glitch capture is too large' });
      }
      chunks.push(chunk);
     }
     const entry = JSON.parse(Buffer.concat(chunks).toString('utf8'));
     const saved = await saveOpenReport(entry, folder);
     send(saved.added ? 201 : 200, saved);
    } catch (error) {
     if (error instanceof SyntaxError || error instanceof TypeError) send(400, { error: 'Invalid glitch capture' });
     else send(500, { error: 'Could not write to the report folder' });
    }
   });
  },
 };
}
