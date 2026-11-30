import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});
try{
 for(const theme of ['light','dark'])for(const width of [360,390,768,1280,1440]){
  const context=await browser.newContext({viewport:{width,height:900}});
  try{
   await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
   await context.addInitScript(()=>localStorage.setItem('mems.table.public.browser.acceptance.current',JSON.stringify({order:['name','quantity','category','scope','notes'],hidden:[],sort:null,criteria:[],pins:['name','quantity'],widths:{name:160,quantity:110,category:240,scope:320,notes:320}})));
   const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:4173/tests/browser/interface-fixture.html?theme='+theme);
   const table=page.getByRole('region',{name:'Resource records records'});
   await table.locator('tbody tr').first().waitFor();
   await page.getByRole('button',{name:'Open Pilot workspace menu'}).click();
   await page.getByRole('button',{name:'Catalog',exact:true}).click();
   assert.equal(await page.getByTestId('route').textContent(),'catalog');
   await page.getByRole('button',{name:'Resource type',exact:true}).click();
   await page.getByRole('option',{name:'Finished',exact:true}).click();
   assert.equal(await page.getByTestId('single').textContent(),'a');
   await page.getByRole('button',{name:'Confirm selection'}).click();
   assert.equal(await page.getByTestId('single').textContent(),'b');
   const multi=page.getByRole('button',{name:'Subcategories',exact:true});
   await multi.click();
   await page.getByRole('checkbox',{name:'Packing',exact:true}).check();
   assert.equal(await page.getByRole('checkbox',{name:'Restricted option',exact:true}).isDisabled(),true);
   await page.keyboard.press('Escape');
   assert.equal(await page.getByTestId('multi').textContent(),'a');
   await multi.click();await page.getByRole('checkbox',{name:'Packing',exact:true}).check();
   await page.getByRole('button',{name:'Confirm (2)',exact:true}).click();
   assert.equal(await page.getByTestId('multi').textContent(),'a,b');
   assert.equal(await table.getByRole('checkbox',{name:'Select record R2',exact:true}).isDisabled(),true);
   await table.getByRole('checkbox',{name:'Select record R1',exact:true}).check();
   assert.equal(await page.getByTestId('selected').textContent(),'R1');
   await page.getByRole('button',{name:'Quantity',exact:true}).click();
   await page.waitForFunction(()=>document.querySelector('th[data-table-column="quantity"]')?.getAttribute('aria-sort')==='ascending');
   assert.equal(await table.locator('tbody tr').first().getByRole('checkbox').getAttribute('aria-label'),'Select record R180');
   if(width>=1280){
    await page.waitForFunction(()=>Number.parseFloat(document.querySelector('th[data-table-column="name"]').style.left)>0);
    const metrics=await table.evaluate(el=>{const rail=el.querySelector('th[data-table-selection]');const name=el.querySelector('th[data-table-column="name"]');return {rail:rail.getBoundingClientRect().width,left:parseFloat(name.style.left)};});
    assert.ok(Math.abs(metrics.rail-metrics.left)<2,'pin offset reserves actual selection rail');
   }
   const sizes=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   assert.ok(sizes.scroll<=sizes.width+2,'page overflow '+JSON.stringify(sizes));
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({theme,width,status:'passed'}));
  }finally{await context.close();}
 }
}finally{await browser.close();}
