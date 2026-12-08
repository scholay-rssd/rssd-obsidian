import test from 'node:test';
import assert from 'node:assert/strict';
import {postTarget,manifestHash,queuePost,sendQueued,postsOf,postedTo,postMarks,postReminder,postHistory,latestExternalPosts,QUEUE_LIMIT,NOT_POSTED,OUTPUT_DESTINATION} from '../src/external-posts.mjs';
import {emptyFilter,normalizeFilter,matches,facetCounts,activeChips,withoutChip,narrowedBy} from '../src/works-filter.mjs';

const settings=()=>({baselines:{research:{'propensity':{workId:'w-1'}}},baselinesByLocale:{research:{en:{'propensity':{workId:'w-1'}}}}});
const properties={'rssd-id':'propensity','rssd-locale':'zh-CN','rssd-version':3};
const target={workspaceId:'research',workId:'w-1',locale:'zh-CN',revision:3};
const marked=(over={})=>({...target,kind:'marked',destination:'wechat-official-account',requestKey:'k-'+Math.random().toString(36).slice(2),...over});

test('a note names its Center edition by the synced version, and a note never saved names none',()=>{
 assert.deepEqual(postTarget(settings(),{space:'research',properties}),target);
 assert.deepEqual(postTarget(settings(),{space:'research',properties:{...properties,'rssd-locale':'en'}}),{...target,locale:'en'});
 assert.equal(postTarget(settings(),{space:'research',properties:{...properties,'rssd-id':'unsaved'}}),null);
 assert.equal(postTarget(settings(),{space:'research',properties:{...properties,'rssd-version':0}}),null);
 assert.equal(postTarget(settings(),{space:'research',properties:{...properties,'rssd-version':'3'}}),null);
 assert.equal(postTarget(settings(),{space:'',properties}),null);
 assert.deepEqual(OUTPUT_DESTINATION,{article:'wechat-official-account',cards:'xiaohongshu'});
});

test('one manifest gives one hash whatever the order of its keys',async()=>{
 const a=await manifestHash({style:'site',source:{id:'x',version:3},files:[{path:'a',bytes:1}]});
 const b=await manifestHash({files:[{bytes:1,path:'a'}],source:{version:3,id:'x'},style:'site'});
 assert.match(a,/^[0-9a-f]{64}$/);assert.equal(a,b);
 assert.notEqual(a,await manifestHash({style:'site:plain',source:{id:'x',version:3},files:[{path:'a',bytes:1}]}));
});

test('the queue takes only records the contract accepts, once per key, and keeps the newest',()=>{
 const s=settings(),first=marked();
 queuePost(s,first,{now:()=>'2026-12-08T00:00:00.000Z'});queuePost(s,first);
 assert.equal(s.externalPostQueue.length,1);assert.equal(s.externalPostQueue[0].at,'2026-12-08T00:00:00.000Z');
 assert.throws(()=>queuePost(s,marked({url:'http://mp.example.com/'})),{code:'invalid_url'});
 assert.throws(()=>queuePost(s,marked({actor:'device:x',kind:'posted'})),{code:'invalid_kind'});
 for(let i=0;i<QUEUE_LIMIT+5;i++)queuePost(s,marked({requestKey:'bulk-'+i}));
 assert.equal(s.externalPostQueue.length,QUEUE_LIMIT);assert.equal(s.externalPostQueue.at(-1).request.requestKey,'bulk-'+(QUEUE_LIMIT+4));
});

test('queued records wait for an unreachable or older Center and a renewed key; a refused one is dropped',async()=>{
 const s={};
 const ok=queuePost(s,marked({requestKey:'ok'})),offline=queuePost(s,marked({requestKey:'offline'})),revoked=queuePost(s,marked({requestKey:'revoked'}));
 const refused=queuePost(s,marked({requestKey:'refused'})),old=queuePost(s,marked({workspaceId:'pets',requestKey:'old'}));
 const sent=[],asked=[];
 const result=await sendQueued(s,{
  supported:space=>{asked.push(space);return space==='research';},
  send:async request=>{
   if(request.requestKey==='offline')throw Object.assign(Error('timeout'),{code:'timeout'});
   if(request.requestKey==='revoked')throw Object.assign(Error('revoked'),{status:401});
   if(request.requestKey==='refused')throw Object.assign(Error('Only a record of the same work, language and destination can be withdrawn'),{status:409,code:'invalid_withdraws'});
   sent.push(request.requestKey);return {...request,id:'r-'+request.requestKey};
  }});
 assert.deepEqual(sent,['ok']);assert.deepEqual(result.sent.map(r=>r.id),['r-ok']);
 assert.deepEqual(result.dropped.map(d=>d.request.requestKey),['refused']);assert.match(result.dropped[0].error,/withdrawn/);
 assert.deepEqual(s.externalPostQueue.map(item=>item.request.requestKey),['offline','revoked','old']);assert.equal(result.waiting,3);
 assert.deepEqual(asked,['research','pets'],'each space is asked once');
 // A failed capability read counts as "not yet", so nothing is lost.
 const again=await sendQueued(s,{supported:()=>{throw Error('down');},send:()=>assert.fail('nothing is sent')});
 assert.equal(again.waiting,3);void ok;void offline;void revoked;void refused;void old;
});

const rows=[
 {...target,id:'r-4',kind:'withdrawn',destination:'wechat-official-account',withdraws:'r-3',requestKey:'a',actor:'device:d-2',actorName:'小李-台式机',createdAt:'2026-12-07T04:00:00.000Z'},
 {...target,id:'r-3',kind:'marked',destination:'wechat-official-account',url:'https://mp.example.com/s/b',requestKey:'b',actor:'device:d-2',actorName:'小李-台式机',createdAt:'2026-12-07T03:00:00.000Z'},
 {...target,id:'r-2',revision:2,kind:'marked',destination:'wechat-official-account',account:'研究方法',requestKey:'c',actor:'device:d-1',actorName:'小王-笔记本',createdAt:'2026-12-06T03:00:00.000Z'},
 {...target,id:'r-1',revision:2,kind:'exported',destination:'xiaohongshu',manifestHash:'a'.repeat(64),requestKey:'d',actor:'user:owner',actorName:'',createdAt:'2026-12-05T03:00:00.000Z'},
];

test('a card shows where the work was posted, by whom, and whether it was an older version',()=>{
 const state={research:latestExternalPosts(rows)},posts=postsOf(state,{space:'research',workId:'w-1'});
 assert.deepEqual(postedTo(posts),['wechat-official-account'],'an export is not a post');
 assert.deepEqual(postedTo({}),[NOT_POSTED]);assert.deepEqual(postsOf(state,{space:'research'}),{});
 assert.deepEqual(postMarks(posts,3),[{destination:'wechat-official-account',text:'公众号 旧版',tone:'warning',title:'已由 小王-笔记本 于 12/06 发到公众号（研究方法），第 2 版；当前是第 3 版'}]);
 assert.deepEqual(postMarks(posts,2)[0].text,'公众号');
 assert.equal(postReminder(posts,'wechat-official-account',3),'这篇已由 小王-笔记本 于 12/06 发到公众号（第 2 版，当前是第 3 版）。');
 assert.equal(postReminder(posts,'xiaohongshu',3),null);
});

test('the details history lists every record of the edition, newest first, with withdrawn marks flagged',()=>{
 const lines=postHistory([...rows,{...rows[2],id:'r-9',locale:'en'}],target);
 assert.deepEqual(lines.map(l=>[l.id,l.withdrawn]),[['r-4',false],['r-3',true],['r-2',false],['r-1',false]]);
 assert.equal(lines[1].url,'https://mp.example.com/s/b');
 assert.equal(lines[2].text,'12/06 · 公众号 · 已发布 · v2 · 小王-笔记本 · 研究方法');
 assert.equal(lines[3].text,'12/05 · 小红书 · 导出了卡片 · v2 · 所有者');
});

test('the Works filter narrows by where works were posted',()=>{
 const posts=postsOf({research:latestExternalPosts(rows)},{space:'research',workId:'w-1'});
 const works=[{title:'A',locale:'zh-CN',version:3,posts},{title:'B',locale:'zh-CN',version:1,posts:{}}];
 const filter={...emptyFilter(),posted:['wechat-official-account']};
 assert.deepEqual(works.filter(w=>matches(w,filter)).map(w=>w.title),['A']);
 assert.deepEqual(works.filter(w=>matches(w,{...filter,posted:[NOT_POSTED]})).map(w=>w.title),['B']);
 assert.deepEqual([...facetCounts(works,filter,()=>({})).posted],[['wechat-official-account',1],[NOT_POSTED,1]]);
 assert.equal(narrowedBy(filter),1);
 assert.deepEqual(activeChips(filter).map(c=>c.text),['公众号']);
 assert.deepEqual(withoutChip(filter,{facet:'posted',value:'wechat-official-account'}).posted,[]);
 assert.deepEqual(normalizeFilter({posted:['weibo','xiaohongshu']}).posted,['xiaohongshu']);
 assert.deepEqual(normalizeFilter({}).posted,[],'a filter kept by an earlier version narrows nothing');
});
