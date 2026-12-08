import test from 'node:test';
import assert from 'node:assert/strict';
import {emptyFilter,normalizeFilter,matches,facetCounts,narrowedBy,activeChips,withoutChip,toggled,dateRangeText,datePreset,NO_WRITER} from '../src/works-filter.mjs';

const work=(id,extra={})=>({id,title:'T '+id,summary:'S '+id,date:'2026-11-10',locale:'zh-CN',section:'methods',author:'研究方法',category:'方法百科',...extra});
const works=[
 work('a',{section:'methods',date:'2026-11-11'}),
 work('b',{section:'statistics',date:'2026-11-05',author:''}),
 work('c',{section:'methods',date:'2026-10-20'}),
 work('d',{section:'frontiers',date:'2026-11-01',locale:'en'}),
];
const writers={a:{agent:'Codex',model:'6.1 Terra',machine:'metho-mac'},b:{agent:'Cursor',model:'Auto',machine:'studio'},c:null,d:{agent:'Codex',model:'6.1 Terra'}},states={a:'edited',b:'synced',c:'conflict',d:'synced'};
const context=w=>({state:states[w.id],writer:writers[w.id]});
const ids=filter=>works.filter(w=>matches(w,filter,context(w))).map(w=>w.id);

test('an empty filter lists every work of the language on screen',()=>{
 assert.deepEqual(ids(emptyFilter()),['a','b','c']);
 assert.deepEqual(ids(emptyFilter('en')),['d']);
 assert.equal(narrowedBy(emptyFilter('en')),0,'the language is a choice of list, not a narrowing');
});

test('several sections, agents or models may be chosen, and any of them matches',()=>{
 assert.deepEqual(ids({...emptyFilter(),sections:['methods','statistics']}),['a','b','c']);
 assert.deepEqual(ids({...emptyFilter(),sections:['statistics']}),['b']);
 assert.deepEqual(ids({...emptyFilter(),agents:['Codex','Cursor']}),['a','b']);
 assert.deepEqual(ids({...emptyFilter(),models:['6.1 Terra']}),['a']);
 assert.deepEqual(ids({...emptyFilter(),agents:[NO_WRITER]}),['c'],'works with no recorded writer can be listed on their own');
 assert.deepEqual(ids({...emptyFilter(),models:[NO_WRITER]}),['c']);
 assert.deepEqual(ids({...emptyFilter(),machines:['studio']}),['b']);
 assert.deepEqual(ids({...emptyFilter(),machines:[NO_WRITER]}),['c'],'a writer without a machine on record counts as not recorded');
});

test('facets combine: every chosen facet must match',()=>{
 const filter={...emptyFilter(),status:'edited',sections:['methods'],agents:['Codex'],models:['6.1 Terra']};
 assert.deepEqual(ids(filter),['a']);assert.equal(narrowedBy(filter),4);
 assert.deepEqual(ids({...emptyFilter(),status:'edited'}),['a','c'],'a conflict counts as edited');
 assert.deepEqual(ids({...emptyFilter(),status:'check'}),['b']);
});

test('a date range includes both ends, and a work without a date drops out once a range is set',()=>{
 assert.deepEqual(ids({...emptyFilter(),from:'2026-11-05',to:'2026-11-11'}),['a','b']);
 assert.deepEqual(ids({...emptyFilter(),from:'2026-11-01'}),['a','b']);
 assert.deepEqual(ids({...emptyFilter(),to:'2026-10-31'}),['c']);
 assert.equal(matches(work('x',{date:''}),{...emptyFilter(),from:'2026-01-01'},{}),false);
 assert.equal(matches(work('x',{date:''}),emptyFilter(),{}),true);
});

test('search narrows within the filter',()=>{
 assert.equal(matches(works[0],emptyFilter(),{query:'s a'}),true);
 assert.equal(matches(works[0],emptyFilter(),{query:'nothing'}),false);
});

test('each option is counted with every other facet applied but its own',()=>{
 const counts=facetCounts(works,{...emptyFilter(),sections:['methods'],status:'edited'},context);
 assert.deepEqual(counts.status,{all:2,edited:2,check:0},'status counts ignore the status choice but keep the section');
 assert.deepEqual(Object.fromEntries(counts.sections),{methods:2},'a section with no edited work has no count');
 assert.deepEqual(Object.fromEntries(counts.agents),{Codex:1,[NO_WRITER]:1});assert.deepEqual(Object.fromEntries(counts.models),{'6.1 Terra':1,[NO_WRITER]:1});
 assert.deepEqual(counts.locale,{'zh-CN':2,en:0});
 assert.equal(counts.dates,2,'what the whole filter lists');
 const plain=facetCounts(works,emptyFilter(),context,'');
 assert.deepEqual(Object.fromEntries(plain.sections),{methods:2,statistics:1});assert.deepEqual(plain.locale,{'zh-CN':3,en:1});
});

test('stored or hand-built filters are cleaned, and an inverted range is put the right way round',()=>{
 assert.deepEqual(normalizeFilter(null),emptyFilter());
 assert.deepEqual(normalizeFilter({status:'nope',locale:'fr',sections:['a','a',3],writers:'x',from:'2026-11-10',to:'2026-11-01'}),
  {stages:['draft','published'],status:'all',locale:'zh-CN',postTags:[],cardVariants:[],spaces:[],sections:['a'],agents:[],models:[],machines:[],from:'2026-11-01',to:'2026-11-10'});
 assert.deepEqual(normalizeFilter({from:'11/01/2026'}).from,'');
});

test('card versions list matching works once and count each version within the other filters',()=>{
 const cards=[work('code',{cardVariants:['ai-code']}),work('image',{cardVariants:['ai-image']}),
  work('both',{cardVariants:['ai-code','ai-image']}),work('neither'),work('other',{locale:'en',cardVariants:['ai-image']})];
 const filter=normalizeFilter({cardVariants:['ai-code','unknown','ai-code']});
 const listed=f=>cards.filter(w=>matches(w,f)).map(w=>w.id);
 assert.deepEqual(listed(filter),['code','both']);
 const combined=toggled(filter,'cardVariants','ai-image');
 assert.deepEqual(listed(combined),['code','image','both']);
 assert.equal(narrowedBy(combined),1);
 const chips=activeChips(combined);
 assert.deepEqual(chips.map(c=>c.text),['智能排版','模型生图']);
 assert.deepEqual(listed(withoutChip(combined,chips[0])),['image','both']);
 assert.deepEqual(Object.fromEntries(facetCounts(cards,filter,()=>({})).cardVariants),{'ai-code':2,'ai-image':2});
 assert.deepEqual(Object.fromEntries(facetCounts(cards,filter,()=>({}),'both').cardVariants),{'ai-code':1,'ai-image':1});
});

test('chosen values show as chips that each remove only themselves',()=>{
 const filter={...emptyFilter(),status:'check',sections:['methods','statistics'],agents:[NO_WRITER],models:['6.1 Terra'],from:'2026-11-01',to:'2026-11-10'};
 const chips=activeChips(filter,{sectionName:id=>({methods:'方法百科',statistics:'统计之美'})[id]});
 assert.deepEqual(chips.map(c=>c.text),['To check','方法百科','统计之美','No agent recorded','6.1 Terra','11-01 – 11-10']);
 assert.deepEqual(withoutChip(filter,chips[1]).sections,['statistics']);
 assert.equal(withoutChip(filter,chips[0]).status,'all');
 assert.deepEqual([withoutChip(filter,chips[5]).from,withoutChip(filter,chips[5]).to],['','']);
 assert.deepEqual(withoutChip(filter,chips[4]).models,[]);
 assert.deepEqual(toggled(toggled(emptyFilter(),'models','Auto'),'models','6.1 Terra').models,['Auto','6.1 Terra']);
 assert.deepEqual(toggled({...emptyFilter(),sections:['methods']},'sections','methods').sections,[]);
});

test('date ranges read briefly, and quick ranges end today',()=>{
 assert.equal(dateRangeText('2026-11-01','2026-11-10'),'11-01 – 11-10');
 assert.equal(dateRangeText('2026-11-01',''),'From 11-01');assert.equal(dateRangeText('','2026-11-10'),'Until 11-10');
 assert.equal(dateRangeText('2026-11-03','2026-11-03'),'11-03');
 const today=new Date('2026-11-12T10:00:00Z');
 assert.deepEqual(datePreset('7d',today),{from:'2026-11-06',to:'2026-11-12'});
 assert.deepEqual(datePreset('30d',today),{from:'2026-10-14',to:'2026-11-12'});
 assert.deepEqual(datePreset('month',today),{from:'2026-11-01',to:'2026-11-12'});
});

test('in a vault of several spaces, works can be narrowed to some spaces',()=>{
 const works=[{title:'a',space:'pets',section:'pets/cats',locale:'zh-CN'},{title:'b',space:'legis',section:'legis/cases',locale:'zh-CN'},{title:'c',space:'pets',section:'pets/dogs',locale:'zh-CN'}];
 const f={...emptyFilter(),spaces:['pets']};
 assert.deepEqual(works.filter(work=>matches(work,f,{})).map(work=>work.title),['a','c']);
 const counts=facetCounts(works,f,()=>({}));
 assert.equal(counts.spaces.get('pets'),2);assert.equal(counts.spaces.get('legis'),1,'a facet counts as if it were not chosen');
 assert.equal(narrowedBy(f),1);
 assert.deepEqual(activeChips(f,{spaceName:id=>id==='pets'?'萌宠':id}),[{facet:'spaces',value:'pets',text:'萌宠'}]);
 assert.deepEqual(withoutChip(f,{facet:'spaces',value:'pets'}).spaces,[]);
});

import {stageOf,STAGES} from '../src/works-filter.mjs';
test('topics and works share one list; the stage facet chooses topics, drafts or published works',()=>{
 const items=[{title:'t',kind:'topic',locale:'zh-CN'},{title:'d',version:3,publishedVersion:2,locale:'zh-CN'},{title:'n',version:1,publishedVersion:null,locale:'zh-CN'},{title:'p',version:2,publishedVersion:2,locale:'zh-CN'}];
 assert.deepEqual(items.map(stageOf),['topic','draft','draft','published']);
 const shown=f=>items.filter(item=>matches(item,f,{})).map(item=>item.title);
 assert.deepEqual(shown(emptyFilter()),['d','n','p'],'by default only works, as before');
 assert.deepEqual(shown({...emptyFilter(),stages:['topic','draft']}),['t','d','n']);
 assert.deepEqual(facetCounts(items,emptyFilter(),()=>({})).stages,{topic:1,draft:2,published:1});
 assert.equal(narrowedBy(emptyFilter()),0);assert.equal(narrowedBy({...emptyFilter(),stages:['topic']}),1);
 assert.deepEqual(activeChips({...emptyFilter(),stages:['topic']}).map(chip=>chip.text),['选题']);
 assert.deepEqual(normalizeFilter({}).stages,['draft','published'],'a filter kept by an earlier version shows works');
 assert.deepEqual(normalizeFilter({stages:['topic','nope']}).stages,['topic']);
 assert.deepEqual(STAGES,['topic','draft','published']);
});
