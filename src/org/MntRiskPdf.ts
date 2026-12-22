import {riskDescriptions,riskFactors,riskRatings,riskScore} from '../shared/workOrderRisk';
import type {MntData} from './MntWorkOrder';

export async function downloadRiskPdf(code:string,title:string,equipment:string,tasks:MntData[],display:MntData={}){
const [{jsPDF},plugin]=await Promise.all([import('jspdf'),import('jspdf-autotable')]);const autoTable=typeof plugin.default==='function'?plugin.default:(plugin.default as unknown as {default:typeof plugin.default}).default;
 const doc=new jsPDF({orientation:'landscape',unit:'mm',format:'a3',compress:true});
 const width=doc.internal.pageSize.getWidth(),height=doc.internal.pageSize.getHeight();
 const risks=tasks.flatMap(t=>(t.risk||[]) as MntData[]);
 const configured:MntData[]=display.factors||[],factors=riskFactors(risks,configured);
 const describe=(v:unknown)=>riskDescriptions(v,display.labels).join('\n');
 const names=factors.map(k=>configured.find(f=>f.code===k)?.label||k);
 const scores=(r:MntData,side:string)=>[...factors.map(k=>String(riskRatings(r,side)[k]??'—')),String(riskScore(r,side))];
 const head=['Activity / task','Risk','Potential injury',...names.map(n=>'Pre\n'+n),'Initial risk','Controls and precautions',...names.map(n=>'Post\n'+n),'Residual risk','Permit / responsible person'];
 const body=tasks.flatMap((t,i)=>{
    const activity=(i+1)+'. '+(t.title||t.description||t.id);
    const entries:MntData[]=t.risk||[];
    if(!entries.length)return [[activity,'No risk rows recorded',...Array(head.length-2).fill('')]];
    return entries.map(r=>[activity,[describe(r.hazard),r.exposedPersonnel].filter(Boolean).join('\n'),describe(r.impact),
        ...scores(r,'before'),[describe(r.controls),describe(r.precautions)].filter(Boolean).join('\n\n'),
        ...scores(r,'after'),[describe(r.permit||'None'),r.responsiblePerson].filter(Boolean).join('\n')]);
 });
 const caption=doc.setFontSize(10).splitTextToSize([title,equipment].filter(Boolean).join(' · '),width-28);
 const top=23+caption.length*4.5;
 doc.setProperties({title:code+' · Risk assessment'});
 autoTable(doc,{
   margin:{top,left:14,right:14,bottom:17},startY:top,head:[head],body,theme:'grid',rowPageBreak:'avoid',showHead:'everyPage',
   styles:{fontSize:9,cellPadding:2.2,overflow:'linebreak',valign:'top',textColor:[24,51,43],lineColor:[206,218,213]},
   headStyles:{fillColor:[23,72,60],textColor:[255,255,255]},alternateRowStyles:{fillColor:[242,248,245]},
   columnStyles:{0:{cellWidth:40},1:{cellWidth:39},2:{cellWidth:51},[4+factors.length]:{cellWidth:79},[head.length-1]:{cellWidth:38}},
 });
 const count=doc.getNumberOfPages();
 for(let page=1;page<=count;page++){
    doc.setPage(page);
    doc.setFont('helvetica','bold').setFontSize(16).setTextColor(23,72,60).text('Risk assessment',14,12);
    doc.setFontSize(12).text(code,width-14,12,{align:'right'});
    doc.setFont('helvetica','normal').setFontSize(10).text(caption,14,19);
    doc.setFontSize(9).text('MEMS   /   Maintenance Management     ·     Assessment only. Execution requires separate clearance.',14,height-9);
    doc.text(page+' / '+count,width-14,height-9,{align:'right'});
 }
 doc.save(code+'-risk-assessment.pdf');
}
