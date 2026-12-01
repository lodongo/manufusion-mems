import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';
await mkdir('artifacts/interface',{recursive:true});
const browser=await chromium.launch({headless:true});
try{
 const presets=['crimson','azure','violet','olive','slate','sunrise','aqua','plum','steel','evergreen','coral','royal','forest','rose','sand','graphite','midnight','teal','burgundy','copper','emerald','daylight','ocean','savanna'];
 for(const theme of presets)for(const width of ['daylight','emerald'].includes(theme)?[360,390,768,1280,1440]:[390,1440]){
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
   if(width>=1280){
    await page.waitForFunction(()=>Number.parseFloat(document.querySelector('th[data-table-column="name"]').style.left)>0);
    const color=await table.locator('tbody tr').first().evaluate(row=>{const cell=row.querySelector('td.mems-frozen-row-cell');return {row:getComputedStyle(row).backgroundColor,cell:getComputedStyle(cell,'::after').backgroundColor,base:getComputedStyle(cell,'::before').backgroundColor,position:getComputedStyle(cell).position};});
    assert.equal(color.row,color.cell,'frozen status paint retains row tint');assert.notEqual(color.base,'rgba(0, 0, 0, 0)','opaque backing');assert.equal(color.position,'sticky');
   }
   if(['daylight','emerald'].includes(theme))await page.screenshot({path:'artifacts/interface/'+theme+'-'+width+'.png',fullPage:true});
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
 const context=await browser.newContext({viewport:{width:1280,height:900}});
 try{
  await context.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
  const page=await context.newPage();
  await page.goto('http://127.0.0.1:4173/tests/browser/interface-fixture.html?theme=daylight&large=1');
  const table=page.getByRole('region',{name:'Resource records records'});
  await table.locator('tbody tr').first().waitFor();
  assert.equal(await table.locator('tbody tr').count(),60);
  await table.getByRole('checkbox',{name:'Select record R1',exact:true}).check();
  await page.getByRole('button',{name:'Next page',exact:true}).click();
  assert.equal(await table.locator('tbody tr').count(),60);
  assert.equal(await table.locator('tbody tr').first().getByRole('checkbox').getAttribute('aria-label'),'Select record R61');
  assert.equal(await page.getByTestId('selected').textContent(),'R1');
  assert.ok(await page.getByText('1 selected · 1 outside shown rows',{exact:true}).isVisible());
  await page.getByRole('button',{name:'Last page',exact:true}).click();
  assert.equal(await table.locator('tbody tr').count(),20);
  await page.getByLabel('Search visible columns').fill('Resource 50000');
  await page.waitForFunction(()=>document.querySelectorAll('tbody tr').length===1);
  assert.ok(await table.getByRole('checkbox',{name:'Select record R50000',exact:true}).isVisible());
  console.log(JSON.stringify({rows:50000,renderedMaximum:60,scope:'fictional browser fixture',status:'passed'}));
  await page.screenshot({path:'artifacts/interface/large-table-filtered.png',fullPage:true});
 }finally{await context.close();}
 for(const theme of ['daylight','emerald'])for(const width of [390,1440]){
  const ctx=await browser.newContext({viewport:{width,height:900}});
  try{
   await ctx.route('**/*',route=>new URL(route.request().url()).hostname==='127.0.0.1'?route.continue():route.abort());
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const base='http://127.0.0.1:4173/tests/browser/interface-fixture.html?theme='+theme;
   await page.goto(base+'&pilot=records');
   await page.getByRole('button',{name:'Choose Record views'}).waitFor();
   await page.getByRole('button',{name:'Choose Record views'}).click();
   await page.getByRole('button',{name:/Ready for review/}).click();
   await page.getByRole('region',{name:'Ready for review records'}).waitFor();
   if(width===390){
    const list=page.getByTestId('mobile-record-list');
    await list.waitFor();
    assert.ok(await list.locator('article').count()>0);
    assert.ok(await list.getByText('Quantity',{exact:true}).first().isVisible());
    assert.equal(await list.getByRole('button',{name:'Open record R2',exact:true}).count(),0);
    await list.getByRole('button',{name:'Open record R1',exact:true}).click();
    assert.equal(await page.getByTestId('detail').textContent(),'R1');
    await page.getByRole('button',{name:'Switch to full table'}).click();
    await page.getByRole('region',{name:'Ready for review records'}).locator('tbody tr').first().waitFor();
    await page.getByRole('button',{name:'Switch to record view'}).click();
    await list.waitFor();
   }else{
    await page.getByRole('region',{name:'Ready for review records'}).locator('tbody tr').first().waitFor();
    assert.equal(await page.getByTestId('mobile-record-list').count(),0);
   }
   const sizing=await page.evaluate(()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth}));
   assert.ok(sizing.s<=sizing.w+2,'operational workspace overflow');
   await page.screenshot({path:'artifacts/interface/operational-'+theme+'-'+width+'.png',fullPage:true});
   await page.goto(base+'&pilot=finance');
   await page.getByRole('button',{name:'Choose Finance sections'}).click();
   await page.getByRole('button',{name:'GL account mapping',exact:true}).click();
   assert.equal(await page.getByTestId('finance-section').textContent(),'mapping');
   assert.equal(await page.getByRole('navigation',{name:'Sections',exact:true}).count(),0);
   await page.screenshot({path:'artifacts/interface/finance-'+theme+'-'+width+'.png',fullPage:true});
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({theme,width,pilot:'operational and finance layout',status:'passed'}));
  }finally{await ctx.close();}
 }
}finally{await browser.close();}
