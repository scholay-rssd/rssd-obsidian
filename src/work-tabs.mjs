// One tab per work. A work has four forms: the note being edited, the note in reading mode (the proofreading
// view), the formatted article and the cards. The first two are the note's own tab; the last two are the plug-in's
// output tabs, which follow the work in front. The tab bar shows a work once: an output tab is folded away until
// it is in front, and then it takes the place of its work's note tab, whose header is folded instead. Pure, so the
// rule is tested without Obsidian; main.js applies it to the tab headers.

export const OUTPUT_TYPES=Object.freeze({'rssd-article':'article','rssd-cards':'cards'});
/** The forms a work is shown in, in the order of the switch in the tab's header. */
export const WORK_FORMS=Object.freeze([
 {id:'edit',label:'编辑',hint:'编辑：改稿'},
 {id:'proof',label:'校对',hint:'校对：按读者看到的排版通读'},
 {id:'article',label:'文章',hint:'文章：公众号图文的样子'},
 {id:'cards',label:'卡片',hint:'卡片：小红书图文卡片'},
]);
/** The form a tab shows: by its view type, and for a note by its mode ('source' or 'preview'). '' for other tabs. */
export const formOf=({type,mode}={})=>OUTPUT_TYPES[type]||(type==='markdown'?(mode==='preview'?'proof':'edit'):'');
/** The view type and note mode that show a form. */
export const formTarget=form=>form==='article'||form==='cards'?{type:'rssd-'+form}:{type:'markdown',mode:form==='proof'?'preview':'source'};

/**
 * Which tab headers of one tab bar are folded away, and where the others sit. `tabs` is the bar in order, each
 * {type, work, current}: the view type, the path of the work it shows (when it shows one) and whether it is the tab
 * in front. Returns {folded: [index], order: [number]|null}; `order` is given only when a tab takes another's place.
 *
 * An output tab behind another is folded. One in front stays, and the note tab of the same work in this bar is
 * folded so the work is listed once, in the note's place. An output tab in front with no such note keeps its own.
 */
export function tabPlan(tabs){
 const list=Array.isArray(tabs)?tabs:[],folded=[],order=list.map((_,index)=>index*2);let moved=false;
 list.forEach((tab,index)=>{
  if(!OUTPUT_TYPES[tab?.type])return;
  if(!tab.current){folded.push(index);return;}
  const note=tab.work?list.findIndex(other=>other?.type==='markdown'&&other.work===tab.work):-1;
  if(note<0)return;
  folded.push(note);order[index]=order[note]+1;moved=true;
 });
 return {folded:folded.sort((a,b)=>a-b),order:moved?order:null};
}
