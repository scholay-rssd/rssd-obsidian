// The forms a work is shown in, and where each opens. The note is edited in its own tab. Reading it as readers will
// is the job of the two outputs, 文章 and 卡片, which are tabs of their own beside the note, so an output can stay
// open next to the text it was made from; proofreading is done in 文章, in the layout that is published. Pure, so
// it is tested without Obsidian; main.js draws the buttons in the note's header.

/** The outputs a note's header opens, in the order of the buttons. */
export const WORK_FORMS=Object.freeze([
 {id:'article',label:'文章',hint:'文章：在旁边的标签页里按发布的排版通读、校对',icon:'file-text'},
 {id:'cards',label:'卡片',hint:'卡片：在旁边的标签页里看小红书图文卡片',icon:'gallery-vertical-end'},
]);
const OUTPUT_TYPES=Object.freeze({'rssd-article':'article','rssd-cards':'cards'});
/** The form a tab shows: by its view type, and for a note by its mode ('source' or 'preview'). '' for other tabs. */
export const formOf=({type,mode}={})=>OUTPUT_TYPES[type]||(type==='markdown'?(mode==='preview'?'proof':'edit'):'');
/** The view type and note mode that show a form. */
export const formTarget=form=>form==='article'||form==='cards'?{type:'rssd-'+form}:{type:'markdown',mode:form==='proof'?'preview':'source'};
