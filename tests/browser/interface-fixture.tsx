import React,{useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Boxes,BookOpen} from 'lucide-react';
import '../../src/index.css';
import {applyTheme,THEME_PRESETS} from '../../src/lib/site';
import RichTable,{type Column} from '../../src/components/RichTable';
import SubmoduleHeader from '../../src/components/SubmoduleHeader';
import MultiSelectField from '../../src/components/MultiSelectField';
import {SelectField} from '../../src/components/ui';
import GlobalSelectEnhancer from '../../src/components/GlobalSelectEnhancer';

const theme=new URLSearchParams(location.search).get('theme')==='dark'?THEME_PRESETS[0]:THEME_PRESETS[1];
applyTheme(theme.theme);
const rows=Array.from({length:180},(_,i)=>({id:'R'+(i+1),name:'Resource '+(i+1),quantity:180-i,category:'Manufacturing resource category '+(i%4),scope:'Country / Legal entity / Manufacturing site / Department '+(i%5),notes:'Representative resource description and configuration details '+i,eligible:i!==1}));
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
  <RichTable<Row> id='browser.acceptance' title='Resource records' rows={rows} columns={columns} rowKey={r=>r.id} height='h-[calc(100dvh-12rem)]' allowExport={false} selection={{keys,onChange:setKeys,canSelect:r=>r.eligible}}/>
 </main>;
}
createRoot(document.getElementById('root')!).render(<App/>);
