import test from 'node:test';
import assert from 'node:assert/strict';
import {postTarget,manifestHash,queuePost,sendQueued,spacePostState,tagsById,editionTags,tagIdsOf,tagChips,tagReminder,tagChanges,tagName,tagIcon,tagColor,brandPath,tagMenuIcon,iconChoices,postHistory,QUEUE_LIMIT,NOT_TAGGED,OUTPUT_DESTINATION} from '../src/external-posts.mjs';
import {emptyFilter,normalizeFilter,matches,facetCounts,activeChips,withoutChip,narrowedBy} from '../src/works-filter.mjs';

const settings=()=>({baselines:{research:{'propensity':{workId:'w-1'}}},baselinesByLocale:{research:{en:{'propensity':{workId:'w-1'}}}}});
const properties={'rssd-id':'propensity','rssd-locale':'zh-CN','rssd-version':3};
const target={workspaceId:'research',workId:'w-1',locale:'zh-CN',revision:3};
const marked=(over={})=>({...target,kind:'tagged',tagId:'seed-wechat-1',requestKey:'k-'+Math.random().toString(36).slice(2),...over});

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
   if(request.requestKey==='refused')throw Object.assign(Error('This tag was retired'),{status:409,code:'tag_retired'});
   sent.push(request.requestKey);return {...request,id:'r-'+request.requestKey};
  }});
 assert.deepEqual(sent,['ok']);assert.deepEqual(result.sent.map(r=>r.id),['r-ok']);
 assert.deepEqual(result.dropped.map(d=>d.request.requestKey),['refused']);assert.match(result.dropped[0].error,/retired/);
 assert.deepEqual(s.externalPostQueue.map(item=>item.request.requestKey),['offline','revoked','old']);assert.equal(result.waiting,3);
 assert.deepEqual(asked,['research','pets'],'each space is asked once');
 // A failed capability read counts as "not yet", so nothing is lost.
 const again=await sendQueued(s,{supported:()=>{throw Error('down');},send:()=>assert.fail('nothing is sent')});
 assert.equal(again.waiting,3);void ok;void offline;void revoked;void refused;void old;
});

// Made-up tags and records, as GET /external-post-tags and GET /external-posts return them.
const tagRows=[
 {id:'seed-wechat-1',text:'文章已发',group:'公众号',platform:'wechat-official-account',retiredAt:''},
 {id:'seed-wechat-3',text:'贴图已发',group:'公众号',platform:'wechat-official-account',retiredAt:''},
 {id:'t-cut',text:'视频待剪',group:'小红书',platform:'xiaohongshu',retiredAt:''},
 {id:'t-round',text:'第二轮',group:'',platform:'',retiredAt:''},
 {id:'t-old',text:'旧说法',group:'公众号',platform:'',retiredAt:'2026-12-08T00:00:00.000Z'},
 {id:'bad id',text:'坏的'},
];
const by=(id,actorName)=>({actor:actorName?'device:'+id:'user:owner',actorName:actorName||''});
const rows=[
 {...target,id:'r-6',kind:'untagged',tagId:'seed-wechat-3',requestKey:'a',...by('d-2','小李-台式机'),createdAt:'2026-12-07T05:00:00.000Z'},
 {...target,id:'r-5',kind:'tagged',tagId:'t-cut',requestKey:'b',...by('d-2','小李-台式机'),createdAt:'2026-12-07T04:00:00.000Z'},
 {...target,id:'r-4',kind:'tagged',tagId:'seed-wechat-3',requestKey:'c',...by('d-1','小王-笔记本'),createdAt:'2026-12-07T03:00:00.000Z'},
 {...target,id:'r-3',revision:2,kind:'tagged',tagId:'seed-wechat-1',url:'https://mp.example.com/s/a',requestKey:'d',...by('d-1','小王-笔记本'),createdAt:'2026-12-06T03:00:00.000Z'},
 {...target,id:'r-2',revision:2,kind:'tagged',tagId:'t-old',requestKey:'e',...by('d-1','小王-笔记本'),createdAt:'2026-12-06T02:00:00.000Z'},
 {...target,id:'r-1',revision:2,kind:'exported',destination:'xiaohongshu',manifestHash:'a'.repeat(64),requestKey:'f',...by(),createdAt:'2026-12-05T03:00:00.000Z'},
];
const state={research:spacePostState(tagRows,rows)},byId=tagsById(state,'research');

test('a space keeps its tag list and the tags each edition carries now',()=>{
 assert.deepEqual(state.research.tags.map(t=>t.id),['seed-wechat-1','seed-wechat-3','t-cut','t-round','t-old'],'a row the contract cannot read is left out');
 assert.deepEqual(Object.keys(editionTags(state,[],{space:'research',workId:'w-1'})).sort(),['seed-wechat-1','t-cut','t-old']);
 assert.deepEqual(editionTags(state,[],{space:'research'}),{});assert.deepEqual(editionTags(state,[],{space:'pets',workId:'w-1'}),{});
 assert.deepEqual(tagIdsOf({}),[NOT_TAGGED]);
 assert.equal(tagName(byId['seed-wechat-1']),'公众号 · 文章已发');assert.equal(tagName(byId['t-round']),'第二轮');assert.equal(tagName(undefined),'已删除的标记');
 assert.equal(tagName({text:'已发',group:'工作号',platform:'wechat-official-account'}),'公众号 · 工作号 · 已发','a group other than the platform is kept');
 assert.equal(tagIcon(byId['t-cut']),'brand-xiaohongshu');assert.equal(tagIcon(byId['t-round']),'tag');
});

test('a tag put on or taken off here shows at once, before the Center has it',()=>{
 const queue=[];
 queuePost({externalPostQueue:queue},{...target,kind:'untagged',tagId:'t-cut',requestKey:'q1'});
 const s={externalPostQueue:queue};
 queuePost(s,{...target,kind:'tagged',tagId:'t-round',url:'https://xhslink.example.com/x',requestKey:'q2'},{now:()=>'2026-12-08T01:00:00.000Z'});
 queuePost(s,{...target,locale:'en',kind:'tagged',tagId:'seed-wechat-3',requestKey:'q3'});
 const tags=editionTags(state,s.externalPostQueue,{space:'research',workId:'w-1'});
 assert.deepEqual(Object.keys(tags).sort(),['seed-wechat-1','t-old','t-round']);
 assert.deepEqual(tags['t-round'],{id:'',revision:3,at:'2026-12-08T01:00:00.000Z',actor:'',actorName:'',pending:true,url:'https://xhslink.example.com/x'});
 assert.match(tagChips(tags,byId,3).find(c=>c.tagId==='t-round').title,/刚挂上，还没发到 Center/);
});

test('a card shows each tag in its own words with its platform icon, in list order, and flags older versions',()=>{
 const chips=tagChips(editionTags(state,[],{space:'research',workId:'w-1'}),byId,3);
 assert.deepEqual(chips.map(c=>[c.tagId,c.text,c.icon,c.tone]),[
  ['seed-wechat-1','文章已发 旧版','brand-wechat','warning'],['t-cut','视频待剪','brand-xiaohongshu',''],['t-old','旧说法 旧版','tag','warning']]);
 assert.equal(chips[0].title,'公众号 · 文章已发：小王-笔记本 于 12/06 挂上，第 2 版；当前是第 3 版');
 assert.equal(tagChips({gone:{revision:1,at:'2026-12-01T00:00:00Z'}},byId,1)[0].text,'已删除的标记');
});

test('before a copy the plug-in repeats the tags of that platform, and says nothing when there are none',()=>{
 const tags=editionTags(state,[],{space:'research',workId:'w-1'});
 assert.equal(tagReminder(tags,byId,'wechat-official-account'),'这篇已挂着：公众号 · 文章已发（小王-笔记本 12/06）。');
 assert.equal(tagReminder(tags,byId,'douyin'),null);
});

test('the picker\'s choice becomes tags to put on and take off; a retired tag is kept or removed, never newly put on',()=>{
 const current=editionTags(state,[],{space:'research',workId:'w-1'});
 assert.deepEqual(tagChanges(current,['seed-wechat-1','t-old','t-round','seed-wechat-3'],byId),{add:['t-round','seed-wechat-3'],remove:['t-cut']});
 assert.deepEqual(tagChanges(current,['seed-wechat-1','t-cut'],byId),{add:[],remove:['t-old']});
 assert.deepEqual(tagChanges({},['t-old','missing'],byId),{add:[],remove:[]});
});

test('the details history lists every record of the edition, newest first',()=>{
 const lines=postHistory([...rows,{...rows[2],id:'r-9',locale:'en'}],target,byId);
 assert.deepEqual(lines.map(l=>l.id),['r-6','r-5','r-4','r-3','r-2','r-1']);
 assert.equal(lines[0].text,'12/07 · 去掉 公众号 · 贴图已发 · v3 · 小李-台式机');
 assert.equal(lines[3].url,'https://mp.example.com/s/a');
 assert.equal(lines[5].text,'12/05 · 导出了卡片 · 小红书 · v2 · 所有者');
});

test('the Works filter narrows by tag, or to works with none',()=>{
 const works=[{title:'A',locale:'zh-CN',version:3,postTags:editionTags(state,[],{space:'research',workId:'w-1'})},{title:'B',locale:'zh-CN',version:1,postTags:{}}];
 const filter={...emptyFilter(),postTags:['t-cut']};
 assert.deepEqual(works.filter(w=>matches(w,filter)).map(w=>w.title),['A']);
 assert.deepEqual(works.filter(w=>matches(w,{...filter,postTags:[NOT_TAGGED]})).map(w=>w.title),['B']);
 assert.deepEqual([...facetCounts(works,filter,()=>({})).postTags].sort(),[['none',1],['seed-wechat-1',1],['t-cut',1],['t-old',1]]);
 assert.equal(narrowedBy(filter),1);
 assert.deepEqual(activeChips({...filter,postTags:['t-cut',NOT_TAGGED]},{tagName:id=>tagName(byId[id])}).map(c=>c.text),['小红书 · 视频待剪','没有外发标记']);
 assert.deepEqual(withoutChip(filter,{facet:'postTags',value:'t-cut'}).postTags,[]);
 assert.deepEqual(normalizeFilter({postTags:['t-cut',3,'']}).postTags,['t-cut']);
 assert.deepEqual(normalizeFilter({posted:['xiaohongshu']}).postTags,[],'a filter kept by the first version narrows nothing');
});

import {batchChosen,tagSwaps,tagChanges as changesOf} from '../src/external-posts.mjs';
test('a change to several works puts tags on and takes tags off each, and leaves the rest of its tags alone',()=>{
 const byId={due:{id:'due',group:'公众号',text:'文章待发'},sent:{id:'sent',group:'公众号',text:'文章已发'},note:{id:'note',group:'小红书',text:'笔记已发'},old:{id:'old',group:'公众号',text:'旧',retiredAt:'2026-01-01'}};
 const plan={add:['sent'],remove:['due']};
 assert.deepEqual(batchChosen({due:{},note:{}},plan).sort(),['note','sent']);
 assert.deepEqual(changesOf({due:{},note:{}},batchChosen({due:{},note:{}},plan),byId),{add:['sent'],remove:['due']});
 assert.deepEqual(changesOf({sent:{}},batchChosen({sent:{}},plan),byId),{add:[],remove:[]},'a work that is already so is not touched');
 assert.deepEqual(changesOf({},batchChosen({},{add:['old']}),byId),{add:[],remove:[]},'a retired tag is not put on');
 assert.deepEqual(batchChosen(null,{}),[]);
});
test('a carried tag can be swapped for another of its group; only the group joins them',()=>{
 const byId={due:{id:'due',group:'公众号',text:'文章待发'},sent:{id:'sent',group:'公众号',text:'文章已发'},note:{id:'note',group:'小红书',text:'笔记已发'},old:{id:'old',group:'公众号',text:'旧',retiredAt:'2026-01-01'},loose:{id:'loose',group:'',text:'散'}};
 assert.deepEqual(tagSwaps({due:{}},byId).map(s=>s.from.id+'>'+s.to.id),['due>sent'],'not a retired tag, not another group');
 assert.deepEqual(tagSwaps({due:{},sent:{}},byId),[],'nothing of the group is left to swap to');
 assert.deepEqual(tagSwaps({loose:{}},byId),[],'a tag without a group has no siblings');
 assert.deepEqual(tagSwaps({gone:{}},byId),[]);
});

test('a tag is drawn with the icon and colour chosen for it; brand marks come first in the picker',()=>{
 const own={id:'t',text:'视频待剪',platform:'douyin',icon:'scissors',color:'orange'};
 assert.equal(tagIcon(own),'scissors');assert.equal(tagColor(own),'#f76b15');assert.equal(tagColor({id:'t',text:'a'}),'');
 assert.equal(tagIcon({platform:'douyin'}),'brand-douyin');
 assert.match(brandPath('brand-wechat'),/^M/);assert.equal(brandPath('scissors'),'');assert.equal(brandPath(''),'');
 assert.equal(tagMenuIcon(own),'scissors');assert.equal(tagMenuIcon({platform:'douyin'}),'music-2','a menu takes Lucide names only');assert.equal(tagMenuIcon({icon:'brand-x'}),'tag');
 const [brands,symbols]=iconChoices();
 assert.equal(brands.title,'社交平台');assert.deepEqual(brands.icons.slice(0,3).map(icon=>icon.label),['微信','抖音','小红书']);
 assert.ok(brands.icons.every(icon=>brandPath(icon.id))&&symbols.icons.every(icon=>!brandPath(icon.id)));
 assert.equal(tagChips({t:{revision:1,at:''}},{t:own},1)[0].color,'#f76b15');
});
