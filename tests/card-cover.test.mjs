import test from 'node:test';
import assert from 'node:assert/strict';
import yaml from 'yaml';
import {buildCards,titleCover,COVER_MARK_SRC,TITLE_COVER_SITES} from '../src/cards.mjs';
import {SCHOLAY_MARK} from '../src/brand-mark.mjs';

// The smallest document the cover needs: a host whose children can be moved to the front and removed, and
// elements with a tag, classes, attributes and children of their own.
function element(tagName,{text='',kids=[]}={}){
 const classes=new Set(),attributes={};
 const el={tagName,textContent:text,kids:[...kids],parent:null,attributes,
  classList:{add:name=>classes.add(name),contains:name=>classes.has(name)},
  get className(){return [...classes].join(' ');},set className(value){classes.clear();for(const name of String(value).split(/\s+/).filter(Boolean))classes.add(name);},
  setAttribute(name,value){attributes[name]=value;},getAttribute:name=>attributes[name]??null,
  querySelector(selector){return selector==='img'?el.kids.find(kid=>kid.tagName==='IMG')||null:null;},
  prepend(...nodes){for(const node of nodes){node.parent?.take(node);node.parent=el;}el.kids.unshift(...nodes);},
  append(...nodes){for(const node of nodes){node.parent?.take(node);node.parent=el;el.kids.push(node);}},
  take(node){el.kids.splice(el.kids.indexOf(node),1);node.parent=null;},
  remove(){el.parent?.take(el);},
  get nextElementSibling(){const all=el.parent?.kids||[];return all[all.indexOf(el)+1]||null;}};
 for(const kid of el.kids)kid.parent=el;
 return el;
}
function host(blocks){
 const root=element('DIV',{kids:blocks});
 root.prepend=(...nodes)=>{for(const node of nodes)node.parent?.take(node);for(const node of nodes)node.parent=root;root.kids.unshift(...nodes);};
 Object.defineProperty(root,'children',{get:()=>root.kids});
 root.ownerDocument={createElement:tag=>element(tag.toUpperCase()),createTreeWalker:()=>({nextNode:()=>null})};
 return root;
}
const img=()=>element('IMG');
const holder=(...pictures)=>element('P',{kids:pictures});
const tags=root=>root.children.map(el=>el.tagName+(el.className?'.'+el.className.split(' ').join('.'):''));

test('the title cover holds the first picture and the brand line, then breaks the page before the text',()=>{
 const lead=element('P',{text:'第一段正文。'}),picture=img(),caption=element('P',{text:'图 1：示意图'}),more=element('P',{text:'第二段正文。'});
 caption.classList.add('rssd-caption');
 const root=host([lead,holder(picture),caption,more]);
 assert.equal(titleCover(root),true);
 // The picture leaves its paragraph; its caption follows it and is marked so the cover does not show it.
 assert.deepEqual(tags(root),['IMG.rssd-cover-picture','P.rssd-caption.rssd-cover-caption','P.rssd-cover-brand','HR.rssd-page-break','P','P']);
 assert.deepEqual(root.children.slice(4),[lead,more]);
 const [mark,word]=root.children[2].kids;
 assert.equal(mark.getAttribute('src'),COVER_MARK_SRC);assert.equal(mark.className,'rssd-cover-mark');assert.equal(word.textContent,'SCHOLAY');
});

test('a paragraph of several pictures keeps the others; a work without a picture gets the title and the brand line',()=>{
 const first=img(),second=img(),pair=holder(first,second),text=element('P',{text:'正文。'});
 const root=host([text,pair]);
 assert.equal(titleCover(root),true);
 assert.deepEqual(tags(root),['IMG.rssd-cover-picture','P.rssd-cover-brand','HR.rssd-page-break','P','P']);
 assert.deepEqual(pair.kids,[second]);

 const plain=host([element('P',{text:'只有正文。'})]);
 assert.equal(titleCover(plain),false);
 assert.deepEqual(tags(plain),['P.rssd-cover-brand','HR.rssd-page-break','P']);
});

const note=body=>'---\ntitle: 有向无环图与后门准则\nrssd-id: one\nrssd-section: methods\n---\n'+body;
// `pages: []` stops after layout: an empty set is checked by the layout tests, and is not packaged here.
function build({pages=['p'],...options}){
 const seen={};
 const doc={createElement:()=>{const root=host([element('P',{text:'正文。'})]);root.querySelectorAll=()=>[];root.innerHTML='';return root;}};
 return buildCards({doc,content:note('正文。\n'),parseYaml:yaml.parse,render:async()=>{},clean:()=>{},readMedia:async()=>null,frame:()=>({remove(){}}),
  url:'https://metho.example',site:{id:'metho',name:'研究方法'},style:'site',
  engine:{paginate:async(_frame,_model,{extraStyle,loadImage})=>{seen.style=extraStyle;seen.mark=await loadImage(COVER_MARK_SRC).catch(()=>null);return {pages,style:'css'};},rasterPage:async()=>new Blob(['x'],{type:'image/png'})},
  ...options}).then(()=>seen,error=>{if(!pages.length)return seen;throw error;});
}

test('a site-styled set gets the cover when asked: its style is measured with the pages and the mark is supplied',async()=>{
 const covered=await build({cover:{mark:SCHOLAY_MARK}});
 assert.match(covered.style,/\.rssd-cover-brand/);assert.match(covered.style,/h1\{font-size:64px/);assert.match(covered.style,/color:#000000/);
 assert.equal(covered.mark,SCHOLAY_MARK);
 // Without the option, in another style, or under a column's own stylesheet, the first card is as before.
 const plain=await build({});
 assert.doesNotMatch(plain.style,/rssd-cover-brand/);assert.equal(plain.mark,null);
 assert.doesNotMatch((await build({cover:{mark:SCHOLAY_MARK},style:'text'})).style,/rssd-cover-brand/);
 assert.doesNotMatch((await build({cover:{mark:SCHOLAY_MARK},cardCss:'.rssd-page p{font-size:30px}',pages:[]})).style,/rssd-cover-brand/);
});

test('the mark is a small picture and the cover is for the Scholay study and research sites',()=>{
 assert.match(SCHOLAY_MARK,/^data:image\/png;base64,iVBOR/);assert.ok(SCHOLAY_MARK.length<16000);
 for(const id of ['metho','enter','personal','study','scholay-journal'])assert.ok(TITLE_COVER_SITES.includes(id),id);
 for(const id of ['xsime','piggytuck','pets','legis','xsiching'])assert.ok(!TITLE_COVER_SITES.includes(id),id);
});
