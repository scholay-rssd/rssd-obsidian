// The forms a work is shown in, and where each opens. The note has two that switch in place, in its own tab: 编辑
// (the editor) and 校对 (reading mode, set as a proof sheet). The two outputs, 文章 and 卡片, are tabs of their own
// beside the note, so an output can stay open next to the text it was made from. Pure, so it is tested without
// Obsidian; main.js draws the controls in the note's header.

/** The forms, in the order of the controls. `tab` marks the ones that open as a tab of their own. */
export const WORK_FORMS=Object.freeze([
 {id:'edit',label:'编辑',hint:'编辑：改稿'},
 {id:'proof',label:'校对',hint:'校对：按读者看到的排版通读'},
 {id:'article',label:'文章',hint:'文章：在旁边的标签页里看公众号图文的样子',tab:true,icon:'file-text'},
 {id:'cards',label:'卡片',hint:'卡片：在旁边的标签页里看小红书图文卡片',tab:true,icon:'gallery-vertical-end'},
]);
const OUTPUT_TYPES=Object.freeze({'rssd-article':'article','rssd-cards':'cards'});
/** The form a tab shows: by its view type, and for a note by its mode ('source' or 'preview'). '' for other tabs. */
export const formOf=({type,mode}={})=>OUTPUT_TYPES[type]||(type==='markdown'?(mode==='preview'?'proof':'edit'):'');
/** The view type and note mode that show a form. */
export const formTarget=form=>form==='article'||form==='cards'?{type:'rssd-'+form}:{type:'markdown',mode:form==='proof'?'preview':'source'};
