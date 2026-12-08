// External posts, the plug-in's side (see docs/external-posts.md in RSSD): when a writer copies a work as a formatted
// article or exports its cards, or says it was posted on a WeChat official account or Xiaohongshu, a record goes to
// the Center. Records wait in a small queue in the settings until the Center has them, so a copy made offline is
// still recorded. The record's shape and the rule that folds records into "where has this work gone" are the shared
// contract; this file adds what only the plug-in needs. Pure, so it is tested without Obsidian.
import {EXTERNAL_POSTS_CAPABILITY,EXTERNAL_POST_DESTINATIONS,externalPostRequest,latestExternalPosts,externalPostsOf,postedBehind} from '../../contracts/external-posts.mjs';
import {baselineBucket} from './settings-log.mjs';

export {EXTERNAL_POSTS_CAPABILITY,EXTERNAL_POST_DESTINATIONS,latestExternalPosts,postedBehind};
export const DESTINATION_LABELS=Object.freeze({'wechat-official-account':'公众号',xiaohongshu:'小红书'});
/** The destination an output goes to: the formatted article to a WeChat official account, cards to Xiaohongshu. */
export const OUTPUT_DESTINATION=Object.freeze({article:'wechat-official-account',cards:'xiaohongshu'});
/** The Works filter's value for a work that has gone nowhere. */
export const NOT_POSTED='none';
/** Records kept while the Center cannot take them; past this the oldest go first. */
export const QUEUE_LIMIT=200;

const label=destination=>DESTINATION_LABELS[destination]||destination;
const day=at=>String(at||'').slice(5,10).replace('-','/');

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
 * 401 (the key may be renewed); a record the Center refuses outright is dropped and reported. Returns
 * {sent: [record], dropped: [{request, error}], waiting: count}. The queue in `settings` is updated in place.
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

/** Where one edition has gone, from the per-space states the plug-in keeps: {destination: {posted, used}}. */
export function postsOf(stateBySpace,{space,workId,locale='zh-CN'}={}){return workId?externalPostsOf(stateBySpace?.[space],{workId,locale}):{};}
/** The destinations a work was posted to, for the Works filter; [NOT_POSTED] when none. */
export function postedTo(destinations){const posted=Object.keys(destinations||{}).filter(id=>destinations[id]?.posted);return posted.length?posted:[NOT_POSTED];}

/** One mark per destination the work was posted to, for its card; an older version than the note's is called out. */
export function postMarks(destinations,revision){
 const marks=[];
 for(const id of EXTERNAL_POST_DESTINATIONS){
  const posted=destinations?.[id]?.posted;if(!posted)continue;
  const behind=postedBehind(posted,revision),who=posted.actorName||'所有者';
  marks.push({destination:id,text:label(id)+(behind?' 旧版':''),tone:behind?'warning':'',
   title:'已由 '+who+' 于 '+day(posted.at)+' 发到'+label(id)+(posted.account?'（'+posted.account+'）':'')+'，第 '+posted.revision+' 版'+(behind?'；当前是第 '+revision+' 版':'')});
 }
 return marks;
}

/** What to say before a work goes out again to a destination it was already posted to; null when it was not. */
export function postReminder(destinations,destination,revision){
 const posted=destinations?.[destination]?.posted;if(!posted)return null;
 return '这篇已由 '+(posted.actorName||'所有者')+' 于 '+day(posted.at)+' 发到'+label(destination)+'（第 '+posted.revision+' 版'+(postedBehind(posted,revision)?'，当前是第 '+revision+' 版':'')+'）。';
}

/** Every record of one edition, newest first, as lines for the details panel. Withdrawn marks are flagged. */
export function postHistory(rows,{workId,locale='zh-CN'}={}){
 const mine=(Array.isArray(rows)?rows:[]).filter(row=>row?.workId===workId&&(row.locale||'zh-CN')===locale);
 const withdrawn=new Set(mine.filter(row=>row.kind==='withdrawn').map(row=>row.withdraws));
 const kinds={copied:'复制了排版',exported:'导出了卡片',marked:'已发布',withdrawn:'撤销了标记'};
 return mine.slice().sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt))||String(b.id).localeCompare(String(a.id))).map(row=>({
  id:row.id,kind:row.kind,destination:row.destination,withdrawn:withdrawn.has(row.id),url:row.url||'',
  text:day(row.createdAt)+' · '+label(row.destination)+' · '+(kinds[row.kind]||row.kind)+' · v'+row.revision+' · '+(row.actorName||(String(row.actor||'').startsWith('user:')?'所有者':'未知设备'))+(row.account?' · '+row.account:''),
 }));
}
