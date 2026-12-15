import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PRIORITY_RAMP,priorityColors,priorityRank} from '../../src/shared/requestPriority.ts';
import {CLICK_MS,SLOP_PX,WINDOW_MS,createDoubleTapTracker} from '../../src/components/doubleTap.ts';

const read=(path)=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const ui=read('src/org/WorkRequests.tsx');
const wizard=ui.slice(ui.indexOf('function NewRequest'),ui.indexOf('function ReviewBlock'));

// ---- priority colours -------------------------------------------------------------------------------------------
test('priorities that share one master colour are told apart by a severity ramp',()=>{
    const list=[{code:'P1',label:'Emergency',color:'#dc2626'},{code:'P2',label:'Critical',color:'#dc2626'},{code:'P3',label:'High',color:'#dc2626'},{code:'P4',label:'Medium',color:'#dc2626'}];
    const colors=priorityColors(list);
    assert.equal(new Set(colors).size,4,'four priorities, four colours');
    assert.equal(colors[0],PRIORITY_RAMP[0],'Emergency is the most urgent colour');
    assert.equal(colors[3],PRIORITY_RAMP[3]);
    assert.deepEqual(priorityColors(list.map(p=>({...p,color:''}))),colors,'empty colours behave the same');
});
test('distinct master colours are kept as configured',()=>{
    const list=[{code:'A',label:'Alpha',color:'#112233'},{code:'B',label:'Beta',color:'#445566'}];
    assert.deepEqual(priorityColors(list),['#112233','#445566']);
});
test('unknown labels fall back to their position and never share a colour with a named one',()=>{
    const list=[{code:'1',label:'Tier one',color:''},{code:'2',label:'Tier two',color:''},{code:'3',label:'Tier three',color:''}];
    const colors=priorityColors(list);
    assert.equal(new Set(colors).size,3);
    assert.equal(colors[0],PRIORITY_RAMP[0]);
    assert.equal(colors[2],PRIORITY_RAMP[PRIORITY_RAMP.length-1]);
    assert.deepEqual(priorityColors([]),[]);
    assert.equal(priorityColors([{code:'x',label:'Only',color:''}]).length,1);
});
test('priority rank orders urgency and survives a missing code',()=>{
    const list=[{code:'P1',label:'Emergency'},{code:'P2',label:'Critical'},{code:'P3',label:'High'},{code:'P4',label:'Medium'}];
    assert.deepEqual(['P1','P2','P3','P4'].map(c=>priorityRank(list,c)),[0,1,2,3]);
    assert.equal(priorityRank(list,'nope'),list.length);
});

// ---- double tap rules -------------------------------------------------------------------------------------------
const target=(opts={})=>{
    const node={
        closest:(sel)=>{
            if(sel.includes('input')&&opts.field)return node;
            if(sel.includes('button')&&(opts.button||opts.card))return {closest:()=>null,hasAttribute:n=>n==='aria-pressed'&&!!opts.card,getAttribute:()=>null};
            if(sel==='[data-card-code]'&&opts.card)return {getAttribute:()=>opts.card,hasAttribute:()=>true,closest:()=>null};
            return null;
        },
        hasAttribute:()=>false,getAttribute:()=>null,
    };
    // `closest` with the NEVER selector must find fields and not-a-field alike.
    return node;
};
const pt=(x,y,extra={})=>({x,y,primary:true,pointerType:'touch',button:0,...extra});
const tapAt=(tracker,x,y,t,tgt=target(),enabled=true,extra={})=>{tracker.pointerDown(pt(x,y,extra));return tracker.pointerUp(pt(x,y,extra),tgt,enabled);};
const clock=()=>{let t=1000;return {now:()=>t,advance:ms=>{t+=ms;}};};

test('two quick taps in the same place are a double activation',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    assert.equal(tapAt(tr,100,100).kind,'single');
    c.advance(120);
    assert.equal(tapAt(tr,104,98).kind,'double');
});
test('a slow second tap, or one far away, is only another single tap',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    tapAt(tr,100,100);c.advance(WINDOW_MS+20);
    assert.equal(tapAt(tr,100,100).kind,'single','too slow');
    c.advance(100);
    assert.equal(tapAt(tr,100+SLOP_PX+20,100).kind,'single','too far apart');
});
test('a third tap right after a double starts again: no triple firing',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    tapAt(tr,10,10);c.advance(80);assert.equal(tapAt(tr,10,10).kind,'double');
    c.advance(80);assert.equal(tapAt(tr,10,10).kind,'single');
});
test('a drag or scroll is not a tap and breaks a pending double',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    tapAt(tr,100,100);c.advance(80);
    tr.pointerDown(pt(100,100));
    assert.equal(tr.pointerUp(pt(100,160),target(),true).kind,'ignored','moved 60px between down and up');
    c.advance(80);
    assert.equal(tapAt(tr,100,100).kind,'single','the earlier tap no longer counts');
});
test('text fields, labels, action buttons and opted-out areas never count',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    tapAt(tr,5,5,0,target({field:true}));c.advance(60);
    assert.equal(tapAt(tr,5,5,0,target({field:true})).kind,'ignored','inside a text field');
    c.advance(60);tapAt(tr,5,5,0,target({button:true}));c.advance(60);
    assert.equal(tapAt(tr,5,5,0,target({button:true})).kind,'ignored','Back, Change, Remove, Add more, Take photo are plain buttons');
});
test('selection cards count and report which card was tapped',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    tapAt(tr,5,5,0,target({card:'IMP-1-2'}));c.advance(90);
    const r=tapAt(tr,5,5,0,target({card:'IMP-1-2'}));
    assert.deepEqual(r,{kind:'double',card:'IMP-1-2'});
});
test('disabled, secondary pointers and right clicks are ignored',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    assert.equal(tapAt(tr,1,1,0,target(),false).kind,'ignored','disabled (busy, uploading, last page)');
    assert.equal(tapAt(tr,1,1,0,target(),true,{primary:false}).kind,'ignored','second finger');
    assert.equal(tapAt(tr,1,1,0,target(),true,{pointerType:'mouse',button:2}).kind,'ignored','right click');
});
test('the action belongs to the click of the second tap: one-shot, and never for another click',()=>{
    const c=clock(),tr=createDoubleTapTracker(c.now);
    assert.equal(tr.takeClick(),null,'no double yet: an ordinary click is left alone');
    tapAt(tr,1,1,0,target({card:'IMP-1-1'}));c.advance(60);tapAt(tr,1,1,0,target({card:'IMP-1-1'}));
    assert.deepEqual(tr.takeClick(),{card:'IMP-1-1'},'the click of the second tap');
    assert.equal(tr.takeClick(),null,'only that one click');
    tapAt(tr,1,1);c.advance(60);tapAt(tr,1,1);c.advance(CLICK_MS+50);
    assert.equal(tr.takeClick(),null,'a click that never arrived in time does not fire later');
    c.advance(10);tapAt(tr,1,1);
    assert.equal(tr.takeClick(),null,'a single tap after a stale double is just a tap');
});

// ---- wizard wiring ----------------------------------------------------------------------------------------------
test('describe page highlights the cost center, equipment and assembly and no longer holds the priority',()=>{
    const describe=wizard.slice(wizard.indexOf('data-wr-finding'),wizard.indexOf('data-wr-priority-page'));
    assert.match(describe,/<LocationHighlight place=\{place\} onChange=\{\(\)=>setStep\(0\)\}\/>/);
    assert.doesNotMatch(describe,/RequestPriorityPicker/,'priority moved to the next page');
    assert.match(ui,/\['Cost center',costCenterText\(f\)\],\s*\['Equipment',equipmentText\(f\)\],\s*\['Assembly',assemblyText\(f\)/);
    assert.match(ui,/data-wr-location aria-label='Selected location'[^>]*border-2 border-brand bg-brand\/10/);
});
test('priority is the first page of step "How did you find it?", is still required, and moves to its own review edit',()=>{
    assert.match(wizard,/\{step === 2 && !priorityDone && \([\s\S]*?<RequestPriorityPicker page lists=\{lists\} value=\{priorityCode\} onChange=\{setPriorityCode\}\/>/);
    assert.match(wizard,/\[\.\.\.\(!priorityOk\?\['Choose the request priority\.'\]:\[\]\),\.\.\.\(!sourceCode \? \['Choose how you found the issue\.'\] : \[\]\)\]/);
    assert.match(wizard,/step===2\?\(!priorityDone\?priorityOk:/);
    assert.match(wizard,/if\(step===2&&!priorityDone\)\{setPriorityDone\(true\);return;\}/);
    assert.match(wizard,/label='Priority' onEdit=\{\(\)=>\{setPriorityDone\(false\);setStep\(2\);\}\}/);
    assert.match(wizard,/classificationVersion:4,maintenanceCategoryCode:categoryCode,priorityCode,/,'submit still sends the priority');
});
test('priority cards get their colour and icon from the severity ramp, not one shared red',()=>{
    const picker=ui.slice(ui.indexOf('function RequestPriorityPicker'),ui.indexOf('function EditRequest'));
    assert.match(picker,/priorityColors\(lists\.priorities\)/);
    assert.match(picker,/priorityRank\(lists\.priorities,p\.code\)/);
    assert.match(picker,/aria-pressed=\{active\} data-card-code=\{p\.code\}/);
    assert.doesNotMatch(picker,/p\.color\|\|'currentColor'/);
});
test('the chosen impacts are listed with Add more and Remove before the photos page',()=>{
    assert.match(wizard,/\{step === 3 && impactReview && <ImpactReview lists=\{lists\} codes=\{impactCodes\} onRemove=\{removeImpact\} onAddMore=\{addMoreImpacts\}\/>\}/);
    assert.match(wizard,/if\(step===3&&impactReview\)\{setStep\(4\);return;\}/,'the list page is what leads to the photos');
    assert.match(wizard,/if\(step===3&&impactActive\)\{setImpactReview\(true\);return;\}/,'choosing impacts leads to the list, not straight to photos');
    assert.match(wizard,/if\(step===3&&impactReview\)\{setImpactReview\(false\);return;\}/,'Back leaves the list first');
    assert.match(wizard,/const addMoreImpacts=\(\)=>\{setImpactReview\(false\);setImpactGroup\(''\);setImpactGroupChoice\(''\);\};/);
    assert.match(wizard,/label=\{`Impact \(\$\{impactCodes\.length\}\/\$\{MAX_IMPACTS\}\)`\} onEdit=\{\(\) => \{setImpactReview\(true\);setStep\(3\);\}\}/);
    const review=ui.slice(ui.indexOf('function ImpactReview'),ui.indexOf('function RequestPriorityBadge'));
    assert.match(review,/aria-label=\{'Remove '\+label\}/);
    assert.match(review,/Add more/);
    assert.match(review,/h-11 w-11/,'44px remove target');
    assert.match(review,/No impacts selected\. Add at least one to continue\./);
    assert.match(review,/disabled=\{full\}/);
    assert.match(wizard,/step===3\?\(impactReview\|\|impactActive\?impactCodes\.length>0:/,'an empty list cannot continue');
});
test('double tap and double click move to the next page through the validated goNext and never submit',()=>{
    assert.match(wizard,/const dbl=useDoubleActivate\(/);
    assert.match(wizard,/if\(step>=STEPS\.length-1\|\|busy\|\|uploading\|\|loadingPlace\)return;/);
    assert.match(wizard,/\},!busy&&!uploading&&!loadingPlace&&step<STEPS\.length-1\);/,'disabled on the last page and while working');
    assert.match(wizard,/\n\s*goNext\(\);\n\s*\},/,'same handler as the Next button');
    assert.doesNotMatch(wizard.slice(wizard.indexOf('const dbl=useDoubleActivate'),wizard.indexOf('const removeImpact')),/submit\(/,'a double tap can never submit');
    assert.match(wizard,/onPointerDown=\{dbl\.onPointerDown\} onPointerUp=\{dbl\.onPointerUp\} onClickCapture=\{dbl\.onClickCapture\} data-wr-page/);
    const hook=read('src/components/useDoubleActivate.ts');
    assert.match(hook,/event\.preventDefault\(\);\s*event\.stopPropagation\(\);/,'the second click is swallowed, so a multi-select card is not toggled back');
    assert.doesNotMatch(hook.slice(hook.indexOf('const onPointerUp'),hook.indexOf('const onClickCapture')),/latest\.current/,'the action never runs from pointerup');
    assert.match(wizard,/if\(card&&!next\.includes\(card\)&&next\.length<MAX_IMPACTS\)/,'a double tap on a card chooses it');
    assert.match(wizard,/data-no-dblnext/,'photo thumbnails opt out');
    assert.match(read('src/components/useDoubleActivate.ts'),/createDoubleTapTracker/);
});
test('the gallery and camera inputs are real overlay inputs and a silent picker is reported',()=>{
    const photos=wizard.slice(wizard.indexOf('data-wr-photos'),wizard.indexOf('step === 5 && place'));
    assert.match(photos,/<label className=[^>]*relative[^>]*>[\s\S]*?Take photo[\s\S]*?capture='environment'[\s\S]*?absolute inset-0 h-full w-full cursor-pointer opacity-0/);
    assert.match(photos,/<label className=[^>]*relative[^>]*>[\s\S]*?From gallery[\s\S]*?accept='image\/\*' multiple[\s\S]*?absolute inset-0 h-full w-full cursor-pointer opacity-0/);
    assert.doesNotMatch(photos,/sr-only|\.click\(\)/,'no hidden input clicked from script');
    assert.match(photos,/onClick=\{\(\)=>armPicker\('gallery'\)\}/);
    assert.match(photos,/\{pickerHint&&<Alert tone='warn'>\{pickerHint\}<\/Alert>\}/);
    const hook=ui.slice(ui.indexOf('function useWrPhotoUpload'),ui.indexOf('function WrPhotoImage'));
    assert.match(hook,/const input=e\.currentTarget;/,'the input is kept before the first await');
    assert.match(hook,/Still adding the earlier photos/,'a busy upload is explained, not ignored');
    assert.match(hook,/No photo came back from the picker/,'an empty change is explained');
    assert.match(hook,/finally\{[\s\S]*?input\.value='';/,'the input is reset after the files were read');
    assert.doesNotMatch(hook,/e\.currentTarget\.value=''/);
    const watch=read('src/components/useFilePickerWatch.ts');
    assert.match(watch,/did not open/);assert.match(watch,/Nothing came back from the/);
    assert.match(watch,/document\.addEventListener\('cancel', onCancel, true\)/,'a cancelled picker is not a fault');
    assert.match(read('src/org/WorkRequests.tsx'),/useFilePickerWatch\(\)/);
});
test('the edit form uses the same overlay inputs and shows the picker hint',()=>{
    const edit=ui.slice(ui.indexOf('function EditRequest'));
    assert.doesNotMatch(edit.slice(0,edit.indexOf('return (')),/sr-only/);
    assert.match(edit,/aria-label='Choose photos from gallery'[^>]*opacity-0[^>]*onClick=\{\(\)=>armPicker\('gallery'\)\}/);
    assert.match(edit,/\{pickerHint&&<Alert tone='warn'>\{pickerHint\}<\/Alert>\}/);
});
test('the review page keeps one Where block and the header never wraps its step counter',()=>{
    assert.match(wizard,/<ReviewBlock label='Where' onEdit=\{\(\) => setStep\(0\)\}>/);
    assert.doesNotMatch(wizard,/label='Equipment-linked asset'|label='Short title'/,'asset and title are folded into Where and Finding');
    assert.match(wizard,/data-wr-step-count/);
    assert.match(wizard,/truncate text-xs text-muted/);
    assert.match(wizard,/\{stepLabel\}/);
});
