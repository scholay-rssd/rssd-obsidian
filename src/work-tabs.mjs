// The forms a work is shown in. The note is where it is edited; 文章 is the same text as readers get it, and takes
// the place of the note's reading mode for reading and proofreading; 卡片 is the card set. Each is a tab of its
// own, so an output can stay open beside the text, and all three carry the same switch at the start of their
// header: it says which form the tab is and goes to the others. Pure, so it is tested without Obsidian; main.js
// draws the switch.

/** The forms, in the order of the switch. */
export const WORK_FORMS=Object.freeze([
 {id:'edit',label:'编辑',hint:'编辑：改稿',icon:'pencil-line'},
 {id:'article',label:'文章',hint:'文章：按发布的排版查看、校对',icon:'file-text'},
 {id:'cards',label:'卡片',hint:'卡片：小红书图文卡片',icon:'gallery-vertical-end'},
]);
const OUTPUT_TYPES=Object.freeze({'rssd-article':'article','rssd-cards':'cards'});
/** The form a tab shows: by its view type; '' for other tabs. */
export const formOf=({type}={})=>OUTPUT_TYPES[type]||(type==='markdown'?'edit':'');
/** The view type that shows a form. */
export const formTarget=form=>({type:form==='article'||form==='cards'?'rssd-'+form:'markdown'});
