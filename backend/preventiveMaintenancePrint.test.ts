import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument} from 'pdf-lib';
import {pmPrintMatrix,renderPmPrintPdf,type PrintSnapshot} from './preventiveMaintenancePrint';
const fixture:PrintSnapshot={code:'WO00000001',title:'MECH - Filler - Hourly inspection',equipment:'Filler',workGroup:'WG01',revision:'R1',timeZone:'Africa/Nairobi',checks:Array.from({length:24},(_,i)=>({id:'id'+i,dueDate:'2026-12-07',localTime:String(i).padStart(2,'0')+':00',dueAt:null,activity:'Check leakage',expected:'No leakage',estimatedMinutes:5,safety:['Use the approved guarding procedure; no access behind guards.']}))};
test('hourly matrix retains 24 unique references without repeating activities',()=>{const m=pmPrintMatrix(fixture);assert.equal(m.slots.length,24);assert.equal(m.rows.length,1);assert.equal(new Set(m.checks.map(c=>c.ref)).size,24);assert.throws(()=>pmPrintMatrix({...fixture,checks:[fixture.checks[0],fixture.checks[0]]}));});
test('printable PDF paginates large checklists and refuses missing safety',async()=>{const bytes=renderPmPrintPdf(fixture);const doc=await PDFDocument.load(bytes);assert.ok(doc.getPageCount()>=7);assert.throws(()=>renderPmPrintPdf({...fixture,checks:[{...fixture.checks[0],safety:[]}]}));});
