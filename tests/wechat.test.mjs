import test from 'node:test';
import assert from 'node:assert/strict';
import {wechatSource,wechatHtml,wechatManifest,copyRich} from '../src/wechat.mjs';
import {manifestProblems,isCurrent} from '../../contracts/output-package.mjs';
import {MEDIA_HOST} from '../src/reader.mjs';
import {yaml,png} from './helpers.mjs';
import {wechatTemplate,wechatSite} from '../src/wechat-template.mjs';
import {wechatTemplates,wechatSites} from '../build-templates.mjs';
import {SITE_MARKS,ARTICLE_THEMES,defaultArticleTheme,colours,articleDesign} from '../src/wechat-designs.mjs';
import {CARD_THEMES} from '../src/cards.mjs';
import {buildCards,cardModel,DEFAULT_CARD_TEMPLATE,CARD_SIZE} from '../src/cards.mjs';
import {cardTemplate} from '../src/wechat-template.mjs';
import {cardTemplates,katexAssets} from '../build-templates.mjs';
import {extractMath,formulaIndex,formulaStyle,MATH_HOST} from '../src/math.mjs';

const note=(body,title='A title')=>'---\ntitle: '+title+'\nrssd-id: one\nrssd-section: frontiers\n---\n'+body;
// Just enough of an element for the orchestration; the styling engine itself needs a real browser.
function image(src){const attrs={src};return {attrs,removed:false,getAttribute:k=>attrs[k]??null,setAttribute:(k,v)=>{attrs[k]=v;},remove(){this.removed=true;}};}
function fakeDoc(images){return {createElement:()=>({textContent:' Body text \n\n\n\nMore ',querySelectorAll:selector=>selector==='img'?images.filter(i=>!i.removed):[]})};}

test('the body points images at placeholders and drops a repeated title heading',()=>{
 const source=wechatSource(note('# A title\n\nText\n\n![](../article-media/a.png)\n\n![[article-media/b.webp|wide]]\n'),yaml.parse);
 assert.equal(source.title,'A title');assert.doesNotMatch(source.markdown,/^# A title/);
 assert.ok(source.markdown.includes('![]('+MEDIA_HOST+'a.png)'));assert.ok(source.markdown.includes(MEDIA_HOST+'b.webp'));
 assert.deepEqual(source.media,['a.png','b.webp']);
 assert.match(wechatSource(note('# Another heading\n\nText\n'),yaml.parse).markdown,/^# Another heading/);
});
test('a note that is not a work is refused',()=>{
 assert.throws(()=>wechatSource('Plain note',yaml.parse),e=>e.code==='unlinked_work');
});
test('vault images are inlined, unknown ones are left out, and nothing else is read',async()=>{
 const images=[image(MEDIA_HOST+'a.png'),image(MEDIA_HOST+'gone.png'),image(MEDIA_HOST+'..%2Fsecret.png'),image('https://example.org/x.jpg')],read=[],order=[];
 const result=await wechatHtml({doc:fakeDoc(images),content:note('![](../article-media/a.png)\n\n![](../article-media/gone.png)\n'),parseYaml:yaml.parse,
  render:async(markdown,el)=>{order.push('render');assert.ok(markdown.includes(MEDIA_HOST+'a.png'));assert.ok(el);},
  readMedia:async name=>{read.push(name);return name==='a.png'?png:null;},
  engine:{embedClipboardImages:async root=>{order.push('embed');assert.equal(root.querySelectorAll('img').length,2);},wechatClipboardHtml:(root,template)=>{order.push('style');assert.deepEqual(template,{});return '<section>styled</section>';}}});
 assert.deepEqual(order,['render','embed','style']);
 assert.deepEqual(read,['a.png','gone.png']);
 assert.match(images[0].attrs.src,/^data:image\/png;base64,iVBOR/);
 assert.equal(images[1].removed,true);assert.equal(images[2].removed,true);assert.equal(images[3].attrs.src,'https://example.org/x.jpg');
 assert.deepEqual(result,{html:'<section>styled</section>',plain:'Body text\n\nMore',title:'A title',images:2,formulas:0,missing:['gone.png','../secret.png'],sectionId:'frontiers',styled:false,manifest:null});
});
test('rich and plain text go to the clipboard together, or the copy is refused',async()=>{
 const written=[];class Item{constructor(parts){this.parts=parts;}}
 await copyRich({html:'<p>x</p>',plain:'x'},{write:async items=>written.push(...items)},Item);
 assert.equal(written.length,1);assert.equal(written[0].parts['text/html'].type,'text/html');assert.equal(await written[0].parts['text/plain'].text(),'x');
 await assert.rejects(copyRich({html:'',plain:''},null,Item),e=>e.code==='clipboard_unavailable');
});
test('every space takes its site name and its sections\' templates from the website',()=>{
 const table=wechatTemplates(),sites=wechatSites();
 assert.deepEqual(Object.keys(table).filter(id=>!['scholay-help','scholay-journal','scholay-mba','mbti','scholay-univ','scholay-med'].includes(id)).sort(),['enter','legis','metho','personal','pets','piggytuck','scholay-today','study','xsiching','xsime']);
 assert.deepEqual(Object.values(sites).map(s=>s.id).sort(),Object.keys(table).sort());
 assert.equal(wechatSite('academic',sites).id,'scholay-today');assert.equal(wechatSite('lingxi',sites).id,'xsime','a space with the retired ID still finds its site');assert.equal(wechatSite('design',sites).id,'piggytuck');
 for(const site of Object.values(sites)){assert.ok(site.name);assert.ok(site.slogan);}
 const works=wechatTemplate('personal','works',table,sites);
 assert.match(works.accent,/^#[0-9a-f]{6}$/i);assert.ok(['serif','sans'].includes(works.family));
 assert.deepEqual(wechatTemplate('academic','briefings',table,sites),table['scholay-today'].briefings);
 assert.deepEqual(wechatTemplate('design','icons',table,sites),table.piggytuck.icons);
 assert.notEqual(wechatTemplate('metho','methods',table,sites).accent,wechatTemplate('metho','statistics',table,sites).accent);
 for(const [space,section] of [['metho','unknown'],['nowhere','works'],['__proto__','works'],['metho','constructor'],['',''],[undefined,undefined]])assert.equal(wechatTemplate(space,section,table,sites),null);
 assert.equal(wechatSite('nowhere',sites),null);assert.equal(wechatSite('__proto__',sites),null);
 assert.equal(wechatTemplate('metho','methods'),null,'a build without bundled templates keeps the default look');
 works.accent='changed';assert.notEqual(table.personal.works.accent,'changed');
});
test('themes are shared by kind of article, each site has its own marks, and no two of either look alike',()=>{
 const sites=wechatSites(),c=colours({accent:'#436d70'}),s={name:'NAME',slogan:'SLOGAN',category:'CATEGORY'};
 const safe=(value,label)=>{
  // Pasted editors drop classes, scripts and positioned boxes; nothing may depend on them or overflow a column.
  assert.doesNotMatch(value,/class=|<script|<style|position:|javascript:|url\(/i,label);
  assert.doesNotMatch(value,/\s[\w-]+="[^"]*"[^\s>]/,label+' has a broken attribute');
  for(const [,px] of value.matchAll(/(?:^|[;"\s])(?:min-|max-)?width:(\d+)px/g))assert.ok(Number(px)<=60,label+' has a fixed width of '+px+'px');
  assert.doesNotMatch(value,/white-space:nowrap|overflow:hidden|float:/,label);
 };
 assert.deepEqual(new Set(Object.keys(SITE_MARKS)),new Set([...Object.values(sites).map(site=>site.id),'scholay-help','scholay-journal','scholay-mba','mbti','scholay-univ','scholay-med']));
 const marks={masthead:new Set(),signature:new Set(),chapter:new Set()},h={n:2,total:5,html:'<em>Heading</em> &amp; more'};
 for(const site of Object.values(sites)){
  const m=SITE_MARKS[site.id];assert.deepEqual(Object.keys(m).filter(k=>k!=='chapters').sort(),['chapter','code','masthead','signature','strong'],site.id);
  for(const key of ['masthead','signature','chapter']){const value=key==='chapter'?m.chapter(h,c):m[key](s,c);safe(value,site.id+' '+key);assert.ok(!marks[key].has(value),site.id+' repeats a '+key);marks[key].add(value);}
  const chapter=m.chapter(h,c);assert.ok(chapter.includes(h.html),site.id+' keeps the heading');assert.match(chapter,/<h2 /,site.id);
  safe(m.strong(c),site.id+' strong');safe(m.code(c),site.id+' code');
  // Icons are drawn, never emoji, which depend on the reader's emoji font.
  for(const value of [m.masthead(s,c),m.signature(s,c),chapter,...Object.values(m.chapters||{}).map(f=>f(h,c))])assert.doesNotMatch(value,/\p{Emoji_Presentation}|\uFE0F/u,site.id+' uses an emoji');
  assert.ok(m.signature(s,c).includes('NAME')&&m.signature(s,c).includes('SLOGAN'),site.id);
  assert.ok(m.masthead({name:'<b>&"x',slogan:'',category:''},c).indexOf('<b>')<0,site.id+' escapes its name');
  // The title sits in the header as information, quieter than WeChat's own title and the site's name.
  const bare=m.masthead(s,c),titled=m.masthead({...s,title:'A <title> & more'},c);
  let start=0;while(bare[start]===titled[start])start++;
  let end=0;while(end<bare.length-start&&bare[bare.length-1-end]===titled[titled.length-1-end])end++;
  const added=titled.slice(start,titled.length-end);
  assert.ok(added.includes('A &lt;title&gt; &amp; more'),site.id+' shows the escaped title');safe(titled,site.id+' titled masthead');
  for(const [,px] of added.matchAll(/font-size:(\d+)px/g))assert.ok(Number(px)<=15,site.id+' sets its title at '+px+'px');
  for(const [,weight] of added.matchAll(/font-weight:(\d+)/g))assert.ok(Number(weight)<=600,site.id+' sets its title at weight '+weight);
  assert.doesNotMatch(added,/<h\d/,site.id+' does not make the title a heading');
  assert.equal(m.masthead({...s,title:''},c),bare,site.id+' without a title keeps its plain header');
 }
 assert.deepEqual(Object.keys(ARTICLE_THEMES),['classic','journal','briefing','technical','visual']);
 const seen={};
 for(const [id,theme] of Object.entries(ARTICLE_THEMES)){
  const parts={chapter:theme.chapter({n:2,total:5,html:'<em>Heading</em> &amp; more'},c),h3:theme.h3(c),strong:theme.strong(c),code:theme.code(c),quote:theme.quote(c),img:theme.img(c),body:theme.body(c)};
  assert.ok(parts.chapter.includes('<em>Heading</em> &amp; more'),id);assert.match(parts.chapter,/<h2 /,id);assert.ok(theme.label,id);
  for(const [key,value] of Object.entries(parts)){safe(value,id+' '+key);if(['chapter','quote','h3'].includes(key)){seen[key]??=new Set();assert.ok(!seen[key].has(value),id+' repeats another theme\'s '+key);seen[key].add(value);}}
 }
 // The site's own style opens chapters and marks terms the site's way; the rest is the section's theme.
 const own=articleDesign('briefing',{id:'xsiching'}),plain=articleDesign('briefing',null);
 assert.equal(own.chapter,SITE_MARKS.xsiching.chapter);assert.equal(own.strong,SITE_MARKS.xsiching.strong);assert.equal(own.code,SITE_MARKS.xsiching.code);
 for(const key of ['h3','body'])assert.equal(own[key],ARTICLE_THEMES.briefing[key],key);
 for(const key of ['quote','img'])assert.equal(own[key](c),ARTICLE_THEMES.briefing[key](c),key+' of a column in the plain variation');
 assert.equal(plain,ARTICLE_THEMES.briefing,'a general theme is the theme alone');
 assert.equal(articleDesign('briefing',{id:'unknown'}),ARTICLE_THEMES.briefing,'a site without marks keeps the theme');
 assert.equal(articleDesign('nope',{id:'metho'}),null);
 assert.match(SITE_MARKS.xsiching.chapter({n:3,total:4,html:'x'},c),/卷三[\s\S]*☲/,'xsiching opens 卷三 with its trigram');
 assert.match(SITE_MARKS.study.chapter({n:2,total:4,html:'x'},c),/LESSON 02[\s\S]*\/ 04[\s\S]*width:50%/,'study fills its bar as the lessons go');
 assert.match(SITE_MARKS.legis.chapter({n:1,total:2,html:'x'},c),/第一部分/);
 assert.match(SITE_MARKS.xsime.chapter({n:3,total:4,html:'x'},c),/>F3</,'xsime numbers chapters as keys');
 // 小猪萌宠 opens each column's chapters with that column's animal, and never counts them as stops.
 const pets=SITE_MARKS.pets,columns=Object.keys(cardTemplates().pets),petOpenings=new Set();
 assert.deepEqual(Object.keys(pets.chapters).sort(),['daily-cat','daily-dog','exotic-pets','pet-news']);
 for(const column of columns){
  const opening=articleDesign(defaultArticleTheme(cardTemplates().pets[column].layout),{id:'pets'},column).chapter({n:2,total:3,html:'<em>标题</em>'},colours({accent:'#436d70'},name=>`<svg viewBox="0 0 24 24" class="lucide-${name}" stroke="currentColor"><path id="${name}" d="M0 0"/></svg>`));
  safe(opening,'pets '+column);assert.ok(opening.includes('<em>标题</em>'),column);assert.match(opening,/02/,column+' numbers its chapters');
  assert.doesNotMatch(opening.replace('<em>标题</em>',''),/[\u4e00-\u9fff]/,column+' labels a chapter with its icon and number only, no words');
  if(Object.hasOwn(pets.chapters,column)){assert.ok(!petOpenings.has(opening),column+' repeats another column');petOpenings.add(opening);}
 }
 // Icons are Obsidian's ready-made ones, asked for by name and drawn in the column's colour as a picture.
 const asked=[],set=name=>{asked.push(name);return name==='turtle'?null:`<svg xmlns="http://www.w3.org/2000/svg" class="svg-icon lucide-${name}" width="24" height="24" viewBox="0 0 24 24" stroke="currentColor"><path id="${name}" d="M0 0"/></svg>`;};
 const withIcons=colours({accent:'#436d70'},set),icon=html=>{const m=/src="data:image\/svg\+xml;base64,([^"]+)"/.exec(html);return m?Buffer.from(m[1],'base64').toString():'';};
 const petsOpening=column=>articleDesign('visual',{id:'pets'},column).chapter({n:1,total:2,html:'x'},withIcons);
 assert.match(icon(petsOpening('daily-cat')),/id="paw-print"/,'cats open with a paw');
 assert.match(icon(petsOpening('daily-dog')),/id="bone"/,'dogs open with a bone');
 assert.match(icon(petsOpening('exotic-pets')),/id="egg"/,'exotic pets fall back to the egg when the set has no turtle');
 assert.ok(asked.includes('turtle'),'the turtle is asked for first');
 assert.match(icon(petsOpening('pet-news')),/id="newspaper"/);
 for(const column of ['daily-cat','daily-dog','exotic-pets','pet-news']){
  const opening=petsOpening(column),svg=icon(opening);
  assert.match(opening,/>01</,column+' numbers its chapter');assert.match(svg,/stroke="#436d70"/,column+' draws its icon in the column colour');
  assert.match(svg,/^<svg width="18" height="18"/,column+' sizes its icon');assert.doesNotMatch(svg,/class=/);safe(opening,'pets '+column+' with icons');
 }
 assert.doesNotMatch(petsOpening.call(null,'daily-cat').replace(/<img [^>]*>/,''),/<img/,'one icon per opening');
 assert.doesNotMatch(SITE_MARKS.pets.chapters['daily-cat']({n:1,total:2,html:'x'},c),/<img/,'without an icon set an opening is its number alone');
 assert.match(SITE_MARKS.pets.masthead({name:'小猪萌宠',slogan:'',category:''},withIcons),/data:image\/svg\+xml/,'the site signs with a paw icon');
 assert.equal(articleDesign('journal',{id:'pets'},'history').chapter,pets.chapter,'other columns keep the site\'s paw print');
 assert.deepEqual(['dispatch','essay','ledger','archive','technical','guide','gallery','unknown',undefined].map(defaultArticleTheme),['briefing','classic','journal','journal','technical','technical','visual','classic','classic']);
 // Every layout the website gives a section maps to a theme of its own choosing, not the fallback by accident.
 for(const sections of Object.values(cardTemplates()))for(const template of Object.values(sections))assert.ok(['dispatch','essay','ledger','archive','technical','guide','gallery'].includes(template.layout),template.layout);
 assert.deepEqual(Object.keys(CARD_THEMES),['text','points','pictures']);
 assert.equal(colours({accent:'#ff0000'}).tint(.5),'rgba(255,0,0,0.5)');assert.equal(colours({accent:'red;x'}).accent,'#35695f');
});
test('decoration is applied last and plain text stays the article only',async()=>{
 const result=await wechatHtml({doc:fakeDoc([]),content:note('Text\n'),parseYaml:yaml.parse,render:async()=>{},readMedia:async()=>null,template:{accent:'#60558a'},
  decorate:(html,{look,source})=>{assert.equal(html,'<section>styled</section>');assert.equal(look.accent,'#60558a');assert.equal(source.sectionId,'frontiers');return '<section>decorated</section>';},
  engine:{embedClipboardImages:async()=>{},wechatClipboardHtml:()=>'<section>styled</section>'}});
 assert.equal(result.html,'<section>decorated</section>');assert.equal(result.plain,'Body text\n\nMore');
});
test('the look is chosen from the parsed work and reported with the result',async()=>{
 let seen;const result=await wechatHtml({doc:fakeDoc([]),content:note('Text\n'),parseYaml:yaml.parse,render:async()=>{},readMedia:async()=>null,
  template:source=>source.sectionId==='frontiers'?{accent:'#60558a'}:null,
  engine:{embedClipboardImages:async()=>{},wechatClipboardHtml:(_root,template)=>{seen=template;return '<section></section>';}}});
 assert.deepEqual(seen,{accent:'#60558a'});assert.equal(result.styled,true);assert.equal(result.sectionId,'frontiers');
});
test('a WeChat output carries a valid package manifest with what the platform asks for besides the body',async()=>{
 const content='---\ntitle: A title\nsummary: '+'很长的摘要'.repeat(30)+'\nauthor: ""\ndate: 2026-11-03\ncategory: News\nrssd-id: one\nrssd-section: frontiers\n---\nText\n\n![](../article-media/a.png)\n';
 const result=await wechatHtml({doc:fakeDoc([image(MEDIA_HOST+'a.png')]),content,parseYaml:yaml.parse,render:async()=>{},readMedia:async()=>null,
  pack:{site:{id:'metho',name:'研究方法'},style:'site',engineVersion:'0.1.1',version:3,publishedVersion:null,now:()=>new Date('2026-11-11T00:00:00Z')},
  engine:{embedClipboardImages:async()=>{},wechatClipboardHtml:()=>'<section>styled</section>'}});
 const m=result.manifest;assert.deepEqual(manifestProblems(m),[]);
 assert.equal(m.format,'wechat-article');assert.equal(m.articleId,'one');assert.equal(m.locale,'zh-CN');assert.equal(m.sectionId,'frontiers');assert.equal(m.style,'site');
 assert.deepEqual(m.site,{id:'metho',name:'研究方法'});assert.deepEqual(m.engine,{name:'rssd-obsidian',version:'0.1.1'});assert.equal(m.createdAt,'2026-11-11T00:00:00.000Z');
 assert.equal(m.source.version,3);assert.equal(m.source.publishedVersion,null);assert.match(m.source.hash,/^[a-f0-9]{64}$/);
 assert.equal(m.fields.title,'A title');assert.equal([...m.fields.digest].length,120);assert.ok(m.fields.digest.endsWith('…'));assert.equal(m.fields.cover,'a.png');assert.equal(m.fields.author,'');
 assert.deepEqual(m.files.map(f=>[f.path,f.role,f.type]),[['body.html','body','text/html'],['body.txt','text','text/plain']]);
 assert.equal(m.files[0].bytes,new TextEncoder().encode(result.html).length);assert.match(m.files[0].sha256,/^[a-f0-9]{64}$/);
 assert.deepEqual(m.warnings.map(w=>w.code).sort(),['digest_shortened','image_missing','image_without_alt','missing_author']);
 // The same note gives the same source hash; an edit gives another, so a stale package can be told apart.
 const again=await wechatManifest({source:wechatSource(content,yaml.parse),html:'x',plain:'x',site:{id:'metho',name:''}});
 assert.ok(isCurrent(m,again.source.hash));
 const edited=await wechatManifest({source:wechatSource(content.replace('Text','Edited'),yaml.parse),html:'x',plain:'x',site:{id:'metho',name:''}});
 assert.equal(isCurrent(m,edited.source.hash),false);
});
test('every section has a page template for cards, and an unknown one falls back to the default',()=>{
 const table=cardTemplates(),sites=wechatSites();
 assert.deepEqual(Object.keys(table).sort(),Object.keys(wechatTemplates()).sort());
 const t=cardTemplate('metho','experiments',table,sites);
 for(const key of ['ink','accent','paper','family','layout','fontSize','lineHeight'])assert.ok(t[key]!==undefined,key);
 assert.deepEqual(cardTemplate('design','works',table,sites),table.piggytuck.works);assert.equal(cardTemplate('metho','unknown',table,sites),null);
 for(const site of Object.values(sites))assert.match(site.origin,/^https:\/\//);
 const source=wechatSource(note('Text\n'),yaml.parse);
 const model=cardModel({source,site:{id:'metho',name:'研究方法'},url:'https://metho.example',template:null,html:'<p>Text</p>'});
 assert.deepEqual(model.templates.pages,DEFAULT_CARD_TEMPLATE);assert.equal(model.title,'A title');assert.equal(model.url,'https://metho.example');assert.equal(model.locale,'zh-CN');
 assert.equal(cardModel({source,site:null,url:'https://x.example',template:{accent:'#111111',layout:'essay'},html:''}).templates.pages.layout,'essay');
});
test('cards are built from the note, lose no readable picture, and come with a valid package manifest',async()=>{
 const images=[image(MEDIA_HOST+'a.png'),image(MEDIA_HOST+'gone.png'),image('https://example.org/x.jpg')],removed=[];
 const doc={createElement:()=>({innerHTML:'<p>body</p>',querySelectorAll:selector=>selector==='img'?images.filter(i=>!i.removed):[]})};
 let seenModel,loaded,framed={removed:false,remove(){this.removed=true;}};const progress=[];
 const result=await buildCards({doc,content:note('![](../article-media/a.png)\n\n![](../article-media/gone.png)\n'),parseYaml:yaml.parse,render:async()=>{},clean:()=>{},
  readMedia:async name=>name==='a.png'?png:null,frame:()=>framed,site:{id:'metho',name:'研究方法'},url:'https://metho.example',template:source=>source.sectionId==='frontiers'?{layout:'dispatch'}:null,
  engineVersion:'0.1.1',version:2,now:()=>new Date('2026-11-11T00:00:00Z'),onProgress:step=>progress.push(step.stage+step.count),
  engine:{paginate:async(frame,model,{loadImage,onProgress})=>{seenModel=model;assert.equal(frame,framed);onProgress(1);loaded=await loadImage(MEDIA_HOST+'a.png');await assert.rejects(loadImage(MEDIA_HOST+'gone.png'),e=>e.code==='image_unreadable');return {pages:['p1','p2','p3'],style:'css'};},
   rasterPage:async(page,css,{scale})=>{assert.equal(css,'css');assert.equal(scale,1.5);return new Blob([page],{type:'image/png'});}}});
 assert.match(loaded,/^data:image\/png;base64,iVBOR/);assert.equal(framed.removed,true);
 assert.equal(images[0].removed,false);assert.equal(images[1].removed,true);assert.equal(images[2].removed,true);
 assert.deepEqual(result.missing,['gone.png','https://example.org/x.jpg']);assert.equal(seenModel.templates.pages.layout,'dispatch');assert.equal(seenModel.site.name,'研究方法');
 assert.deepEqual(result.pages.map(p=>p.name),['01.png','02.png','03.png']);assert.deepEqual(progress,['layout1','draw1','draw2','draw3']);
 assert.equal(result.caption,'A title');assert.deepEqual(result.size,CARD_SIZE);assert.equal(result.styled,true);
 const m=result.manifest;assert.deepEqual(manifestProblems(m),[]);assert.equal(m.format,'cards');assert.equal(m.fields.cover,'01.png');
 assert.deepEqual(m.files.map(f=>[f.path,f.role,f.bytes]),[['01.png','page',2],['02.png','page',2],['03.png','page',2],['caption.txt','text',7]]);
 assert.ok(m.warnings.some(w=>w.code==='image_missing'));assert.equal(m.source.version,2);
 // A failed layout still removes the measuring frame.
 const frame2={removed:false,remove(){this.removed=true;}};
 await assert.rejects(buildCards({doc,content:note('Text\n'),parseYaml:yaml.parse,render:async()=>{},clean:()=>{},readMedia:async()=>null,frame:()=>frame2,url:'https://x.example',engine:{paginate:async()=>{throw Error('lost text');},rasterPage:async()=>null}}),/lost text/);
 assert.equal(frame2.removed,true);
});
test('every formula form the website writes becomes a picture placeholder, and code and prices are left alone',()=>{
 const body='Inline $a^2$ and \\(b_i\\).\n\n\\[\nD_i=\\frac{r_i^2}{p s^2}\n\\]\n\n$$x+y$$\n\nCosts $5 and $6.\n\n`$not math$` and\n\n```\n\\[ also not \\]\n```\n';
 const {markdown,formulas,error}=extractMath(body);
 assert.equal(error,null);
 assert.deepEqual(formulas,[{tex:'a^2',display:false},{tex:'b_i',display:false},{tex:'D_i=\\frac{r_i^2}{p s^2}',display:true},{tex:'x+y',display:true}]);
 for(let i=0;i<4;i++)assert.ok(markdown.includes('![]('+MATH_HOST+i+')'),i);
 assert.ok(markdown.includes('Costs $5 and $6.'));assert.ok(markdown.includes('`$not math$`'));assert.ok(markdown.includes('\\[ also not \\]'));
 assert.equal(formulaIndex(MATH_HOST+'3'),3);assert.equal(formulaIndex(MATH_HOST+'x'),-1);assert.equal(formulaIndex('https://example.org/3'),-1);
 // An unclosed delimiter leaves the body as it is and says why.
 const broken=extractMath('Start \\[ x+1');assert.equal(broken.markdown,'Start \\[ x+1');assert.deepEqual(broken.formulas,[]);assert.match(broken.error,/./);
 assert.match(formulaStyle({display:false,width:40,height:20,depth:5}),/display:inline-block;width:40px;max-width:100%;.*vertical-align:-5px/);
 assert.match(formulaStyle({display:true,width:300,height:60,depth:0}),/display:block;width:300px;max-width:100%;height:auto;margin:12px auto/);
});
test('KaTeX fonts are built in as separate faces, one per family and style',()=>{
 const {css,faces}=katexAssets();
 assert.ok(faces.length>=19);assert.doesNotMatch(css,/@font-face|url\(fonts\//);assert.match(css,/\.katex\{/);
 for(const face of faces){assert.match(face.css,/^@font-face\{.*src:url\(data:font\/woff2;base64,[A-Za-z0-9+/=]+\) format\("woff2"\)/);assert.match(face.family,/^KaTeX_/);}
 assert.ok(faces.some(f=>f.family==='KaTeX_Math')&&faces.some(f=>f.family==='KaTeX_Main'));
});
test('an article turns formulas into sized pictures and keeps their LaTeX in plain text',async()=>{
 const placeholders=[image(MATH_HOST+'0'),image(MATH_HOST+'1')];let rendered;
 // Only the article holds the placeholders; the later scratch elements are empty.
 let made=0;const doc={createElement:()=>{const first=made++===0;return {innerHTML:'',textContent:'Body',querySelectorAll:selector=>first&&selector==='img'?placeholders.filter(i=>!i.removed):[]};}};
 const result=await wechatHtml({doc,content:note('Body $a^2$\n\n\\[ D \\]\n'),parseYaml:yaml.parse,readMedia:async()=>null,
  render:async markdown=>{rendered=markdown;},
  math:{extractMath,formulaPictures:async(_doc,formulas,{fontSize})=>{assert.equal(fontSize,16);return formulas.map((f,i)=>({...f,svg:'svg'+i,width:30+i,height:20,depth:4}));},formulaPng:async(_doc,picture)=>'data:image/png;base64,F'+picture.width},
  engine:{embedClipboardImages:async()=>{},wechatClipboardHtml:()=>'<section>styled</section>'}});
 assert.ok(rendered.includes('![]('+MATH_HOST+'0)')&&rendered.includes('![]('+MATH_HOST+'1)'));
 assert.equal(placeholders[0].attrs.src,'data:image/png;base64,F30');assert.equal(placeholders[0].attrs.alt,'a^2');
 assert.equal(placeholders[1].attrs.src,'data:image/png;base64,F31');assert.equal(placeholders[1].attrs.alt,'D');
 assert.equal(result.formulas,2);assert.equal(result.images,0);
});
test('work details measure each field against the outputs that use it and refuse a malformed date',async()=>{
 const {DETAIL_FIELDS,counters,cleanValue,fieldText,IDENTITY_FIELDS}=await import('../src/details.mjs');
 const field=key=>DETAIL_FIELDS.find(f=>f.key===key);
 assert.deepEqual(DETAIL_FIELDS.map(f=>f.key),['title','summary','date','author','category']);
 const title=counters(field('title'),'标'.repeat(30));
 assert.deepEqual(title.map(c=>[c.name,c.length,c.over]),[['Article',30,false],['Cards',30,true]]);
 assert.deepEqual(counters(field('summary'),'摘'.repeat(121)).map(c=>[c.name,c.max,c.over]),[['Digest',120,true]]);
 assert.deepEqual(counters(field('category'),'x'),[]);
 assert.equal(cleanValue(field('title'),'  A\n title '),'A title');assert.equal(cleanValue(field('summary'),' one\r\ntwo '),'one\ntwo');
 assert.equal(cleanValue(field('date'),'2026-11-12'),'2026-11-12');assert.equal(cleanValue(field('date'),''),'');
 assert.throws(()=>cleanValue(field('date'),'11/12/2026'),e=>e.code==='invalid_date');
 assert.equal(fieldText(new Date('2026-11-12T00:00:00Z')),'2026-11-12');assert.equal(fieldText(null),'');assert.equal(fieldText(3),'3');
 assert.ok(IDENTITY_FIELDS.some(([key])=>key==='rssd-id'));
});

test('a copied icon is drawn at least 240 px so the WeChat editor will upload it',async()=>{
 const {iconPng,ICON_MIN_PIXELS}=await import('../src/math.mjs');
 const sizes=[];
 const doc={defaultView:{Image:class{decode(){return Promise.resolve();}}},createElement:()=>{const c={width:0,height:0,getContext:()=>({drawImage:()=>{}}),toDataURL:()=>{sizes.push([c.width,c.height]);return 'data:image/png;base64,AA';}};return c;}};
 for(const size of [14,16,18,120])await iconPng(doc,'data:image/svg+xml,x',size);
 assert.equal(ICON_MIN_PIXELS,240);
 assert.deepEqual(sizes,[[240,240],[240,240],[240,240],[360,360]]);
});

test('nothing copied for WeChat sets a line height below its text, which the editor flags as overlapping lines',async()=>{
 const {readFile}=await import('node:fs/promises');
 const source=await readFile(new URL('../src/wechat-designs.mjs',import.meta.url),'utf8');
 for(const [style] of source.matchAll(/style="[^"]*line-height:[^"]*"/g)){
  const [,value,unit]=/line-height:([\d.]+)(px)?/.exec(style);
  if(unit){const size=/font-size:([\d.]+)px/.exec(style);assert.ok(!size||Number(value)>=Number(size[1]),style);}
  else assert.ok(Number(value)>=1,style);
 }
 assert.match(source,/<sup style="[^"]*line-height:1;/);
});
