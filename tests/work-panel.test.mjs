import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';

// The work panel is drawn with Obsidian's element helpers; this stand-in keeps only what the panel asks of them.
class El{
 constructor(tag='div',options={}){this.tag=tag;this.text=options.text;this.cls=options.cls;this.children=[];this.hidden=false;this.attrs={};}
 createEl(tag,options){const el=new El(tag,options);el.parent=this;this.children.push(el);return el;}
 createDiv(options){return this.createEl('div',options);}
 empty(){this.children=[];}
 hide(){this.hidden=true;}
 toggle(show){this.hidden=!show;}
 addClass(){}
 setAttribute(name,value){this.attrs[name]=value;}
 contains(el){for(let at=el;at;at=at.parent)if(at===this)return true;return false;}
}
const bundle=await build({entryPoints:['src/review-sidebar.mjs'],bundle:true,format:'cjs',platform:'browser',external:['obsidian'],write:false});
const obsidian={Notice:class{},ItemView:class{constructor(){this.contentEl=new El();this.app={workspace:{on:()=>({})},metadataCache:{on:()=>({})}};}registerEvent(){}}};
const module={exports:{}};new Function('require','module','exports',bundle.outputFiles[0].text)(()=>obsidian,module,module.exports);
const {ReviewSidebar}=module.exports;
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));

async function panel(){
 const calls=[],boxes={};
 const plugin={workPanel:(kind,el)=>{boxes[kind]=el;return {seq:0,show:file=>calls.push(kind+':'+(file?.path||''))};}};
 globalThis.document={activeElement:null};
 const view=new ReviewSidebar({},plugin);await view.onOpen();clearTimeout(view.timer);
 const pages=()=>Object.fromEntries(view.buttons.map(button=>[button.text,button.attrs['aria-pressed']]));
 return {view,calls,boxes,pages};
}

test('the work panel has five pages and opens on the details',async()=>{
 const {view,calls,boxes,pages}=await panel();
 view.key='one';view.file={path:'Works/one.md'};view.draw();await tick();
 assert.deepEqual(pages(),{'详情':'true','来源':'false','大纲':'false','审阅':'false','数据标注':'false'});
 assert.deepEqual(calls,['details:Works/one.md']);
 assert.equal(boxes.details.hidden,false);assert.equal(boxes.outline.hidden,true);assert.equal(view.body.hidden,true,'the details form has the panel to itself');
});
test('details and the outline are drawn once per change of the work, and never under a field that is being edited',async()=>{
 const {view,calls,boxes}=await panel();
 view.key='one';view.file={path:'Works/one.md'};view.draw();view.draw();await tick();
 assert.deepEqual(calls,['details:Works/one.md'],'drawing again with nothing changed does not rebuild the form');
 const field=boxes.details.createEl('input');globalThis.document.activeElement=field;
 view.key='one-edited';view.draw();await tick();
 assert.equal(calls.length,1,'the form is left alone while one of its fields has the focus');
 globalThis.document.activeElement=null;view.draw();await tick();
 assert.deepEqual(calls,['details:Works/one.md','details:Works/one.md'],'and catches up once the field is left');
 view.showPage('大纲');await tick();
 assert.equal(calls.at(-1),'outline:Works/one.md');assert.equal(boxes.outline.hidden,false);assert.equal(boxes.details.hidden,true);
 view.key='two';view.file={path:'Works/two.md'};view.draw();await tick();
 assert.equal(calls.at(-1),'outline:Works/two.md','the page in front follows the work');
 view.showPage('详情');await tick();
 assert.equal(calls.at(-1),'details:Works/two.md','a page behind catches up when it is shown');
});
test('the other pages share one body, and an unknown page is ignored',async()=>{
 const {view,boxes,pages}=await panel();
 view.key='one';view.file=null;view.showPage('审阅');
 assert.equal(view.body.hidden,false);assert.equal(boxes.details.hidden,true);assert.equal(boxes.outline.hidden,true);
 assert.equal(view.body.children[0].text,'打开一篇 RSSD 文章即可查看。');
 view.showPage('写作记录');
 assert.equal(pages()['审阅'],'true','写作记录 is a section of 来源 now, not a page');
});
