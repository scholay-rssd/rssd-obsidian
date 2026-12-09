import test from 'node:test';
import assert from 'node:assert/strict';
import {WORK_FORMS,formOf,formTarget,tabPlan} from '../src/work-tabs.mjs';

const note=(work,current=false)=>({type:'markdown',work,current});
const out=(kind,work,current=false)=>({type:'rssd-'+kind,work,current});

test('a tab shows one of four forms, and each form names the tab that shows it',()=>{
 assert.deepEqual(WORK_FORMS.map(form=>form.id),['edit','proof','article','cards']);
 assert.equal(formOf({type:'markdown',mode:'source'}),'edit');assert.equal(formOf({type:'markdown'}),'edit');
 assert.equal(formOf({type:'markdown',mode:'preview'}),'proof');
 assert.equal(formOf({type:'rssd-article'}),'article');assert.equal(formOf({type:'rssd-cards'}),'cards');
 assert.equal(formOf({type:'file-explorer'}),'');assert.equal(formOf(),'');
 for(const form of WORK_FORMS)assert.equal(formOf(formTarget(form.id)),form.id);
});

test('output tabs behind another are folded, so a work is listed once',()=>{
 assert.deepEqual(tabPlan([note('a',true),out('article','a'),out('cards','a')]),{folded:[1,2],order:null});
 // Another work's note and an unrelated tab are left alone.
 assert.deepEqual(tabPlan([note('a'),note('b',true),{type:'empty',work:'',current:false},out('article','b'),out('cards','b')]),{folded:[3,4],order:null});
});

test('an output tab in front takes the place of its work\'s note',()=>{
 const plan=tabPlan([note('a'),note('b'),out('article','a',true),out('cards','a')]);
 assert.deepEqual(plan.folded,[0,3]);
 // The article sits where note a was: before note b.
 const visible=[0,1,2,3].filter(index=>!plan.folded.includes(index)).sort((x,y)=>plan.order[x]-plan.order[y]);
 assert.deepEqual(visible,[2,1]);
 const second=tabPlan([note('a'),note('b'),out('article','b'),out('cards','b',true)]);
 assert.deepEqual(second.folded,[1,2]);
 assert.deepEqual([0,3].sort((x,y)=>second.order[x]-second.order[y]),[0,3]);
});

test('an output tab in front with no note of its work in the bar keeps its own place',()=>{
 assert.deepEqual(tabPlan([note('a'),out('article','b',true),out('cards','b')]),{folded:[2],order:null});
 assert.deepEqual(tabPlan([out('article','',true)]),{folded:[],order:null});
 assert.deepEqual(tabPlan([]),{folded:[],order:null});assert.deepEqual(tabPlan(null),{folded:[],order:null});
});
