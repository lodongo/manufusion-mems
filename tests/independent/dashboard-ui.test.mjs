import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { barExtent, DashboardBars, DashboardMetric, DashboardPanel } from '../../src/components/DashboardUI.tsx';

test('bar visual extents are bounded and never invent a positive bar for zero',()=>{
    assert.equal(barExtent(0,100),0);
    assert.equal(barExtent(25,100),25);
    assert.equal(barExtent(200,100),100);
    assert.equal(barExtent(-1,100),0);
    assert.equal(barExtent(NaN,100),0);
    assert.equal(barExtent(1,0),0);
});
test('displayed metrics preserve exact formatted values, target and status; only actionable cards are buttons',()=>{
    const props={label:'Closing backlog',value:'1,234',target:'≤ 100',previous:'1,300',status:'Above limit',accent:'#ef4444',valueColor:'#ef4444'};
    const passive=renderToStaticMarkup(createElement(DashboardMetric,props));
    assert.match(passive,/<article/);
    assert.doesNotMatch(passive,/<button/);
    for(const s of ['1,234','Target: ≤ 100','Previous: 1,300','Above limit'])assert.ok(passive.includes(s),s);
    const active=renderToStaticMarkup(createElement(DashboardMetric,{...props,onClick:()=>{}}));
    assert.match(active,/<button/);
    assert.match(active,/focus-visible:outline-brand/);
});
test('bar labels retain supplied values and optional selected drill-down state',()=>{
    const items=[{key:'a',label:'Closed',value:0,display:'0 records',color:'#16a34a'},{key:'b',label:'Open',value:12,display:'12 records',note:'KES 1,234'}];
    const html=renderToStaticMarkup(createElement(DashboardBars,{items,onPick:()=>{},selected:'b'}));
    assert.match(html,/aria-pressed="true"/);
    assert.match(html,/width:0%/);
    assert.ok(html.includes('KES 1,234'));
    assert.ok(html.includes('0 records'));
    const passive=renderToStaticMarkup(createElement(DashboardBars,{items}));
    assert.doesNotMatch(passive,/<button/);
    const empty=renderToStaticMarkup(createElement(DashboardBars,{items:[],empty:'No reconciled records'}));
    assert.match(empty,/No reconciled records/);
});
test('panel uses existing theme classes and retains child content',()=>{
    const html=renderToStaticMarkup(createElement(DashboardPanel,{title:'Inventory',children:'KES 500'}));
    assert.match(html,/border-line bg-panel/);
    assert.match(html,/KES 500/);
});
