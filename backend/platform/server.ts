import {syncControlledSafetyMetadata} from '../moduleDefaults';
/** Independent Cloud Run / local HTTP entrypoint for MEMS. */
import {ensureToolCatalogue} from '../maintenanceToolCatalogue';
import {ensureSupplierRelationshipTemplate} from '../supplierRelationshipTemplate';
import {ensureHaccpMaster} from '../haccpMaster';
import {syncSiteContent} from '../siteContent';
import {ensureMaturityMaster,maturityMasterHealth} from '../maturityMaster';
import {ensureGithubKpis} from '../hrKpiMaster';
import {ensureAssetFailureMaster,failureMasterHealth} from '../assetFailureMaster';
import {ensureEngineeringLibrary,engineeringLibraryHealth} from '../assetEngineeringLibrary';
import {ensureMaintenanceClassification,classificationHealth} from '../maintenanceClassificationMaster';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { handler } from '../index';
import { error } from './sdk';

const port = Number(process.env.PORT || 8080);
const staticRoot = resolve(process.cwd(), 'dist');
const maxRequestBytes = 15 * 1024 * 1024;
const mime: Record<string, string> = {
    '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8', '.json': 'application/json',
    '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
    '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8',
};
function sendJson(res: import('node:http').ServerResponse, statusCode: number, body: unknown) {
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
    });
    res.end(JSON.stringify(body));
}
const server = createServer(async (req, res) => {
    try {
        const url = new URL(req.url || '/', 'http://localhost');
        const path = url.pathname;
        // Cloud Run reserves some paths ending in z. Use /health for external verification.
        if (path === '/health' || path === '/healthz') {
            const draft=url.searchParams.get('maintenanceDraft')==='1'&&process.env.MEMS_ENVIRONMENT==='development'?await classificationHealth():undefined;
            const masterSync=url.searchParams.get('masterSync')==='1'&&process.env.MEMS_ENVIRONMENT==='development'&&process.env.MEMS_FIREBASE_PROJECT_ID&&process.env.MEMS_FIREBASE_PROJECT_ID!=='mems2026'?{failureDiagnostics:await failureMasterHealth().catch(e=>({verified:false,error:e instanceof Error?e.message:String(e)})),engineeringLibrary:await engineeringLibraryHealth().catch(e=>({verified:false,error:e instanceof Error?e.message:String(e)})),safety:await syncControlledSafetyMetadata(false).then(s=>({verified:s.changed===0&&s.changes.some(x=>x.module==='HRM'&&x.key==='skillsMaster'&&x.unchanged),lists:s.changes.length,changed:s.changed,hrSkills:s.changes.find(x=>x.module==='HRM'&&x.key==='skillsMaster')?.sourceCount||0}))}:undefined;
            const maturitySync=url.searchParams.get('maturitySync')==='1'&&process.env.MEMS_ENVIRONMENT==='development'&&process.env.MEMS_FIREBASE_PROJECT_ID&&process.env.MEMS_FIREBASE_PROJECT_ID!=='mems2026'?await maturityMasterHealth().catch(()=>({verified:false})):undefined;
            return sendJson(res, 200, { service: 'mems-independent', ok: true, revision: process.env.MEMS_DEPLOY_SHA || 'local', ...(draft?{maintenanceDraft:draft}:{}),...(masterSync?{masterSync}:{}),...(maturitySync?{maturitySync}:{}) });
        }
        if (path.startsWith('/api/')) {
            if (!process.env.MEMS_FIREBASE_PROJECT_ID || !process.env.MEMS_STORAGE_BUCKET) {
                return sendJson(res, 503, { error: 'Independent environment is not configured.' });
            }
            if (process.env.MEMS_FIREBASE_PROJECT_ID === 'mems2026' &&
                process.env.MEMS_ALLOW_LIVE_DATA !== 'I_ACKNOWLEDGE_THE_RISK') {
                return sendJson(res, 503, { error: 'Live Firebase access is blocked until explicitly approved.' });
            }
            // A full maturity master is sent as a JSON string, whose escaping adds
            // overhead. Keep the larger allowance confined to that guarded route.
            const requestLimit=path==='/api/admin/maturity/upload'?24*1024*1024:maxRequestBytes;
            let size = 0;
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
                size += (chunk as Buffer).length;
                if (size > requestLimit) return sendJson(res, 413, { error: 'Request body too large.' });
                chunks.push(chunk as Buffer);
            }
            let body: unknown = {};
            if (size > 0) {
                try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
                catch { return sendJson(res, 400, { error: 'JSON request expected.' }); }
            }
            const forwardedFor = req.headers['x-forwarded-for'];
            const clientIp = typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : req.socket.remoteAddress || '';
            const response = await handler({
                httpMethod: req.method || 'GET', rawPath: path,
                body, headers: req.headers,
                queryStringParameters: Object.fromEntries(url.searchParams),
                requestContext: { http: { method: req.method, sourceIp: clientIp } },
            });
            res.writeHead(response.statusCode, response.headers);
            return res.end(response.body);
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') return sendJson(res, 405, { error: 'Method not allowed.' });
        // Serve only published Vite assets. Never expose backend source, secrets or repository files.
        const candidate = resolve(staticRoot, '.' + decodeURIComponent(path));
        if (candidate !== staticRoot && !candidate.startsWith(staticRoot + sep)) {
            return sendJson(res, 403, { error: 'Forbidden.' });
        }
        let filePath = candidate;
        let file = await stat(filePath).catch(() => null);
        if (!file?.isFile()) {
            if (extname(candidate) || path.startsWith('/assets/')) return sendJson(res, 404, { error: 'Not found.' });
            filePath = resolve(staticRoot, 'index.html');
            file = await stat(filePath).catch(() => null);
        }
        if (!file?.isFile()) return sendJson(res, 503, { error: 'Frontend has not been built.' });
        const bytes = await readFile(filePath);
        const contentType = mime[extname(filePath)] || 'application/octet-stream';
        res.writeHead(200, {
            'Content-Type': contentType,
            'X-Content-Type-Options': 'nosniff',
            'Cache-Control': filePath.endsWith('index.html') ? 'no-store' : 'public,max-age=3600',
        });
        return res.end(req.method === 'HEAD' ? undefined : bytes);
    } catch (err) {
        console.error('MEMS server error', err instanceof Error ? err.message : 'unknown');
        const response = error('Internal server error.', 500);
        if (!res.headersSent) res.writeHead(response.statusCode, response.headers);
        return res.end(response.body);
    }
});
server.requestTimeout = 90000;
async function start(){
 if(process.env.MEMS_ENVIRONMENT==='development'){try{const c=await ensureToolCatalogue();console.log('Maintenance tool catalogue published: '+c.count+' entries, '+c.version);}catch(e){console.error('Maintenance tool catalogue import failed; retry from MEMS Admin.',e);}}
 if(process.env.MEMS_ENVIRONMENT==='development' && process.env.MEMS_FIREBASE_PROJECT_ID && process.env.MEMS_FIREBASE_PROJECT_ID!=='mems2026'){
  try{const s=await ensureMaintenanceClassification();console.log('Maintenance classification: '+s.status+' · '+s.categories+' categories · '+s.subcategories+' subcategories');}
  catch(e){console.error('Maintenance classification seed incomplete; retry from Maintenance metadata.',e);}
 }
 server.listen(port, '0.0.0.0', () => {
  console.log('Independent MEMS HTTP service listening on :' + port);
  if(process.env.MEMS_ENVIRONMENT==='development' && process.env.MEMS_FIREBASE_PROJECT_ID && process.env.MEMS_FIREBASE_PROJECT_ID!=='mems2026') {
   void syncControlledSafetyMetadata(true).then(async s=>{console.log('GitHub HR, Safety and PM metadata synchronized: '+s.changed+' changed lists');}).catch(e=>console.error('Controlled metadata synchronization failed; retry from MEMS Admin.',e));
   void (async()=>{for(let i=0;i<5;i++){try{console.log('Asset failure metadata: '+JSON.stringify(await ensureAssetFailureMaster()));return;}catch(e){console.error('Asset failure metadata seed attempt '+(i+1),e);if(i<4)await new Promise(r=>setTimeout(r,5000*(i+1)));}}})();
   void (async()=>{for(let i=0;i<5;i++){try{console.log('Asset engineering library: '+JSON.stringify(await ensureEngineeringLibrary()));return;}catch(e){console.error('Asset engineering library publication attempt '+(i+1),e);if(i<4)await new Promise(r=>setTimeout(r,8000*(i+1)));}}})();
   void ensureHaccpMaster().then(s=>console.log('HACCP master database verified: '+s.loaded+', '+s.version)).catch(e=>console.error('HACCP master publication failed; retry from Quality metadata.',e));
   void (async()=>{for(let i=0;i<3;i++){try{console.log('Website texts and documentation: '+JSON.stringify(await syncSiteContent()));return;}catch(e){console.error('Website texts were not synchronized, attempt '+(i+1),e);if(i<2)await new Promise(r=>setTimeout(r,5000));}}})();
   void (async()=>{let ready=false;for(let i=0;i<3;i++){try{console.log('GitHub KPI master synchronized: '+JSON.stringify(await ensureGithubKpis()));ready=true;break;}catch(e){console.error('KPI master synchronization attempt '+(i+1)+' failed.',e);if(i<2)await new Promise(r=>setTimeout(r,5000*(i+1)));}}if(!ready){console.error('Maturity master publication deferred until the GitHub KPI mirror is available.');return;}try{await ensureMaturityMaster();}catch(e){console.error('Maturity master publication failed; retry from MEMS Admin.',e);}})();
   void ensureSupplierRelationshipTemplate().then(s=>console.log('SRM template database verified: '+s.questionCount+' questions, '+s.version)).catch(e=>console.error('SRM template publication failed; retry from MEMS Admin.',e));
  }
 });
}
void start();

