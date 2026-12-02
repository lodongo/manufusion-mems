import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Boxes,BookOpen} from 'lucide-react';
import '../../src/index.css';
import {applyTheme,THEME_PRESETS} from '../../src/lib/site';
import {BRAND_PRESETS} from '../../src/lib/brandTheme';
import RichTable,{type Column} from '../../src/components/RichTable';
import SubmoduleHeader from '../../src/components/SubmoduleHeader';
import MultiSelectField from '../../src/components/MultiSelectField';
import {SelectField} from '../../src/components/ui';
import GlobalSelectEnhancer from '../../src/components/GlobalSelectEnhancer';
import {WorkspaceViewPicker} from '../../src/components/WorkspaceViewPicker';
import {Screen} from '../../src/components/screen';
import {Frame} from '../../src/org/finKit';
import {BudgetGridView,type GridData} from '../../src/org/BudgetGridView';
import {ForecastStatistics} from '../../src/org/ForecastStatistics';
import {defaultForecastSetup,leadTimeFrom,runForecast,type Instance} from '../../backend/forecastModel';

const params=new URLSearchParams(location.search);
const requested=params.get('theme');
const theme=BRAND_PRESETS.find(p=>p.key===requested)?.theme??(requested==='dark'?THEME_PRESETS[0].theme:THEME_PRESETS[1].theme);
applyTheme(theme);
const count=params.get('large')==='1'?50000:180;
const rows=Array.from({length:count},(_,i)=>({id:'R'+(i+1),name:'Resource '+(i+1),quantity:count-i,category:'Manufacturing resource category '+(i%4),scope:'Country / Legal entity / Manufacturing site / Department '+(i%5),notes:'Representative resource description and configuration details '+i,eligible:i!==1}));
type Row=typeof rows[number];
const columns:Column<Row>[]=[
 {key:'name',label:'Resource name',value:r=>r.name},
 {key:'quantity',label:'Quantity',type:'number',value:r=>r.quantity},
 {key:'category',label:'Category',value:r=>r.category},
 {key:'scope',label:'Organization scope',value:r=>r.scope},
 {key:'notes',label:'Configuration details',value:r=>r.notes}
];
const options=[{value:'a',label:'Filling',disabled:false},{value:'b',label:'Packing',disabled:false},{value:'c',label:'Restricted option',disabled:true}];
function App(){
 const [keys,setKeys]=useState<string[]>([]);
 const [multi,setMulti]=useState<string[]>(['a']);
 const [single,setSingle]=useState('a');
 const [route,setRoute]=useState('register');
 return <main className='min-w-0 p-3 text-ink' style={{maxWidth:'100vw'}}>
  <GlobalSelectEnhancer/>
  <SubmoduleHeader title='Pilot workspace' Icon={Boxes} current={route} items={[{key:'register',label:'Register',Icon:Boxes},{key:'catalog',label:'Catalog',Icon:BookOpen}]} onSelect={setRoute}/>
  <output data-testid='route'>{route}</output>
  <div className='grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2'>
   <SelectField label='Resource type' value={single} onChange={e=>setSingle(e.target.value)}><option value='a'>Intermediate</option><option value='b'>Finished</option></SelectField>
   <MultiSelectField label='Subcategories' options={options} value={multi} onChange={setMulti}/>
  </div>
  <output data-testid='single'>{single}</output><output data-testid='multi'>{multi.join(',')}</output><output data-testid='selected'>{keys.join(',')}</output>
  <RichTable<Row> id='browser.acceptance' title='Resource records' rows={rows} columns={columns} rowKey={r=>r.id} height='h-[calc(100dvh-12rem)]' allowExport={false} rowClassName={r=>r.id==='R1'?'fixture-overstock':r.id==='R2'?'fixture-understock':r.id==='R3'?'fixture-empty':''} selection={{keys,onChange:setKeys,canSelect:r=>r.eligible}}/>
 </main>;
}
function OperationalPilot(){
 const [view,setView]=useState('all');
 const [detail,setDetail]=useState('');
 const options=[{value:'all',label:'All records',count:rows.length},{value:'ready',label:'Ready for review',count:rows.filter(r=>r.eligible).length}];
 const list=rows.filter(r=>view==='all'||r.eligible);
 return <main className='min-w-0 p-3 text-ink' style={{maxWidth:'100vw'}}><GlobalSelectEnhancer/><Screen title='Operational pilot' bodyClassName='flex flex-col' toolbar={<WorkspaceViewPicker label='Record views' value={view} options={options} onChange={setView}/>}><output data-testid='detail'>{detail}</output><RichTable<Row> id='browser.operational' title={options.find(o=>o.value===view)?.label} rows={list} columns={columns} rowKey={r=>r.id} onRowClick={r=>setDetail(r.id)} height='flex-1 min-h-[16rem]' mobileRecordFields={['name','category','quantity','scope']} allowExport={false} rowClassName={r=>r.id==='R1'?'fixture-overstock':''}/></Screen></main>;
}
function FinancePilot(){
 const [section,setSection]=useState('adoption');
 return <main className='min-w-0 p-3 text-ink' style={{maxWidth:'100vw'}}><Frame compactNav title='GL Accounts' nav={[{value:'adoption',label:'MEMS GL adoption',icon:Boxes},{value:'mapping',label:'GL account mapping',icon:BookOpen}]} navValue={section} onNav={setSection}><output data-testid='finance-section'>{section}</output><p>Authorized finance workspace</p></Frame></main>;
}
function BudgetPilot(){
 // Fictional budget grid: 3 categories, 12 periods, signed minor units (KES).
 const [section,setSection]=useState('preparation');
 const periods=Array.from({length:12},(_,i)=>({no:i+1,name:'P'+String(i+1).padStart(2,'0')+' · '+['Jul','Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar','Apr','May','Jun'][i]+' 2027',status:'future'}));
 const groups=[['5000','Personnel costs','5100','Salaries & wages','5110','Basic pay'],['6000','Operating expenses','6100','Utilities','6110','Power & energy'],['7000','Administrative expenses','7100','Office & communication','7110','Communication']];
 const grid:GridData['grid']=Array.from({length:15},(_,i)=>{const g=groups[i%3];return {code:String(5101+i*7),name:i===0?'Repairs and maintenance – plant machinery and mechanical equipment (fictional)':'Fictional budget account '+(i+1),normalBalance:'debit',statement:'PL',classCode:g[0],className:g[1],categoryCode:g[2],categoryName:g[3],groupCode:g[4],groupName:g[5],version:i%4===0?1:0,updatedAt:'',phasing:i%4===0?'amounts':'',inputs:null,
  suggested:periods.map(p=>({no:p.no,kind:p.no<=5?'actual' as const:'re' as const,source:p.no<=5?'ledger' as const:'manual' as const,amountMinor:(100000+i*25000+p.no*1000)*100})),budget:i%4===0?periods.map(p=>({no:p.no,amountMinor:(110000+i*25000)*100})):null};});
 const data:GridData={planning:{source:'organization',accounts:[]},base:periods.map(p=>({...p,status:p.no<=5?'closed':'open'})),target:periods,currency:'KES',canEdit:true,cutoff:{mode:'rolling',cutoff:5,lastClosed:5,configured:true,provisional:false},grid};
 const [saved,setSaved]=useState('');
 return <main className='min-w-0 p-3 text-ink' style={{maxWidth:'100vw'}}><Frame title='Budgeting & Financial Planning' subtitle='Actuals + RE' nav={[{value:'preparation',label:'Budget preparation',icon:Boxes},{value:'setup',label:'Budget setup',icon:BookOpen}]} navValue={section} onNav={setSection}>
  <output data-testid='budget-saved'>{saved}</output>
  <BudgetGridView data={data} ccLabel='CC-1100 · Fictional production line' onReload={()=>undefined} onOpenWorksheet={gl=>setSaved('open:'+gl)}
   onSave={async(r,inputs)=>{setSaved(r.code+':'+(inputs.amounts??[]).map(a=>a.amount).join('|'));return {version:r.version+1,updatedAt:'2027-01-01T00:00:00Z',inputs,allocations:(inputs.amounts??[]).map(a=>({periodId:String(a.no),amountMinor:Math.round(Number(a.amount)*100)}))};}}/>
 </Frame></main>;
}
function ForecastPilot(){
 // Fictional material: 24 months of issues with a rising, noisy pattern; 6 fictional purchase orders.
 const instances:Instance[]=Array.from({length:24},(_,i)=>{const d=new Date(Date.UTC(2025,i,12));return {id:'I'+i,at:d.toISOString(),kind:'issue' as const,qty:Math.round(40+i*1.5+((i*37)%17)-8),type:'GOODS_ISSUE',reference:'FIX-'+i};});
 const setup={...defaultForecastSetup(),levelMode:'forecast' as const,ssCover:{...defaultForecastSetup().ssCover,B:{min:5,max:60}}};
 const lead=leadTimeFrom([20,26,31,24,40,22].map((e,i)=>({po:'PO'+i,start:'',startBasis:'approved' as const,requirementAt:'',deliveredOn:'',internalDays:5,externalDays:e})),setup,{externalDays:25,internalDays:5});
 const result=runForecast({instances,masked:[],setup,events:[],now:'2027-01-05T08:00:00Z',externalLeadDays:lead.externalDays,internalLeadDays:lead.internalDays,leadSigmaDays:lead.sigmaDays,criticalityClass:'B',stock:{available:120,openSupply:0},leadFromActuals:true,worstLeadDays:45});
 return <main className='min-w-0 p-3 text-ink' style={{maxWidth:'100vw'}}><Frame title='Material forecasting' subtitle='Fictional material'><ForecastStatistics result={result} setup={setup} lead={lead}/></Frame></main>;
}
createRoot(document.getElementById('root')!).render(params.get('pilot')==='records'?<OperationalPilot/>:params.get('pilot')==='finance'?<FinancePilot/>:params.get('pilot')==='budget'?<BudgetPilot/>:params.get('pilot')==='forecast'?<ForecastPilot/>:<App/>);
