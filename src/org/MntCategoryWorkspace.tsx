import {ArrowLeft,ClipboardPlus,ClipboardList,Wrench,AlertTriangle,CalendarDays} from 'lucide-react';
import {MAINTENANCE_PROGRAM_V2} from '../shared/maintenanceProgramClassification';
import {navigate} from '../lib/route';
import {Card,PageTitle,Spinner} from '../admin/kit';
import {Alert} from '../components/ui';
import WorkRequests,{useMntSetup} from './WorkRequests';
import WorkOrders from './WorkOrders';

export default function MntCategoryWorkspace({category,section,permissions}:{category:'MT01'|'MT03';section?:string;permissions:string[]}){
 const setup=useMntSetup();
 const group=MAINTENANCE_PROGRAM_V2.find(g=>g.code===category)!;
 const base='organization_home/'+(category==='MT01'?'mnt_breakdown':'mnt_corrective');
 const canRequest=permissions.some(p=>p.startsWith('MNT.WR.')||p==='MNT.view');
 const canOrder=permissions.some(p=>p.startsWith('MNT.WO.')||p.startsWith('MNT.assessment.')||p==='MNT.view');
 if(setup.loading&&!setup.data)return <Spinner/>;
 if(setup.error||!setup.data)return <Alert tone="error">{setup.error||'Could not load maintenance'}</Alert>;
 if(!setup.data.enabled)return <Alert tone="error">Maintenance Management is not enabled.</Alert>;
 if(section==='new')return <WorkRequests id="new" category={category}/>;
 if(section==='requests')return canRequest?<div className="space-y-3"><button className="flex items-center gap-2 text-sm text-brand" onClick={()=>navigate(base)}><ArrowLeft size={16}/>{group.name}</button><WorkRequests category={category}/></div>:<Alert tone="error">Work Request access required.</Alert>;
 if(section==='orders')return canOrder?<div className="space-y-3"><button className="flex items-center gap-2 text-sm text-brand" onClick={()=>navigate(base)}><ArrowLeft size={16}/>{group.name}</button><WorkOrders category={category}/></div>:<Alert tone="error">Work Order access required.</Alert>;
 const tiles=[{name:'Raise '+(category==='MT01'?'breakdown':'corrective')+' request',note:'Select subcategory, equipment and finding',Icon:ClipboardPlus,path:base+'/new',show:setup.data.can.WR_create},{name:category==='MT01'?'Breakdown requests':'Defect backlog',note:'Review requests for this category',Icon:ClipboardList,path:base+'/requests',show:canRequest},{name:'Work orders',note:'Assessment, planning, execution and closure',Icon:Wrench,path:base+'/orders',show:canOrder},{name:'Shared maintenance windows',note:'Integrated equipment and personnel planning',Icon:CalendarDays,path:'organization_home/maintenance_windows',show:canOrder}];
 return <div className="space-y-4"><button className="flex items-center gap-2 text-sm text-brand" onClick={()=>navigate('organization_home/module/MNT')}><ArrowLeft size={16}/>Maintenance Management</button><PageTitle title={group.name} subtitle={category==='MT01'?'Failure response and restoration':'Defect elimination and planned rectification'}/><div className="grid gap-3 sm:grid-cols-2">{tiles.filter(t=>t.show).map(t=><button key={t.path} className="rounded-2xl border border-line bg-panel p-5 text-left" style={{borderLeft:'4px solid '+group.color}} onClick={()=>navigate(t.path)}><t.Icon size={24} style={{color:group.color}}/><p className="mt-2 font-semibold">{t.name}</p><p className="text-sm text-soft">{t.note}</p></button>)}</div><Card><h2 className="font-semibold">Maintenance subcategories</h2><div className="mt-3 grid gap-2 sm:grid-cols-2">{group.subcategories.map(s=><div key={s.code} className="rounded-xl border border-line p-3"><p className="text-xs text-soft">{s.code}</p><p className="font-medium">{s.name}</p></div>)}</div></Card><p className="flex items-center gap-2 text-xs text-soft"><AlertTriangle size={14}/>Older unclassified records remain available in shared Work Requests and Work Orders until the controlled cutover.</p></div>;
}
