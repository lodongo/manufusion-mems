import {callBackend} from '../lib/backend';
import {Button,Spinner,useLoad} from '../admin/kit';
import {Alert} from '../components/ui';
import {FinScreen,go,useEntity,type Entity} from './finKit';
import TransactionLinkBoard from '../components/TransactionLinkBoard';
import type {LinkReviewRow} from '../../backend/transactionLinkReview';
function Board({le,module}:{le:Entity;module:string}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<{items:LinkReviewRow[]}>('/api/org/fin/transactions/link-review',{leId:le.id}),[le.id]);
 if(loading&&!data)return <Spinner/>;
 if(error||!data)return <Alert tone='error'>{error||'Transaction links could not be loaded.'}</Alert>;
 return <div className='space-y-3'><p className='text-sm text-ink'>Accounting events are grouped once, with GL account candidates inside each event. A matching handler does not authorize a posting. The legal entity's approved account determination and normal operational controls still apply.</p><TransactionLinkBoard key={le.id+':'+module} items={data.items} initialModule={data.items.some(r=>r.module===module)?module:''} financial/><div className='flex flex-wrap gap-2'><Button variant='secondary' onClick={reload}>Refresh links</Button><Button variant='secondary' onClick={()=>go('fin_gl/mapping')}>GL account determination</Button></div></div>;
}
export default function FinTransactionWorkspace({module='ALL'}:{module?:string}){
 const entity=useEntity();
 return <FinScreen title='Transaction handlers' subtitle='Four queues · accounting event and handler coverage' onBack={()=>go('module/'+(module&&module!=='ALL'?module:'FIN'))} entityState={entity}>{le=><Board le={le} module={module}/>}</FinScreen>;
}
