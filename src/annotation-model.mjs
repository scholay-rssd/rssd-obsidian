// The answer sheet of the annotation tab, apart from its drawing: what is still unanswered, what is sent, and
// how a saved sheet is read back. Pure, so the same rules run in tests. The Center checks every sheet again.

/** Every item of the sections shown for one work, in order. */
export const sheetItems=sections=>(sections||[]).flatMap(section=>section.items||[]);

const answered=(item,answer)=>{
 const value=answer?.value;
 if(item.type==='scale')return Number.isSafeInteger(value)&&value>=1&&value<=5;
 if(item.type==='check')return typeof value==='boolean';
 return typeof value==='string'&&(item.options||[]).some(option=>option.id===value);
};
/** The items that must be answered and are not yet, in order. */
export function missingAnswers(sections,answers){
 return sheetItems(sections).filter(item=>!item.optional&&!answered(item,answers?.[item.id]));
}
/** What is sent: each answered item's value, and its note where the item takes one and one was written. */
export function answerSheet(sections,answers){
 const out={};
 for(const item of sheetItems(sections)){
  const answer=answers?.[item.id];if(!answered(item,answer))continue;
  const note=item.note&&typeof answer.note==='string'?answer.note.trim().slice(0,500):'';
  out[item.id]=note?{value:answer.value,note}:{value:answer.value};
 }
 return out;
}
/** A sheet the Center returned, as the tab edits it; items the form no longer shows are dropped. */
export function sheetFromSaved(sections,saved){
 const out={};
 for(const item of sheetItems(sections)){const answer=saved?.[item.id];if(answered(item,answer))out[item.id]={value:answer.value,...(item.note&&answer.note?{note:String(answer.note)}:{})};}
 return out;
}
/** Where a draft sheet is kept on this device: one per work, language, revision and form version. */
export const draftKey=({origin,workspaceId,articleId,locale,revision,formVersion})=>'rssd-annotation-v1:'+JSON.stringify([origin,workspaceId,articleId,locale,revision,formVersion]);
/** Why the Center would not show the form, in the reader's words; null for anything unexpected. */
export function unavailableReason(error){
 if(error?.code==='not_published')return '这篇还没有已发布的版本。只有已发布的版本可以做数据标注。';
 if(error?.code==='not_annotatable')return '日程、历史和资源类记录不做数据标注。';
 if(error?.status===404&&error?.code!=='not_found')return '这个 Center 还不支持数据标注。';
 if(error?.code==='not_found')return 'Center 上找不到这篇作品。';
 return null;
}

// Which works still wait for this person's annotation, for the Works filter and the "next" button.
export const ANNOTATION_STATES=Object.freeze({todo:'待标注',done:'已标注'});
/**
 * What the plug-in keeps of one space, from the Center's form version and GET /annotations:
 * {formVersion, done: {"workId|locale": [revision]}}. A device is shown a person's row for a revision only when it
 * answered that revision as a person itself (its own row, or the others' beside it), so any person's row under the
 * current form means this device has answered. Answers a model gave through this device do not count.
 */
export function spaceAnnotationState(formVersion,rows){
 const done={};
 for(const row of Array.isArray(rows)?rows:[]){
  if(row?.annotatorKind!=='person'||row.formVersion!==formVersion||!row.workId||!Number.isSafeInteger(row.revision))continue;
  const list=done[row.workId+'|'+(row.locale||'zh-CN')]??=[];if(!list.includes(row.revision))list.push(row.revision);
 }
 return {formVersion,done};
}
/** The state with one more answered revision (a sheet just submitted). */
export function withAnnotated(state,{workId,locale='zh-CN',revision,formVersion}){
 if(!state||!workId||!Number.isSafeInteger(revision)||(formVersion!==undefined&&formVersion!==state.formVersion))return state;
 const key=workId+'|'+locale,list=state.done?.[key]||[];
 return {...state,done:{...state.done,[key]:list.includes(revision)?list:[...list,revision]}};
}
/**
 * Where one work stands: 'todo' (published, and this person has not answered the published revision), 'done', or ''
 * when it is not something to annotate here: never published, a calendar, history or resource record, not linked to
 * a Center work, or a space whose annotations are not read (`state` missing).
 */
export function annotationStatus(state,{workId,locale='zh-CN',publishedVersion,kind='news'}={}){
 const revision=Number(publishedVersion)||0;
 if(!state||!workId||revision<1||(kind||'news')!=='news')return '';
 return state.done?.[workId+'|'+locale]?.includes(revision)?'done':'todo';
}
/**
 * The work to annotate after `current`: the next 'todo' one in `works` (the order given), going round to the top;
 * null when no other waits. Each work is {key, annotation}.
 */
export function nextToAnnotate(works,current){
 const list=Array.isArray(works)?works:[],at=list.findIndex(work=>work.key===current);
 for(let i=1;i<=list.length;i++){const work=list[(Math.max(at,-1)+i)%list.length];if(work.annotation==='todo'&&work.key!==current)return work;}
 return null;
}
