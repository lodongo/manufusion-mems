import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
await mkdir('artifacts/interface',{recursive:true});
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});
try{
 for(const theme of ['daylight','emerald'])for(const width of [360,390,1280]){
  const ctx=await browser.newContext({viewport:{width,height:800},hasTouch:width<500,isMobile:width<500});
  await ctx.addInitScript(()=>localStorage.setItem('mems.fin.rail','collapsed'));const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:4173/tests/browser/interface-fixture.html?theme='+theme+'&pilot=budget');
  const grid=page.getByTestId('budget-grid-scroll');await grid.waitFor();
  // Opens in full screen: covers the viewport; long GL names wrap instead of being cut off.
  const root=await page.getByTestId('budget-grid-root').boundingBox();
  assert.ok(root.x<=1&&root.y<=1&&root.width>=width-1,'full screen '+JSON.stringify(root));
  const longName=page.getByText('Repairs and maintenance – plant machinery and mechanical equipment (fictional)',{exact:true});
  const fits=await longName.evaluate(el=>({sw:el.scrollWidth,cw:el.clientWidth,ws:getComputedStyle(el).whiteSpace,to:getComputedStyle(el).textOverflow}));
  assert.ok(fits.sw<=fits.cw+1&&fits.ws==='normal'&&fits.to!=='ellipsis','GL name shown in full '+JSON.stringify(fits));
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('dialog',{name:'Budget grid, full screen'}).count(),0,'Escape leaves full screen');
  await page.getByRole('button',{name:'Full screen'}).click();
  await page.getByRole('dialog',{name:'Budget grid, full screen'}).waitFor();
  const m=await grid.evaluate(el=>({cw:el.clientWidth,sw:el.scrollWidth,ch:el.clientHeight,sh:el.scrollHeight}));
  assert.ok(m.sw>m.cw+200,'grid wider than viewport '+JSON.stringify(m));
  const nameBefore=await page.locator('tbody th').first().boundingBox();
  await grid.evaluate(el=>{el.scrollLeft=600;el.scrollTop=300;});
  await page.waitForTimeout(100);
  const after=await grid.evaluate(el=>({l:el.scrollLeft,t:el.scrollTop}));
  assert.ok(after.l>=590&&after.t>=290,'scrolled '+JSON.stringify(after));
  const gridBox=await grid.boundingBox();
  const corner=await page.locator('thead th').first().boundingBox();
  assert.ok(Math.abs(corner.x-gridBox.x)<3&&Math.abs(corner.y-gridBox.y)<3,'corner frozen '+JSON.stringify({corner,gridBox}));
  const firstBody=await page.locator('tbody tr th').nth(4).boundingBox();
  assert.ok(Math.abs(firstBody.x-gridBox.x)<3,'GL column frozen');
  const foot=await page.locator('tfoot th').boundingBox();
  assert.ok(Math.abs(foot.y+foot.height-(gridBox.y+gridBox.height))<4,'total row frozen at bottom '+JSON.stringify({foot,gridBox}));
  // touch swipe horizontally on body cells
  if(width<500){
   // Real touch swipes (touchstart/move/end): from a figure cell, an input and the frozen GL column.
   await grid.evaluate(el=>{el.scrollLeft=0;el.scrollTop=0;});await grid.scrollIntoViewIfNeeded();const cdp=await ctx.newCDPSession(page);
   const swipe=async(x,y)=>{await grid.evaluate(el=>{el.scrollLeft=0});await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let i=1;i<=10;i++)await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:x-i*20,y}]});await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(250);return grid.evaluate(el=>el.scrollLeft);};
   const cellBox=await page.locator('tbody tr').nth(3).locator('td').nth(2).boundingBox();
   const inputBox=await page.locator('tbody input').first().boundingBox();
   const nameBox=await page.locator('tbody tr').nth(4).locator('th').boundingBox();
   for(const [label,box] of [['cell',cellBox],['input',inputBox],['frozen column',nameBox]]){const l=await swipe(Math.round(Math.min(box.x+box.width/2,width-30)),Math.round(box.y+box.height/2));assert.ok(l>80,'touch swipe on '+label+' scrolls sideways: '+l);}
  }
  await grid.evaluate(el=>{el.scrollLeft=0;el.scrollTop=0;});
  const page2=await page.evaluate(()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth}));
  assert.ok(page2.s<=page2.w+2,'page itself does not overflow '+JSON.stringify(page2));
  await page.screenshot({path:'artifacts/interface/budget-period-'+theme+'-'+width+'.png'});
  // GL-account mode: enter annual, check spread and totals
  await page.getByRole('radio',{name:'By GL account'}).click();
  const input=page.getByRole('textbox',{name:/^5108 .* annual budget$/});
  await input.fill('1,200,000');
  const cells=await page.locator('tbody tr',{has:input}).locator('td').allTextContents();
  await page.getByRole('button',{name:'Save',exact:true}).first().click();
  await page.waitForFunction(()=>document.querySelector('[data-testid="budget-saved"]').textContent.startsWith('5108:'));
  const saved=await page.getByTestId('budget-saved').textContent();
  const parts=saved.split(':')[1].split('|').map(Number);
  assert.equal(parts.length,12);assert.equal(Math.round(parts.reduce((a,b)=>a+b,0)*100),120000000,'spread reconciles exactly '+saved);
  await page.screenshot({path:'artifacts/interface/budget-gl-'+theme+'-'+width+'.png'});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({theme,width,grid:m,status:'passed'}));
  await ctx.close();
 }
}finally{await browser.close();}

// Material forecasting statistical dashboard (fictional material): renders, no page overflow, six formulas listed.
{
 const browser2=await chromium.launch({headless:true});
 try{
  for(const theme of ['daylight','emerald'])for(const width of [360,1280]){
   const ctx=await browser2.newContext({viewport:{width,height:900}});
   await ctx.addInitScript(()=>localStorage.setItem('mems.fin.rail','collapsed'));
   const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:4173/tests/browser/interface-fixture.html?theme='+theme+'&pilot=forecast');
   const dash=page.getByText('Statistical dashboard',{exact:true});await dash.waitFor();
   assert.equal(await page.getByRole('region',{name:'Six safety-stock formulas for this material'}).locator('li').count(),7);
   assert.ok(await page.getByText('MEMS (applied)').isVisible());
   const sizes=await page.evaluate(()=>{const el=[...document.querySelectorAll('div')].find(d=>getComputedStyle(d).overflowY==='auto'&&d.scrollWidth>0);return {w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth,inner:el?el.scrollWidth-el.clientWidth:0};});
   assert.ok(sizes.s<=sizes.w+2&&sizes.inner<=2,'forecast dashboard overflow '+JSON.stringify(sizes));
   await page.screenshot({path:'artifacts/interface/forecast-stats-'+theme+'-'+width+'.png',fullPage:true});
   assert.deepEqual(errors,[]);
   console.log(JSON.stringify({theme,width,pilot:'forecast statistics',status:'passed'}));
   await ctx.close();
  }
 }finally{await browser2.close();}
}
