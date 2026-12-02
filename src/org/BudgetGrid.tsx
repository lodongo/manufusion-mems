import {callBackend} from '../lib/backend';
import {Alert} from '../components/ui';
import {Button,Spinner,useLoad} from '../admin/kit';
import type {DraftInputs} from '../../backend/budgetDraft';
import {BudgetGridView,type GridData,type GridRow,type SaveResult} from './BudgetGridView';

export default function BudgetGrid({leId,ccId,fy,ccLabel,onOpenWorksheet}:{leId:string;ccId:string;fy:number;ccLabel:string;onOpenWorksheet:(gl:string)=>void}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<GridData>('/api/org/fin/budget-draft/accounts',{leId,ccId,fy,grid:true}),[leId,ccId,fy]);
 if(loading)return <Spinner/>;
 if(error||!data)return <><Alert tone='error'>{error||'Budget grid unavailable.'}</Alert><Button variant='secondary' onClick={reload}>Retry</Button></>;
 const save=async(r:GridRow,inputs:DraftInputs):Promise<SaveResult>=>{
  const res=await callBackend<{saved:{inputs:DraftInputs;updatedAt:string;budget:{allocations:{periodId:string;amountMinor:number}[]}|null};version:number}>('/api/org/fin/budget-draft/save',{leId,ccId,fy,glCode:r.code,expectedVersion:r.version,inputs});
  return {version:res.version,updatedAt:res.saved.updatedAt,inputs:res.saved.inputs,allocations:res.saved.budget?.allocations??[]};
 };
 return <BudgetGridView key={leId+ccId+fy} data={data} ccLabel={ccLabel} onSave={save} onReload={reload} onOpenWorksheet={onOpenWorksheet}/>;
}

