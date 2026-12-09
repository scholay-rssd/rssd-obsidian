// External posts, the plug-in's side (see docs/external-posts.md in RSSD). Two things go to the Center:
//
// - On its own, a record each time a writer copies a work as a formatted article or exports its cards.
// - Tags a person puts on a work or takes off ("文章已发", "贴图待发"…), picked from the organization's shared list.
//   A tag's text means what it says; the plug-in never reads anything into it. A tag has an icon and a colour a
//   person chose for it; without an icon of its own it shows its platform's mark.
//
// Records wait in a small queue in the settings until the Center has them, so a copy made offline is still recorded
// and a tag put on offline shows at once. The record shape and the rule that folds records into "the tags this work
// carries" are the shared contract; this file adds what only the plug-in needs. Pure, so it is tested without Obsidian.
import {EXTERNAL_POSTS_CAPABILITY,POST_PLATFORMS,POST_TAG_ICONS,POST_TAG_COLORS,POST_TAG_STYLE_CAPABILITY,externalPostRequest,currentPostTags,postTag,postTagIcon,postTagColor,postTagStyle,postTagGroups,taggedBehind} from '../../contracts/external-posts.mjs';
import {BRAND_ICON_PATHS} from '../../contracts/post-tag-icons.mjs';
import {baselineBucket} from './settings-log.mjs';

export {EXTERNAL_POSTS_CAPABILITY,POST_PLATFORMS,POST_TAG_ICONS,POST_TAG_COLORS,POST_TAG_STYLE_CAPABILITY,currentPostTags,postTag,postTagStyle,postTagGroups,taggedBehind};
/** The destination an output goes to: the formatted article to a WeChat official account, cards to Xiaohongshu. */
export const OUTPUT_DESTINATION=Object.freeze({article:'wechat-official-account',cards:'xiaohongshu'});
const OUTPUT_LABELS=Object.freeze({copied:'复制了排版',exported:'导出了卡片'});
/** The Works filter's value for a work that carries no tag. */
export const NOT_TAGGED='none';
/** Records kept while the Center cannot take them; past this the oldest go first. */
export const QUEUE_LIMIT=200;

const day=at=>String(at||'').slice(5,10).replace('-','/');
const who=entry=>entry?.actorName||(String(entry?.actor||'').startsWith('user:')?'所有者':entry?.pending?'这台设备':'已删除的设备');
const platformLabel=id=>POST_PLATFORMS[id]?.label||'';

/** The icon a tag is drawn with, an id of POST_TAG_ICONS: its own, else its platform's mark, else a plain tag. */
export const tagIcon=tag=>postTagIcon(tag);
/** The hex of a tag's colour, '' when it has none. */
export const tagColor=tag=>postTagColor(tag);
/** The SVG path of a brand icon (24 by 24, filled), or '' when the id is a Lucide name. */
export const brandPath=id=>BRAND_ICON_PATHS[id]||'';
/** A Lucide name for places that take nothing else (a menu item): the icon itself, or the platform's for a brand mark. */
export const tagMenuIcon=tag=>{const id=postTagIcon(tag);return brandPath(id)?POST_PLATFORMS[tag?.platform]?.icon||'tag':id;};
/** The picker's icons in two runs, social platforms first: [{title, icons: [{id, label}]}]. */
export const iconChoices=()=>[{title:'社交平台',icons:POST_TAG_ICONS.filter(icon=>icon.brand)},{title:'通用',icons:POST_TAG_ICONS.filter(icon=>!icon.brand)}];
/** A tag's full name: platform, group (when it says more than the platform) and text. A tag no longer listed says so. */
export function tagName(tag){
 if(!tag)return '已删除的标记';
 const platform=platformLabel(tag.platform);
 return [platform,tag.group&&tag.group!==platform?tag.group:'',tag.text].filter(Boolean).join(' · ');
}

/**
 * Which Center edition a note is, for a record: {workspaceId, workId, locale, revision}, or null when the note is
 * not linked to a Center work yet (never saved) or has no Center version. The revision is the one the note was
 * last synced at, so it names an edition the Center has even while the note has unsaved edits.
 */
export function postTarget(settings,{space,properties}){
 const id=String(properties?.['rssd-id']||''),locale=properties?.['rssd-locale']==='en'?'en':'zh-CN',revision=properties?.['rssd-version'];
 const workId=id&&space?baselineBucket(settings,space,locale)?.[id]?.workId:null;
 if(!workId||!Number.isSafeInteger(revision)||revision<1)return null;
 return {workspaceId:space,workId,locale,revision};
}

/** JSON with object keys in order, so one manifest always gives one hash. */
function canonical(value){
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value).sort().filter(key=>value[key]!==undefined).map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}';
 return JSON.stringify(value??null);
}
/** The SHA-256 of an output manifest, as 64 lowercase hex digits. */
export async function manifestHash(manifest,subtle=globalThis.crypto?.subtle){
 const digest=await subtle.digest('SHA-256',new TextEncoder().encode(canonical(manifest)));
 return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}

/**
 * Put a record in the queue. Throws when the contract refuses it, so a mistake shows at once instead of failing
 * later at the Center. A record already queued under the same key is not added twice. Returns the request.
 */
export function queuePost(settings,value,{now=()=>new Date().toISOString()}={}){
 const request=externalPostRequest(value),queue=Array.isArray(settings.externalPostQueue)?settings.externalPostQueue:[];
 if(!queue.some(item=>item.request?.requestKey===request.requestKey))queue.push({request,at:now()});
 settings.externalPostQueue=queue.slice(-QUEUE_LIMIT);
 return request;
}

/** Whether a Center answer means the record will never be taken, so retrying is pointless. */
const refused=error=>Number.isInteger(error?.status)&&error.status>=400&&error.status<500&&![401,408,429].includes(error.status);

/**
 * Send what is queued. `send(request)` posts one record; `supported(workspaceId)` says whether that space's Center
 * keeps external posts. A record waits while its Center does not, while the Center cannot be reached, and after a
 * 401 (the key may be renewed); a record the Center refuses outright (a retired tag, say) is dropped and reported.
 * Returns {sent: [record], dropped: [{request, error}], waiting: count}. The queue in `settings` is updated in place.
 */
export async function sendQueued(settings,{send,supported}){
 const queue=Array.isArray(settings.externalPostQueue)?settings.externalPostQueue:[];
 const sent=[],dropped=[],keep=[],support=new Map();
 const ok=async space=>{if(!support.has(space))support.set(space,Promise.resolve().then(()=>supported(space)).catch(()=>false));return support.get(space);};
 for(const item of queue){
  const request=item?.request;if(!request){continue;}
  if(!await ok(request.workspaceId)){keep.push(item);continue;}
  try{sent.push(await send(request));}
  catch(error){if(refused(error))dropped.push({request,error:String(error?.message||error)});else keep.push(item);}
 }
 settings.externalPostQueue=keep;
 return {sent,dropped,waiting:keep.length};
}

/**
 * What the plug-in keeps of one space, from the Center's tag list and records: {tags: [tag], current} where
 * `current` is currentPostTags of the records. Rows the contract does not read are left out.
 */
export const spacePostState=(tagRows,recordRows)=>({tags:(Array.isArray(tagRows)?tagRows:[]).map(postTag).filter(Boolean),current:currentPostTags(recordRows)});
/** One space's tags by ID, retired ones included (a work may still carry them). */
export const tagsById=(stateBySpace,space)=>Object.fromEntries((stateBySpace?.[space]?.tags||[]).map(tag=>[tag.id,tag]));

/**
 * The tags one edition carries: {tagId: {id, revision, at, actor, actorName, url?, pending?}}. The Center's state,
 * with tags put on or taken off here and not sent yet applied in queue order (marked `pending`), so a change shows at
 * once even offline.
 */
export function editionTags(stateBySpace,queue,{space,workId,locale='zh-CN'}={}){
 if(!workId)return {};
 const out={...(stateBySpace?.[space]?.current?.[workId+'|'+locale]||{})};
 for(const item of Array.isArray(queue)?queue:[]){
  const r=item?.request;
  if(!r||r.workspaceId!==space||r.workId!==workId||r.locale!==locale||!r.tagId)continue;
  if(r.kind==='untagged')delete out[r.tagId];
  else if(r.kind==='tagged')out[r.tagId]={id:'',revision:r.revision,at:item.at||'',actor:'',actorName:'',pending:true,...(r.url?{url:r.url}:{})};
 }
 return out;
}

/** The tag IDs a work carries, for the Works filter; [NOT_TAGGED] when none. */
export const tagIdsOf=tags=>{const ids=Object.keys(tags||{});return ids.length?ids:[NOT_TAGGED];};

/**
 * A work's tags as card chips, in the list's order (by group): [{tagId, text, icon, color, tone, title}]. `text` is
 * the tag's own words; `icon` and `color` are the ones chosen for the tag. A tag put on an older version than `revision` is called out.
 */
export function tagChips(tags,byId,revision){
 const order=postTagGroups(Object.values(byId||{}),{all:true}).flatMap(group=>group.tags.map(tag=>tag.id));
 const rank=id=>{const i=order.indexOf(id);return i<0?order.length:i;},ids=Object.keys(tags||{}).sort((a,b)=>rank(a)-rank(b));
 return ids.map(id=>{
  const entry=tags[id],tag=byId?.[id],behind=taggedBehind(entry,revision);
  return {tagId:id,text:(tag?.text||'已删除的标记')+(behind?' 旧版':''),icon:tagIcon(tag),color:tagColor(tag),tone:behind?'warning':'',
   title:tagName(tag)+'：'+(entry.pending?'刚挂上，还没发到 Center':who(entry)+' 于 '+day(entry.at)+' 挂上')+'，第 '+entry.revision+' 版'+(behind?'；当前是第 '+revision+' 版':'')};
 });
}

/**
 * What to say before a work goes out again: the tags it carries that name `platform`, or null when none. Never a
 * judgement on the tags' words; it only repeats them.
 */
export function tagReminder(tags,byId,platform){
 const names=Object.entries(tags||{}).filter(([id])=>byId?.[id]?.platform===platform).map(([id,entry])=>tagName(byId[id])+'（'+(entry.pending?'这台设备':who(entry))+(entry.at?' '+day(entry.at):'')+'）');
 return names.length?'这篇已挂着：'+names.join('、')+'。':null;
}

/**
 * The changes that take an edition from the tags it carries to the ones chosen in the picker:
 * {add: [tagId], remove: [tagId]}. A retired tag can be kept or taken off but not newly put on.
 */
export function tagChanges(current,chosen,byId={}){
 const now=new Set(Object.keys(current||{})),want=new Set(chosen||[]);
 return {add:[...want].filter(id=>!now.has(id)&&byId[id]&&!byId[id].retiredAt),remove:[...now].filter(id=>!want.has(id))};
}

/**
 * The tags an edition is to carry after a change made to several works at once: the ones it carries, with `add` put
 * on and `remove` taken off. What that changes for this edition is then `tagChanges` of the two.
 */
export function batchChosen(current,{add=[],remove=[]}={}){
 const chosen=new Set(Object.keys(current||{}));
 for(const id of add)chosen.add(id);
 for(const id of remove)chosen.delete(id);
 return [...chosen];
}
/**
 * The swaps a work's menu offers: for each tag the edition carries, the other in-use tags of the same group that it
 * does not carry, as [{from, to}] of tags. Only the group joins two tags; their words are not read.
 */
export function tagSwaps(current,byId={}){
 const carried=Object.keys(current||{}).map(id=>byId[id]).filter(tag=>tag&&tag.group),out=[];
 for(const from of carried)for(const to of Object.values(byId))if(to.group===from.group&&!to.retiredAt&&!current[to.id])out.push({from,to});
 return out;
}

/** Every record of one edition, newest first, as lines for the details panel: {id, kind, url, text}. */
export function postHistory(rows,{workId,locale='zh-CN'}={},byId={}){
 const mine=(Array.isArray(rows)?rows:[]).filter(row=>row?.workId===workId&&(row.locale||'zh-CN')===locale);
 return mine.slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))||String(b.id).localeCompare(String(a.id))).map(row=>{
  const what=row.kind==='tagged'?'挂上 '+tagName(byId[row.tagId]):row.kind==='untagged'?'去掉 '+tagName(byId[row.tagId]):(OUTPUT_LABELS[row.kind]||row.kind)+' · '+(platformLabel(row.destination)||row.destination);
  return {id:row.id,kind:row.kind,url:row.url||'',text:day(row.createdAt)+' · '+what+' · v'+row.revision+' · '+who(row)};
 });
}
