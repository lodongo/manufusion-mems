import {callBackend} from '../lib/backend';
import {Spinner,useLoad} from '../admin/kit';
import {Alert} from '../components/ui';
import {FinScreen,go,useEntity,type Entity} from './finKit';
import TransactionLinkBoard from '../components/TransactionLinkBoard';
import type {LinkReviewRow} from '../../backend/transactionLinkReview';
function Board({le,module}:{le:Entity;module:string}){
 const {data,error,loading,reload}=useLoad(()=>callBackend<{items:LinkReviewRow[]}>('/api/org/fin/transactions/link-review',{leId:le.id}),[le.id]);
 if(loading&&!data)return <Spinner/>;
 if(error||!data)return <Alert tone='error'>{error||'Transaction links could not be loaded.'}</Alert>;
 return <TransactionLinkBoard key={le.id+':'+module} items={data.items} initialModule={data.items.some(r=>r.module===module)?module:''} financial onRefresh={reload} onGlMapping={()=>go('fin_gl/mapping')}/>;
}
export default function FinTransactionWorkspace({module='ALL'}:{module?:string}){
 const entity=useEntity();
 return <FinScreen title='Transaction handlers' subtitle='Transaction & GL links' onBack={()=>go('module/'+(module&&module!=='ALL'?module:'FIN'))} entityState={entity}>{le=><Board le={le} module={module}/>}</FinScreen>;
}
