import {useState} from 'react';
import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Screen} from '../components/screen';
import {Button,Spinner} from '../admin/kit';
import {useLoad} from '../admin/kit';
import RichTable,{type Column} from '../components/RichTable';
import ActivityRiskLegacy from './ActivityRiskLegacy';
type Equipment={id:string;name:string;code:string;assemblies:number};
export default function SiteActivityAdoption({siteId,onBack}:{siteId:string;onBack:()=>void}){
 const {data,loading,error,reload}=useLoad(()=>callBackend<{siteName:string;equipment:Equipment[];adoption:string}>('/api/org/activity-risk/legacy-read',{siteId}),[siteId]);
 const [equipment,setEquipment]=useState<Equipment|null>(null);
 const columns:Column<Equipment>[]=[{key:'name',label:'Equipment',value:e=>e.name},{key:'code',label:'Code',value:e=>e.code},{key:'assemblies',label:'Assemblies',type:'number',value:e=>e.assemblies}];
 if(equipment)return <ActivityRiskLegacy key={equipment.id} workCenterId={equipment.id} onBack={()=>setEquipment(null)} hierarchy={[{level:'work_center',code:equipment.code,name:equipment.name}]}/>;
 return <Screen title='Site activity adoption and risk assessment' eyebrow={data?.siteName} onBack={onBack}><Alert tone='info'>All applicable catalogue activities are adopted by default for mapped equipment. Site changes are saved locally. Adoption does not approve work or verify safety controls.</Alert>{loading?<Spinner/>:error?<><Alert tone='error'>{error}</Alert><Button onClick={reload}>Retry</Button></>:data&&<RichTable id='site.activity.equipment' title='Equipment activity registers' columns={columns} rows={data.equipment} rowKey={e=>e.id} onRowClick={setEquipment} fileName='site-activity-equipment' empty='No equipment accessible at this site.'/>}</Screen>;
}