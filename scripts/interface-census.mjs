import {readdirSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,relative} from 'node:path';
import ts from 'typescript';

const root=process.cwd();
const dirs=['src/components','src/org','src/admin'];
const shared=new Set(['RichTable','Screen','Frame','SubmoduleHeader','DashboardPanel','DashboardMetric','DashboardBars','DashboardFigure','DashboardFilters','Field','TextArea','SearchField','SelectField','MultiSelectField','ConfirmSheet','Tabs','Button','PrimaryButton']);
const native=new Set(['table','select','dialog','input','textarea']);
const files=[];
function walk(dir){
 for(const entry of readdirSync(dir,{withFileTypes:true})){
  const path=join(dir,entry.name);
  if(entry.isDirectory())walk(path);else if(path.endsWith('.tsx'))files.push(path);
 }
}
dirs.forEach(walk);
const entries=[];
for(const file of files.sort()){
 const source=ts.createSourceFile(file,readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
 const uses={};const nativeSites=[];
 function visit(n){
  if(ts.isJsxOpeningElement(n)||ts.isJsxSelfClosingElement(n)){
   const tag=n.tagName.getText(source);
   if(shared.has(tag))uses[tag]=(uses[tag]??0)+1;
   if(native.has(tag)){const line=source.getLineAndCharacterOfPosition(n.getStart(source)).line+1;nativeSites.push({tag,line});}
  }
  ts.forEachChild(n,visit);
 }
 visit(source);
 if(Object.keys(uses).length||nativeSites.length)entries.push({file:relative(root,file),shared:uses,nativeSites});
}
const counts={};for(const e of entries)for(const [k,v] of Object.entries(e.shared))counts[k]=(counts[k]??0)+v;
const rawTables=entries.flatMap(e=>e.nativeSites.filter(s=>s.tag==='table').map(s=>e.file+':'+s.line));
const rawSelects=entries.flatMap(e=>e.nativeSites.filter(s=>s.tag==='select').map(s=>e.file+':'+s.line));
const report={scanned:files.length,matched:entries.length,sharedCounts:counts,rawTables,rawSelects,entries};
mkdirSync('artifacts/interface',{recursive:true});
writeFileSync('artifacts/interface/source-census.json',JSON.stringify(report,null,2));
writeFileSync('artifacts/interface/source-census.md',['# MEMS interface consumer census','','Scanned '+files.length+' TSX files; '+entries.length+' contain tracked JSX elements.','Native controls are review candidates, not failures; shared primitives, specialized print/financial tables and native opt-outs may be intentional. Dynamic aliases and runtime permission paths require manual review.','','## Shared component uses',...Object.entries(counts).sort().map(([k,v])=>'- '+k+': '+v),'','## Native table sites',...rawTables.map(x=>'- '+x),'','## Native select sites',...rawSelects.map(x=>'- '+x),''].join('\n'));
console.log(JSON.stringify({scanned:report.scanned,matched:report.matched,sharedCounts:counts,nativeTables:rawTables.length,nativeSelects:rawSelects.length}));
