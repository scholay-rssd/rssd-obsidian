// The forms a work is shown in. The note is where it is edited; 文章 is the same text as readers get it, and takes
// the place of the note's reading mode for reading and proofreading; 卡片 is the card set. All three carry the same switch at the
// start of their header, and the tab bar shows the work once: an output tab is folded away until it is in front,
// and then it takes the place of its work's note tab, whose header is folded instead. Pure, so it is tested without Obsidian; main.js
// draws the switch.

/** The forms, in the order of the switch. */
export const WORK_FORMS=Object.freeze([
 {id:'edit',label:'编辑',hint:'编辑：改稿',icon:'pencil-line'},
 {id:'article',label:'文章',hint:'文章：按发布的排版查看、校对',icon:'file-text'},
 {id:'cards',label:'卡片',hint:'卡片：小红书图文卡片',icon:'gallery-vertical-end'},
]);
export const OUTPUT_TYPES=Object.freeze({'rssd-article':'article','rssd-cards':'cards'});
/** The form a tab shows: by its view type; '' for other tabs. */
export const formOf=({type}={})=>OUTPUT_TYPES[type]||(type==='markdown'?'edit':'');
/** The view type that shows a form. */
export const formTarget=form=>({type:form==='article'||form==='cards'?'rssd-'+form:'markdown'});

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
