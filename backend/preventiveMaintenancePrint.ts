import {jsPDF} from 'jspdf';
import autoTableModule from 'jspdf-autotable';
// Node ESM can expose the CommonJS package as a namespace rather than its default function.
const autoTable=typeof autoTableModule==='function'?autoTableModule:(autoTableModule as unknown as {default:typeof autoTableModule}).default;

export type PrintCheck={id:string;dueDate:string;localTime:string|null;dueAt:string|null;activity:string;expected:string;estimatedMinutes:number;safety:string[]};
export type PrintSnapshot={code:string;title:string;equipment:string;workGroup:string;revision:string;timeZone:string;checks:PrintCheck[]};
type IndexedCheck=PrintCheck&{ref:string;slot:string};
const tidy=(v:string)=>v.trim().replace(/\r\n/g,'\n');
/** Build solely from a server-reviewed immutable snapshot, never client supplied safety data. */
export function pmPrintMatrix(snapshot:PrintSnapshot){
 if(!snapshot.code||!snapshot.revision||!snapshot.checks.length)throw Error('Work order, revision and checks required');
 const ids=new Set<string>();
 const checks:IndexedCheck[]=snapshot.checks.map((c,i)=>{
  if(!c.id||ids.has(c.id)||!c.activity.trim()||!c.expected.trim()||!c.safety.length||c.safety.some(s=>!s.trim())||!Number.isFinite(c.estimatedMinutes)||c.estimatedMinutes<=0)throw Error('Incomplete or duplicate printable check');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(c.dueDate)||c.localTime!==null&&!/^\d{2}:\d{2}$/.test(c.localTime))throw Error('Invalid due slot');
  ids.add(c.id);
  return {...c,ref:'C'+String(i+1).padStart(3,'0'),slot:c.dueDate+(c.localTime?' '+c.localTime:'')+(c.dueAt?' ['+c.dueAt+']':'')};
 });
 const slots=[...new Set(checks.map(c=>c.slot))].sort();
 const groups=new Map<string,IndexedCheck[][]>();
 for(const c of checks){
  const key=JSON.stringify([tidy(c.activity),tidy(c.expected),c.estimatedMinutes,c.safety.map(tidy)]);
  const rows=groups.get(key)||[];
  let row=rows.find(r=>!r.some(x=>x.slot===c.slot));
  if(!row){row=[];rows.push(row);groups.set(key,rows);}
  row.push(c);
 }
 return {checks,slots,rows:[...groups.values()].flat()};
}

/** Render an A4 printable checklist; no physical print or authorization is implied. */
export function renderPmPrintPdf(snapshot:PrintSnapshot):Uint8Array{
 const {checks,slots,rows}=pmPrintMatrix(snapshot);
 const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a4',compress:true});
 const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight(),margin=12;
 const ascii=(s:string)=>s.replace(/[–—]/g,'-').replace(/\u00a0/g,' ');
 const header=()=>{
  doc.setFont('helvetica','bold');doc.setFontSize(12);
  doc.text('MEMS | Preventive maintenance',margin,11);
  doc.setFont('helvetica','normal');doc.setFontSize(9);
  doc.text(ascii(snapshot.code+' | '+snapshot.revision+' | '+snapshot.timeZone),margin,17);
  doc.text(doc.splitTextToSize(ascii(snapshot.title),width-2*margin),margin,23);
 };
 const base={margin:{top:39,left:margin,right:margin,bottom:14},styles:{fontSize:9,cellPadding:2,overflow:'linebreak' as const},headStyles:{fillColor:[42,54,70] as [number,number,number]},showHead:'everyPage' as const,didDrawPage:header};
 const safetyRows=rows.map((r,i)=>['A'+(i+1),ascii(r[0].activity),ascii(r[0].safety.join('\n'))]);
 autoTable(doc,{...base,startY:40,head:[['Activity reference','Activity','Current reviewed safety requirements']],body:safetyRows,columnStyles:{0:{cellWidth:24},1:{cellWidth:70}}});
 for(let index=0;index<slots.length;index+=5){
  const part=slots.slice(index,index+5);
  doc.addPage();
  const body=rows.flatMap((r,i)=>{
   if(!r.some(c=>part.includes(c.slot)))return [];
   return [['A'+(i+1)+' '+ascii(r[0].activity)+'\nExpected: '+ascii(r[0].expected)+'\nEst. '+r[0].estimatedMinutes+' min',...part.map(slot=>{
    const c=r.find(x=>x.slot===slot);
    return c?c.ref+'\nReading/result: _____\nActual min: ______\nTime: __________\nInitials: ________':'N/A';
   })]];
  });
  const headings=part.map(slot=>slot.replace(/ \[.*\]$/,'').replace(' ','\n')+(slots.filter(s=>s.replace(/ \[.*\]$/,'')===slot.replace(/ \[.*\]$/,'')).length>1?'\n'+slot.match(/\[(.*)\]$/)?.[1]:''));
  autoTable(doc,{...base,startY:40,head:[['Activity / expected end state / estimate',...headings]],body,columnStyles:{0:{cellWidth:72}},rowPageBreak:'avoid'});
 }
 doc.addPage();
 autoTable(doc,{...base,startY:40,head:[['Check ref / due','Actual start / end','Artisan / signature','Comments, abnormalities, action taken']],body:checks.map(c=>[c.ref+'\n'+c.dueDate+(c.localTime?' '+c.localTime:''),'Start: __________\nEnd: __________\n','Artisan ID: ________\nSignature: _________','Machine state: __________\nSafety checks confirmed: ____\nComments: __________________\n']),columnStyles:{0:{cellWidth:40},1:{cellWidth:52},2:{cellWidth:55}},rowPageBreak:'avoid'});
 const count=doc.getNumberOfPages();
 for(let p=1;p<=count;p++){
  doc.setPage(p);doc.setFont('helvetica','normal');doc.setFontSize(8);
  doc.text('Printing is not authorization. Follow approved permits, isolation and equipment safety controls.',margin,height-7);
  doc.text(p+' / '+count,width-margin,height-7,{align:'right'});
 }
 return new Uint8Array(doc.output('arraybuffer'));
}
