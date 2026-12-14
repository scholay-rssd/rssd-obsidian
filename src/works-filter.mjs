// What the Works list shows, as one plain value, and the rules that apply it. Pure, so the filter panel, the
// filter button, the chips under the search box and the tests share one definition.
//
// A filter has independent facets. Within a facet several values may be chosen and any of them matches; an empty
// facet does not narrow the list. Across facets every one must match. A new facet is a field here, a rule in
// `matches`, a count in `facetCounts` and a chip in `activeChips`.
//
// The stage is the one facet that is never empty: it says which kinds of thing are listed at all (topics, drafts,
// published works), so a filter with no stage left goes back to the default, works only.

import {tagIdsOf,NOT_TAGGED} from './external-posts.mjs';

export const STATUSES=Object.freeze(['all','edited','check']);
export const LOCALES=Object.freeze(['zh-CN','en']);
/**
 * Where a work stands, from idea to website: a topic still to be written (the demand pool), a draft (never published,
 * or newer than the website), or published. Topics and works share one list; this facet chooses which are shown.
 */
export const STAGES=Object.freeze(['topic','draft','published']);
export const DEFAULT_STAGES=Object.freeze(['draft','published']);
export const STAGE_LABELS=Object.freeze({topic:'选题',draft:'草稿',published:'已发布'});
/** A work's stage from its draft and published versions; a topic is always 'topic'. */
export const stageOf=work=>work?.kind==='topic'?'topic':(Number(work?.publishedVersion)||0)>0&&(Number(work?.version)||0)<=(Number(work?.publishedVersion)||0)?'published':'draft';
export const STATUS_LABELS=Object.freeze({all:'全部',edited:'有改动',check:'待补全'});
/** What 待补全 means, for a tooltip. */
export const CHECK_HINT='缺作者或分类';
/** The kinds of work a list can be narrowed to; a topic counts by the kind it asks for, when it names one. */
export const WORK_TYPE_LABELS=Object.freeze({article:'文章',note:'笔记'});
/** Where a topic stands in the pool. This facet narrows topics only: works are listed whatever is chosen. */
export const TOPIC_STATE_LABELS=Object.freeze({new:'还没存到 Center',queued:'待认领',claimed:'写作中',blocked:'受阻'});
/** Date ranges that move with today, kept by name so that "the last 7 days" is still that tomorrow. */
export const DATE_RANGES=Object.freeze({'7d':'最近 7 天','30d':'最近 30 天',month:'本月'});
/** How the list is ordered. */
export const SORTS=Object.freeze({newest:'最新在前',oldest:'最早在前',title:'按标题'});
/** Whether a published work still waits for this person's annotation (annotation-model.mjs annotationStatus). */
export const ANNOTATION_LABELS=Object.freeze({todo:'待标注',done:'已标注'});
export const CARD_VARIANTS=Object.freeze({'ai-image':'模型生图','ai-code':'智能排版'});
/** The external-post tags a work carries (its `postTags`, see external-posts.mjs) are filtered by tag ID; this one is
 * "none". `postTags` lists works that carry any of the chosen tags; `withoutTags` leaves out works that carry any of
 * its tags (so "published, and 文章已发 not on it yet" can be listed). A tag is in one of the two at most. */
export {NOT_TAGGED};
/** The agent or model value for a work whose writer the Center has no record of (or that is not read yet). */
export const NO_WRITER='';
const DATE=/^\d{4}-\d{2}-\d{2}$/;

export function emptyFilter(locale='zh-CN'){return {stages:[...DEFAULT_STAGES],status:'all',locale,types:[],topicStates:[],postTags:[],withoutTags:[],cardVariants:[],annotation:[],spaces:[],sections:[],agents:[],models:[],machines:[],range:'',from:'',to:''};}

/** A filter read back from storage or built by the panel: anything unknown or malformed falls back to "all".
 * A named date range takes the place of fixed dates; `withDates` turns it into dates for the day it is read. */
export function normalizeFilter(value){
 const base=emptyFilter(),v=value&&typeof value==='object'?value:{};
 const list=items=>Array.isArray(items)?[...new Set(items.filter(item=>typeof item==='string'))]:[];
 const range=Object.hasOwn(DATE_RANGES,v.range)?v.range:'';
 let from=!range&&DATE.test(v.from)?v.from:'',to=!range&&DATE.test(v.to)?v.to:'';
 if(from&&to&&from>to)[from,to]=[to,from];
 // A filter kept by an earlier version has no stages, and one with none left lists nothing sensible: both show works.
 const chosen=STAGES.filter(id=>Array.isArray(v.stages)&&v.stages.includes(id)),stages=chosen.length?chosen:[...DEFAULT_STAGES];
 return {stages,status:STATUSES.includes(v.status)?v.status:base.status,locale:LOCALES.includes(v.locale)?v.locale:base.locale,
  types:list(v.types).filter(id=>Object.hasOwn(WORK_TYPE_LABELS,id)),topicStates:list(v.topicStates).filter(id=>Object.hasOwn(TOPIC_STATE_LABELS,id)),
  postTags:list(v.postTags).filter(Boolean),withoutTags:list(v.withoutTags).filter(id=>id&&id!==NOT_TAGGED&&!list(v.postTags).includes(id)),cardVariants:list(v.cardVariants).filter(id=>Object.hasOwn(CARD_VARIANTS,id)),annotation:list(v.annotation).filter(id=>Object.hasOwn(ANNOTATION_LABELS,id)),
  spaces:list(v.spaces),sections:list(v.sections),agents:list(v.agents),models:list(v.models),machines:list(v.machines),range,from,to};
}
/** The filter with a named date range turned into the dates it means today; `matches` and `facetCounts` take this. */
export function withDates(filter,today=new Date()){return filter.range?{...filter,...datePreset(filter.range,today)}:filter;}

const localeOf=work=>work.locale==='en'?'en':'zh-CN';
const dayOf=work=>String(work.date??'').slice(0,10);
/** A work's agent or model for filtering, or NO_WRITER when there is none or it is not known yet. */
const agentOf=writer=>typeof writer?.agent==='string'&&writer.agent?writer.agent:NO_WRITER;
const modelOf=writer=>typeof writer?.model==='string'&&writer.model?writer.model:NO_WRITER;
const machineOf=writer=>typeof writer?.machine==='string'&&writer.machine?writer.machine:NO_WRITER;
const typeOf=work=>work.kind==='topic'?String(work.topicType||''):String(work.type||'');
const topicStateOf=work=>Object.hasOwn(TOPIC_STATE_LABELS,work.topicState)?work.topicState:'';
const statusMatches=(status,work,state)=>status==='all'||
 status==='edited'&&['edited','saving','conflict'].includes(state)||
 status==='check'&&(!String(work.author??'').trim()||!String(work.category??'').trim());

/**
 * Whether one work is listed. `state` is its local sync state, `writer` its {agent, model, machine} (null or undefined
 * when unknown), `query` the search text, looked for in the title, summary, author and category. `skip` names a
 * facet to leave out, for counting that facet's options. A named date range is resolved first, with `withDates`.
 */
export function matches(work,filter,{state,writer,query=''}={},skip=''){
 const q=String(query).trim().toLowerCase();
 if(q&&![work.title,work.summary,work.kind==='topic'?'':work.author,work.kind==='topic'?'':work.category].some(text=>String(text??'').toLowerCase().includes(q)))return false;
 if(skip!=='stages'&&filter.stages.length&&!filter.stages.includes(stageOf(work)))return false;
 if(skip!=='types'&&filter.types?.length&&!filter.types.includes(typeOf(work)))return false;
 if(skip!=='topicStates'&&filter.topicStates?.length&&work.kind==='topic'&&!filter.topicStates.includes(topicStateOf(work)))return false;
 if(skip!=='locale'&&localeOf(work)!==filter.locale)return false;
 if(skip!=='status'&&!statusMatches(filter.status,work,state))return false;
 if(skip!=='postTags'&&filter.postTags.length&&!tagIdsOf(work.postTags).some(id=>filter.postTags.includes(id)))return false;
 if(filter.withoutTags?.length&&Object.keys(work.postTags||{}).some(id=>filter.withoutTags.includes(id)))return false;
 if(skip!=='cardVariants'&&filter.cardVariants.length&&!work.cardVariants?.some(id=>filter.cardVariants.includes(id)))return false;
 if(skip!=='annotation'&&filter.annotation?.length&&!filter.annotation.includes(work.annotation||''))return false;
 // A vault of several spaces: `space` is the work's space, and `section` is unique across spaces.
 if(skip!=='spaces'&&filter.spaces.length&&!filter.spaces.includes(work.space||''))return false;
 if(skip!=='sections'&&filter.sections.length&&!filter.sections.includes(work.section||''))return false;
 if(skip!=='agents'&&filter.agents.length&&!filter.agents.includes(agentOf(writer)))return false;
 if(skip!=='models'&&filter.models.length&&!filter.models.includes(modelOf(writer)))return false;
 if(skip!=='machines'&&filter.machines.length&&!filter.machines.includes(machineOf(writer)))return false;
 if(skip!=='dates'&&(filter.from||filter.to)){
  const day=dayOf(work);
  if(!DATE.test(day)||filter.from&&day<filter.from||filter.to&&day>filter.to)return false;
 }
 return true;
}

/**
 * How many works each option would list, counted the usual faceted way: every other facet applies, this one does
 * not (a space is counted without the chosen sections as well). `context(work)` returns {state, writer}. Sections, agents, models and machines come back as Maps of value → count.
 */
export function facetCounts(works,filter,context,query=''){
 const counts={stages:{topic:0,draft:0,published:0},types:new Map(),topicStates:new Map(),status:{all:0,edited:0,check:0},locale:{'zh-CN':0,en:0},postTags:new Map(),cardVariants:new Map(),annotation:new Map(),spaces:new Map(),sections:new Map(),agents:new Map(),models:new Map(),machines:new Map(),dates:0};
 const add=(map,key)=>map.set(key,(map.get(key)||0)+1);
 // A section belongs to one space, so a chosen section would count every other space as empty: spaces are counted
 // without the sections.
 const apart={...filter,sections:[]};
 for(const work of works){
  const c={...context(work),query};
  if(matches(work,filter,c,'stages'))counts.stages[stageOf(work)]++;
  if(matches(work,filter,c,'types')&&typeOf(work))add(counts.types,typeOf(work));
  if(work.kind==='topic'&&matches(work,filter,c,'topicStates')&&topicStateOf(work))add(counts.topicStates,topicStateOf(work));
  if(matches(work,filter,c,'status'))for(const status of STATUSES)if(statusMatches(status,work,c.state))counts.status[status]++;
  if(matches(work,filter,c,'locale'))counts.locale[localeOf(work)]++;
  if(matches(work,filter,c,'postTags'))for(const id of tagIdsOf(work.postTags))add(counts.postTags,id);
  if(matches(work,filter,c,'cardVariants'))for(const id of work.cardVariants||[])add(counts.cardVariants,id);
  if(work.annotation&&matches(work,filter,c,'annotation'))add(counts.annotation,work.annotation);
  if(matches(work,apart,c,'spaces'))add(counts.spaces,work.space||'');
  if(matches(work,filter,c,'sections'))add(counts.sections,work.section||'');
  if(matches(work,filter,c,'agents'))add(counts.agents,agentOf(c.writer));
  if(matches(work,filter,c,'models'))add(counts.models,modelOf(c.writer));
  if(matches(work,filter,c,'machines'))add(counts.machines,machineOf(c.writer));
  if(matches(work,filter,c))counts.dates++;
 }
 return counts;
}

/** How many facets narrow the list (the language is a choice of list, not a narrowing). */
export const narrowedBy=filter=>(filter.stages.length!==DEFAULT_STAGES.length||filter.stages.some(id=>!DEFAULT_STAGES.includes(id)))+(filter.status!=='all')+((filter.types?.length||0)>0)+((filter.topicStates?.length||0)>0)+(filter.postTags.length>0)+((filter.withoutTags?.length||0)>0)+(filter.cardVariants.length>0)+((filter.annotation?.length||0)>0)+(filter.spaces.length>0)+(filter.sections.length>0)+(filter.agents.length>0)+(filter.models.length>0)+(filter.machines.length>0)+(!!(filter.range||filter.from||filter.to));

/**
 * One removable chip per chosen value, in the panel's order. `sectionName(id)` names a section, `spaceName(id)` a
 * space, `tagName(id)` an external-post tag.
 */
export function activeChips(filter,{sectionName=id=>id,spaceName=id=>id,tagName=id=>id}={}){
 const chips=[];
 if(narrowedBy({...emptyFilter(),stages:filter.stages}))for(const id of filter.stages)chips.push({facet:'stages',value:id,text:STAGE_LABELS[id]});
 if(filter.status!=='all')chips.push({facet:'status',value:filter.status,text:STATUS_LABELS[filter.status]});
 for(const id of filter.types||[])chips.push({facet:'types',value:id,text:WORK_TYPE_LABELS[id]});
 for(const id of filter.topicStates||[])chips.push({facet:'topicStates',value:id,text:'选题 · '+TOPIC_STATE_LABELS[id]});
 for(const id of filter.postTags)chips.push({facet:'postTags',value:id,text:id===NOT_TAGGED?'没有外发标记':tagName(id)||id});
 for(const id of filter.withoutTags||[])chips.push({facet:'withoutTags',value:id,text:'没挂 '+(tagName(id)||id)});
 for(const id of filter.cardVariants)chips.push({facet:'cardVariants',value:id,text:CARD_VARIANTS[id]});
 for(const id of filter.annotation||[])chips.push({facet:'annotation',value:id,text:ANNOTATION_LABELS[id]});
 for(const id of filter.spaces)chips.push({facet:'spaces',value:id,text:spaceName(id)||id});
 for(const id of filter.sections)chips.push({facet:'sections',value:id,text:sectionName(id)||'没有栏目'});
 for(const agent of filter.agents)chips.push({facet:'agents',value:agent,text:agent||'没有记录 Agent'});
 for(const model of filter.models)chips.push({facet:'models',value:model,text:model||'没有记录模型'});
 for(const machine of filter.machines)chips.push({facet:'machines',value:machine,text:machine||'没有记录机器'});
 if(filter.range)chips.push({facet:'dates',value:'',text:DATE_RANGES[filter.range]});
 else if(filter.from||filter.to)chips.push({facet:'dates',value:'',text:dateRangeText(filter.from,filter.to)});
 return chips;
}
/** The filter without one chip's value. Removing the last stage goes back to the default, works only. */
export function withoutChip(filter,{facet,value}){
 const next=normalizeFilter(filter);
 if(facet==='status')next.status='all';
 else if(facet==='dates'){next.range='';next.from='';next.to='';}
 else if(facet==='stages'){const left=next.stages.filter(item=>item!==value);next.stages=left.length?left:[...DEFAULT_STAGES];}
 else if(['types','topicStates','postTags','withoutTags','cardVariants','annotation','spaces','sections','agents','models','machines'].includes(facet))next[facet]=next[facet].filter(item=>item!==value);
 return next;
}
/** The filter with one value of a multi-choice facet turned on or off. The last stage left stays on. */
export function toggled(filter,facet,value){
 const next=normalizeFilter(filter),list=next[facet];
 next[facet]=list.includes(value)?list.filter(item=>item!==value):[...list,value];
 if(facet==='stages'&&!next.stages.length)next.stages=list;
 // A tag is asked for or left out, not both: the side just chosen wins.
 if(facet==='withoutTags')next.postTags=next.postTags.filter(item=>item!==value);
 return normalizeFilter(next);
}
/** The filter with fixed dates (which replace a named range) or with a named range (which replaces fixed dates). */
export function withDateChoice(filter,{range='',from='',to=''}){return normalizeFilter({...filter,range,from:range?'':from,to:range?'':to});}
/**
 * The space the works list is in. The list is in one space or in all of them, chosen with the switcher above
 * the list and not in the filter panel: '' for all spaces, a space's id for one, and null when a filter kept
 * by an earlier version names several.
 */
export const spaceChoice=filter=>!filter.spaces.length?'':filter.spaces.length===1?filter.spaces[0]:null;
/** The filter moved to one space ('' for all of them). Everything else stays; withinSpaces then drops the sections left behind. */
export const withSpace=(filter,space)=>normalizeFilter({...filter,spaces:space?[space]:[]});
/** How many facets narrow the list within the chosen space: the space itself is where the list is, not a filter. */
export const narrowedWithin=filter=>narrowedBy(filter)-(filter.spaces.length>0);
/** A filter with nothing narrowed, in the same language and the same space. */
export const clearedWithin=filter=>({...emptyFilter(filter.locale),spaces:[...filter.spaces]});
/** A section of a space that is not chosen can match nothing, so it is dropped: with spaces chosen, the sections of
 * the others; and the sections of a space just taken out (`before` is the filter as it was). `spaceOfSection(id)`
 * names a section's space, or nothing when it is not known. */
export function withinSpaces(filter,spaceOfSection=()=>'',before=null){
 const left=(before?.spaces||[]).filter(space=>!filter.spaces.includes(space));
 if(!filter.spaces.length&&!left.length)return filter;
 return {...filter,sections:filter.sections.filter(id=>{const space=spaceOfSection(id);return !space||(filter.spaces.length?filter.spaces.includes(space):!left.includes(space));})};
}
/** The works in the chosen order; every order falls back to the newest first, then the title. */
export function sorted(works,sort='newest'){
 const date=(a,b)=>String(b.date??'').localeCompare(String(a.date??'')),title=(a,b)=>String(a.title??'').localeCompare(String(b.title??''),'zh-Hans-CN');
 const by=sort==='oldest'?(a,b)=>!a.date-!b.date||date(b,a)||title(a,b):sort==='title'?(a,b)=>title(a,b)||date(a,b):(a,b)=>date(a,b)||title(a,b);
 return [...works].sort(by);
}

const short=day=>day.slice(5);
export function dateRangeText(from,to){
 if(from&&to)return from===to?short(from):short(from)+' – '+short(to);
 return from?short(from)+' 起':to?'至 '+short(to):'不限日期';
}
const two=n=>String(n).padStart(2,'0'),iso=date=>date.getFullYear()+'-'+two(date.getMonth()+1)+'-'+two(date.getDate());
/** Quick date ranges ending today, by this device's calendar (a work's date is the day its writer saw): the last 7
 * or 30 days, or this month. */
export function datePreset(id,today=new Date()){
 const day=new Date(today.getFullYear(),today.getMonth(),today.getDate());
 const back=days=>{const start=new Date(day);start.setDate(start.getDate()-(days-1));return {from:iso(start),to:iso(day)};};
 if(id==='7d')return back(7);
 if(id==='30d')return back(30);
 if(id==='month')return {from:iso(new Date(day.getFullYear(),day.getMonth(),1)),to:iso(day)};
 return {from:'',to:''};
}
