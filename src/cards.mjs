// The card view: a work laid out as fixed-size picture pages (3:4, 1080×1440), ready for any platform
// that takes a set of images. Layout and drawing are the website's own page engine (web/engine/browser-export:
// pagination.mjs fills 720×960 pages and checks that no text or picture was lost, raster.mjs draws each as a
// PNG), so cards made here match the pages downloaded from a public article. This file prepares the work
// for that engine and describes the result as a package (contracts/output-package.mjs).
import {paginate} from '../../web/engine/browser-export/pagination.mjs';
import {rasterPage} from '../../web/engine/browser-export/raster.mjs';
import {checkVisibleText} from './card-stylesheet.mjs';
import {outputManifest,outputFields,checkSource} from '../../contracts/output-package.mjs';
import {postText} from './card-export.mjs';
import {workFingerprint,localMediaPaths,bytesToBase64} from './sync-model.mjs';
import {MEDIA_HOST,mediaType} from './reader.mjs';
import {wechatSource} from './wechat.mjs';
import {extractMath,formulaIndex,formulaPictures} from './math.mjs';

// The engine lays out at 720×960; drawing at 1.5× gives the usual 1080×1440 card.
export const CARD_SCALE=1.5,CARD_SIZE=Object.freeze({width:1080,height:1440});
// Used when a section has no template of its own.
// Card themes. Text fills each card in reading order; key points give each chapter a card of its own, in larger
// type; pictures give each picture a card with its description underneath.
export const CARD_THEMES=Object.freeze({text:{label:'Text'},points:{label:'Key points',template:{fontSize:30,lineHeight:1.6}},pictures:{label:'Pictures'}});
// Sizes are measured on the 720px layout canvas before the 1.5x PNG export.
// A caption is a note on its picture, not body text: small, muted and centred under it.
const fullTextStyle=muted=>`
.rssd-page .rssd-article-heading h1{font-size:1.56em;line-height:1.23;letter-spacing:0;margin-bottom:.35em}
.rssd-page .rssd-body h2{font-size:1.25em;line-height:1.38;font-weight:700;margin:1em 0 .42em}
.rssd-page .rssd-body h3{font-size:1.09em;line-height:1.4}
.rssd-page .rssd-body table{font-size:.83em;line-height:1.45;font-variant-numeric:tabular-nums}
.rssd-page .rssd-body td,.rssd-page .rssd-body th{padding:8px 5px}
.rssd-page .rssd-body figcaption,.rssd-page .rssd-body p.rssd-caption{font-size:.69em;line-height:1.6;margin:-8px 0 20px;color:${muted};text-align:center;text-indent:0}
.rssd-page .rssd-body .rssd-indent{display:inline-block;width:2em}
.rssd-page .rssd-body sup.rssd-cite{font-size:.58em;line-height:0;vertical-align:super;margin-left:.08em;color:${muted};font-variant-numeric:tabular-nums}
.rssd-page .rssd-body .rssd-note{font-size:.69em;line-height:1.6;color:${muted}}
.rssd-page .rssd-body .rssd-note .rssd-note{font-size:1em}
.rssd-page .rssd-body p.rssd-note{margin-bottom:10px}
.rssd-page .rssd-body img.rssd-cover-picture{max-height:400px;width:auto;margin:0 auto 20px}
`;
const CAPTION_NUMBERED=/^(?:图|表)\s*[0-9一二三四五六七八九十]+\s*[｜|：:．.]/u;
const CAPTION_LABEL=/^(?:(?:图|表)\s*[0-9一二三四五六七八九十]*\s*[｜|：:．.]|(?:figure|fig\.?|table)\s*\d*\s*[:.|｜])/iu;
/**
 * Whether a paragraph is the caption of a picture or table. A numbered label (图 1：) is one anywhere;
 * an unnumbered one (图：, Figure:) only directly under the picture or table it describes.
 */
export function isCardCaption(text,afterPicture){
 const value=String(text||'').trim();
 return CAPTION_NUMBERED.test(value)||(!!afterPicture&&CAPTION_LABEL.test(value));
}
const CITATION=/\[\d+(?:\s*[,，、–-]\s*\d+)*\]/g;
/** Running text cut into plain pieces and citation markers such as [1] or [2, 3], in order. */
export function citationParts(text){
 const value=String(text??''),parts=[];let last=0;
 for(const match of value.matchAll(CITATION)){
  if(match.index>last)parts.push({text:value.slice(last,match.index),cite:false});
  parts.push({text:match[0],cite:true});last=match.index+match[0].length;
 }
 if(last<value.length)parts.push({text:value.slice(last),cite:false});
 return parts;
}
const pictureOnly=el=>!!el&&(el.tagName==='IMG'||el.tagName==='TABLE'||(el.tagName==='P'&&!(el.textContent||'').trim()&&!!el.querySelector('img')));
/**
 * Mark the captions, and in Chinese give body paragraphs a two-character first-line indent (not captions,
 * lists, quotes, tables or the closing references). The indent is an empty leading box, not a paragraph
 * style, so a paragraph continued on the next card does not start with a second indent.
 * Citation numbers in running text become shoulder marks, and everything under a closing heading such as
 * 参考文献 is set as notes: smaller, with its own numbers left on the line.
 */
export function typesetCardBody(host,locale='zh-CN'){
 const doc=host.ownerDocument,indent=/^zh/i.test(locale||'zh-CN');
 let notes=false;
 for(const el of [...host.children]){
  // The closing heading is written at any level, or as a line of its own in bold.
  if(/^H[1-6]$/.test(el.tagName)){notes=STRUCTURAL.test(el.textContent||'');continue;}
  if(el.tagName==='P'&&STRUCTURAL.test(el.textContent||'')){notes=true;continue;}
  // The engine rebuilds a list it splits across cards, so each item carries the mark as well.
  if(notes){el.classList.add('rssd-note');for(const item of el.querySelectorAll?.('li')||[])item.classList.add('rssd-note');continue;}
  if(el.tagName!=='P'||!(el.textContent||'').trim())continue;
  if(isCardCaption(el.textContent,pictureOnly(el.previousElementSibling))){el.classList.add('rssd-caption');continue;}
  if(!indent)continue;
  const box=doc.createElement('span');box.className='rssd-indent';el.prepend(box);
 }
 // Citation markers in running text, never inside the notes, code or a link.
 const walker=doc.createTreeWalker(host,4),texts=[];for(let node=walker.nextNode();node;node=walker.nextNode())texts.push(node);
 for(const node of texts){
  if(node.parentElement?.closest('.rssd-note,code,pre,a,sup'))continue;
  const parts=citationParts(node.nodeValue);if(!parts.some(part=>part.cite))continue;
  node.replaceWith(...parts.map(part=>{
   if(!part.cite)return doc.createTextNode(part.text);
   // A word joiner keeps the mark on the line of the text it belongs to.
   const mark=doc.createElement('sup');mark.className='rssd-cite';mark.textContent='\u2060'+part.text;return mark;
  }));
 }
}
/**
 * Put a picture on the cover. The first card opens with the title, and a work's first picture usually
 * lands on the second card because it does not fit under the opening paragraph. The work's first picture,
 * with its caption, moves directly under the title, the same choice the cover rule in
 * contracts/output-package.mjs makes. It is drawn lower than a body picture so the title, the picture and
 * the start of the text share the card. Returns whether the work had a picture to use.
 */
export function coverPicture(host){
 const picture=[...host.children].find(el=>{
  const img=el.tagName==='IMG'?el:el.tagName==='P'&&!(el.textContent||'').trim()?el.querySelector('img'):null;
  return !!img&&!/\brssd-math/.test(img.className||'');
 });
 if(!picture)return false;
 const img=picture.tagName==='IMG'?picture:picture.querySelector('img'),caption=picture.nextElementSibling;
 img.classList?.add('rssd-cover-picture');
 const moved=caption?.classList?.contains('rssd-caption')?[picture,caption]:[picture];
 if(host.children[0]!==picture)host.prepend(...moved);
 return true;
}
const BREAK='<hr class="rssd-page-break">';
/** Sites whose card sets open with a title cover: the Scholay sites for study and research. */
export const TITLE_COVER_SITES=Object.freeze(['scholay-today','personal','metho','enter','study','scholay-journal','scholay-univ','scholay-med','scholay-mba','mbti']);
/** The placeholder address of the brand mark on a title cover; the caller supplies the picture itself. */
export const COVER_MARK_SRC='https://rssd-brand.invalid/mark';
const OPENING=/^[（「『《〈“‘(\[【]+$/u,MARKS=/^[\p{P}\p{S}]+$/u;
/**
 * A title cut into the pieces a line may end after: words, each with the punctuation that belongs to it (a
 * closing mark stays with the word before it, an opening one with the word after), and ' ' for a space.
 */
export function titlePhrases(title,locale='zh-CN'){
 const text=String(title||'').trim(),out=[];let opening='';
 const words=typeof Intl?.Segmenter==='function'?[...new Intl.Segmenter(locale||'zh-CN',{granularity:'word'}).segment(text)].map(part=>part.segment):[text];
 for(const word of words){
  if(/^\s+$/.test(word)){if(out.length&&out.at(-1)!==' ')out.push(' ');continue;}
  if(OPENING.test(word)){opening+=word;continue;}
  if(MARKS.test(word)&&!opening&&out.length&&out.at(-1)!==' '){out[out.length-1]+=word;continue;}
  out.push(opening+word);opening='';
 }
 if(opening)out.push(opening);
 return out;
}
/**
 * Make the first card a cover: the title, the work's first picture and the brand line, and nothing else. The
 * title is set again for the cover, in phrases (see titlePhrases). The
 * picture moves under the title as in coverPicture, into a frame; its caption goes with it and is not shown there. The brand
 * line (the mark and SCHOLAY) follows, then a page break, so the text starts on the second card. A work
 * without a picture gets the title and the brand line. Returns whether the work had a picture to use.
 */
export function titleCover(host,{title='',locale='zh-CN'}={}){
 const doc=host.ownerDocument,had=coverPicture(host),lead=[];
 // The cover sets the title itself, phrase by phrase, so a line never ends inside a word; the engine's own
 // heading stays in the document and is not shown on the cover.
 const heading=doc.createElement('h1');heading.className='rssd-cover-title';
 for(const phrase of titlePhrases(title,locale)){
  if(phrase===' '){heading.append(doc.createTextNode(' '));continue;}
  const span=doc.createElement('span');span.textContent=phrase;heading.append(span);
 }
 lead.push(heading);
 if(had){
  const holder=host.children[0],img=holder.tagName==='IMG'?holder:holder.querySelector('img'),caption=holder.nextElementSibling;
  // The picture is laid out as an item of the cover itself, so it leaves the paragraph that held it for a
  // frame of its own. The frame carries the rule around the picture: pictures are drawn onto the finished
  // card separately, so a border of the picture's own would not be drawn.
  const frame=doc.createElement('figure');frame.className='rssd-cover-frame';
  if(holder!==img){host.prepend(img);if(!holder.querySelector('img'))holder.remove();}
  frame.append(img);lead.push(frame);
  if(caption?.classList?.contains('rssd-caption')){caption.classList.add('rssd-cover-caption');lead.push(caption);}
 }
 const brand=doc.createElement('p'),mark=doc.createElement('img'),word=doc.createElement('span'),stop=doc.createElement('hr');
 brand.className='rssd-cover-brand';mark.className='rssd-cover-mark';mark.setAttribute('src',COVER_MARK_SRC);mark.setAttribute('alt','');
 word.textContent='SCHOLAY';brand.append(mark,word);stop.className='rssd-page-break';
 host.prepend(...lead,brand,stop);
 return had;
}
// The title is as large as its length allows: two lines at the largest size, about four at the smallest.
const coverTitleSize=title=>{const length=[...String(title||'')].reduce((sum,char)=>sum+(/[⺀-￿]/.test(char)?1:.55),0);return length<=14?80:length<=24?72:length<=36?64:length<=52?56:48;};
const SERIF='"Songti SC","Noto Serif CJK SC","SimSun",Georgia,"Times New Roman",serif';
// The cover's rules hold as soon as its title is on the card. The page engine fills a card piece by piece and
// measures after each, so rules that waited for the brand line left a tall picture at its full height while
// the card was filled: the brand line then went to a card of its own and the first card was never set as a cover.
const COVER='.rssd-page .rssd-body:has(.rssd-cover-title,.rssd-cover-brand)';
// The cover is a column, set like the cover of a journal: a serif title over a short rule, the picture in a
// fine frame, and the brand line at the foot. Free space is shared above the title and above the brand line.
// The picture is as wide as the card and gives up height first when the title is long.
const coverStyle=(title,ink,accent)=>`
${COVER}{display:flex;flex-direction:column;text-align:center}
${COVER} .rssd-article-heading,${COVER} p.rssd-cover-caption{display:none}
${COVER} h1.rssd-cover-title{font-family:${SERIF};font-size:${coverTitleSize(title)}px;font-weight:700;line-height:1.25;letter-spacing:.02em;margin:auto 0 30px;text-wrap:balance}
${COVER} h1.rssd-cover-title span{display:inline-block}
${COVER} h1.rssd-cover-title::after{content:"";display:block;width:72px;margin:30px auto 8px;border-top:2px solid ${accent}}
${COVER} .rssd-cover-frame{flex:0 1 auto;min-height:160px;display:flex;flex-direction:column;margin:0;padding:10px;border:1px solid ${accent}88}
${COVER} img.rssd-cover-picture{flex:0 1 auto;min-height:0;width:100%;max-height:none;object-fit:contain;margin:0;border-radius:0}
${COVER} .rssd-cover-brand{flex:none;display:flex;align-items:center;justify-content:center;gap:14px;margin:auto 0 12px;padding-top:28px;font:700 25px/1 Georgia,"Times New Roman",${SERIF};letter-spacing:9px;color:${ink};text-indent:0}
${COVER} .rssd-cover-brand span{margin-right:-9px}
${COVER} img.rssd-cover-mark{display:block;flex:none;width:auto;height:48px;max-height:none;margin:0;border-radius:0}
`;
// The mark is drawn black; on a dark card it is redrawn in the card's ink.
async function inkedMark(doc,src,ink){
 if(!ink||/^#0{3}(?:0{3})?$/i.test(ink))return src;
 const img=doc.createElement('img');img.src=src;await img.decode();
 const canvas=doc.createElement('canvas');canvas.width=img.naturalWidth;canvas.height=img.naturalHeight;
 const context=canvas.getContext('2d');context.drawImage(img,0,0);context.globalCompositeOperation='source-in';context.fillStyle=ink;context.fillRect(0,0,canvas.width,canvas.height);
 return canvas.toDataURL('image/png');
}
const STRUCTURAL=/^\s*(参考文献|参考资料|延伸阅读|相关阅读|附录|致谢|注释|references?|further reading|notes?|appendix|acknowledge?ments?)\s*$/i;
/** Arrange a work's rendered body for a card theme. Throws when the theme has nothing to show. */
export function arrangeForCards(host,theme){
 const doc=host.ownerDocument;
 if(theme==='points'){
  // A closing section such as 参考文献 stays with the last chapter instead of taking a card of its own.
  for(const heading of [...host.querySelectorAll('h2')])if(heading.previousElementSibling&&!STRUCTURAL.test(heading.textContent||''))heading.insertAdjacentHTML('beforebegin',BREAK);
  return;
 }
 if(theme==='pictures'){
  const pictures=[...host.querySelectorAll('img')].filter(img=>!/\brssd-math/.test(img.className||''));
  if(!pictures.length)throw Object.assign(Error('This work has no pictures to make picture cards from.'),{code:'no_pictures'});
  const parts=pictures.map(img=>{const figure=doc.createElement('figure'),alt=(img.getAttribute('alt')||'').trim();figure.append(img.cloneNode());if(alt){const caption=doc.createElement('figcaption');caption.textContent=alt;figure.append(caption);}return figure.outerHTML;});
  host.innerHTML=parts.join(BREAK);
 }
}
export const DEFAULT_CARD_TEMPLATE=Object.freeze({ink:'#23352f',accent:'#35695f',muted:'#637169',paper:'#fcfdfb',family:'sans',layout:'guide',width:720,height:960,fontSize:26,lineHeight:1.65});
const CHROME='svg,button,.heading-collapse-indicator,.collapse-indicator,.list-collapse-indicator,.list-bullet,.markdown-embed-link,.frontmatter,.frontmatter-container,.mod-header,.mod-footer';

/** Remove what the editor adds around rendered Markdown, leaving plain block elements for the page engine. */
export function cleanRendered(root){
 for(const el of [...root.querySelectorAll(CHROME)])el.remove();
 // The renderer wraps every block in its own div; pages are filled block by block, so unwrap them.
 for(let changed=true;changed;){changed=false;for(const el of [...root.children])if(el.tagName==='DIV'&&!el.classList.contains('math')){el.replaceWith(...el.childNodes);changed=true;}}
 for(const el of [...root.querySelectorAll('*')])for(const attr of [...el.attributes])if(!['href','src','alt','start','colspan','rowspan'].includes(attr.name))el.removeAttribute(attr.name);
 for(const el of [...root.children])if(!el.textContent.trim()&&!el.querySelector('img')&&!['IMG','HR','TABLE'].includes(el.tagName))el.remove();
 return root;
}

// A template's colour goes into the cards' stylesheet, so only a plain hex colour is taken from it.
const accentInk=look=>/^#[0-9a-f]{6}$/i.test(look?.accent||'')?look.accent:DEFAULT_CARD_TEMPLATE.accent;
const mutedInk=look=>/^#[0-9a-f]{3,8}$/i.test(look?.muted||'')?look.muted:DEFAULT_CARD_TEMPLATE.muted;
/** What the page engine needs to know about a work. */
export function cardModel({source,site,url,template,html}){
 const data=source.work.data;
 return {version:1,site:{id:site?.id||'',name:site?.name||'',origin:url},sectionName:source.category,title:source.title,locale:data.locale||'zh-CN',url,
  date:String(data.date||''),author:String(data.author||''),html,templates:{pages:{...DEFAULT_CARD_TEMPLATE,...template}}};
}

// Animation frames stop while a window is hidden or covered; never let a page layout wait on one forever.
const pause=()=>new Promise(resolve=>{const timer=setTimeout(resolve,50);if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>{clearTimeout(timer);resolve();});});
const sha256=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
const dataUrl=(name,bytes)=>{const data=bytesToBase64(bytes);return 'data:'+mediaType(name,data)+';base64,'+data;};

/** A long article gets a card set; a note does not: its pictures are its content. Returns the refusal, or null. */
export function cardSetRefusal(type){return type==='note'?Object.assign(Error('A note has no card set: its pictures are its content.'),{code:'note_has_no_cards'}):null;}
/** Where a work's card package is saved: one folder per language edition, so each edition keeps its own set. */

/**
 * Build the cards for a note. `render(markdown,element)` fills an element with the rendered body,
 * `readMedia(name)` returns a vault image's bytes or null, `frame()` returns an iframe attached to the page
 * for measuring. Returns {title,pages:[{name,blob}],caption,missing,manifest}. A picture that cannot be read
 * is left out and named in `missing`; the engine itself refuses to produce a set with lost text or pictures.
 * `cardCss` is a column's AI stylesheet (or a function of the parsed work returning it), already checked by checkCardStylesheet: the engine measures and draws
 * with it, and a set whose text it hides, fades, shrinks or pushes off a card is refused.
 * `cover` ({mark, ink}) makes the first card of a site-styled set a title cover (see titleCover): `mark` is the
 * brand mark as a data URL and `ink` the colour it and the brand name are drawn in (black when left out).
 */
export async function buildCards({doc,content,parseYaml,render,readMedia,frame,template=null,site=null,url,style='text',engineVersion='0',version=null,publishedVersion=null,
 cardTheme='text',cardCss='',cover=null,signal,onProgress=()=>{},now=()=>new Date(),clean=cleanRendered,engine={paginate,rasterPage},math={extractMath,formulaPictures}}){
 const source=wechatSource(content,parseYaml);
 if(cardTheme==='pictures'&&!source.media.length)throw Object.assign(Error('这篇稿件没有可用的正文配图。'),{code:'no_pictures'});
 const host=doc.createElement('div'),missing=[],images=new Map();
 // `template` is the section's page template, or a function that picks one from the parsed work.
 const sectionLook=typeof template==='function'?template(source):template,themeLook=CARD_THEMES[cardTheme]?.template;
 // `cardCss`, like `template`, may be chosen from the parsed work (its column's stylesheet).
 const css=typeof cardCss==='function'?await cardCss(source):cardCss||'';signal?.throwIfAborted();
 const look=sectionLook||themeLook?{...(sectionLook||{}),...(themeLook||{})}:null;
 // Formulas are drawn as vector pictures at the card's text size (see math.mjs).
 const formulas=math.extractMath(source.markdown);
 await render(formulas.markdown,host);signal?.throwIfAborted();clean(host);
 const pictures=cardTheme==='pictures'?[]:await math.formulaPictures(doc,formulas.formulas,{fontSize:Number(look?.fontSize)||DEFAULT_CARD_TEMPLATE.fontSize,color:look?.ink||DEFAULT_CARD_TEMPLATE.ink});
 for(const img of [...host.querySelectorAll('img')]){
  const src=img.getAttribute('src')||'',index=formulaIndex(src);
  if(index>=0){const picture=pictures[index];if(!picture){img.remove();continue;}images.set(src,picture.svg);img.setAttribute('alt',picture.tex);img.className=picture.display?'rssd-math-block':'rssd-math';continue;}
  let value=images.get(src)||null;
  if(!value&&src.startsWith(MEDIA_HOST)){
   let name='';try{name=decodeURIComponent(src.slice(MEDIA_HOST.length));}catch{}
   // Only images this work references are read, never an arbitrary vault path.
   const bytes=source.media.includes(name)?await readMedia(name):null;
   if(bytes)value=dataUrl(name,bytes);else missing.push(name||src);
  }else if(!value)missing.push(src||'(image without an address)');
  if(value)images.set(src,value);else img.remove();
 }
 // A column's own stylesheet arranges its first card itself, so the title cover is for the site style alone.
 const fullText=style==='site'&&cardTheme==='text',titled=fullText&&!!cover?.mark&&!css,ink=cover?.ink||'#000000';
 if(fullText){typesetCardBody(host,source.work.data.locale);if(titled){titleCover(host,{title:source.title,locale:source.work.data.locale});images.set(COVER_MARK_SRC,await inkedMark(doc,cover.mark,ink));}else coverPicture(host);}
 arrangeForCards(host,cardTheme);
 const measure=frame();let result,blobs=[];
 try{
  const model=cardModel({source,site,url,template:look,html:host.innerHTML});
  result=await engine.paginate(measure,model,{signal,pause,extraStyle:(fullText?fullTextStyle(mutedInk(look)):'')+(titled?coverStyle(source.title,ink,accentInk(look)):'')+css,onProgress:count=>onProgress({stage:'layout',count}),
   loadImage:async address=>{const value=images.get(address);if(!value)throw Object.assign(Error('A picture could not be read: '+address),{code:'image_unreadable'});return value;}});
  if(css){const problems=checkVisibleText(result.pages);if(problems.length)throw Object.assign(Error('The card style hides part of the work: '+problems.slice(0,3).join('; ')+(problems.length>3?' and '+(problems.length-3)+' more':'')),{code:'card_style_hides_text',problems});}
  for(let i=0;i<result.pages.length;i++){signal?.throwIfAborted();onProgress({stage:'draw',count:i+1,total:result.pages.length});blobs.push(await engine.rasterPage(result.pages[i],result.style,{scale:CARD_SCALE,signal}));}
 }finally{measure.remove?.();}
 const warnings=[...(formulas.error?[{code:'formula_unreadable',message:'A formula delimiter is not closed, so formulas were left as text: '+formulas.error}]:[]),...missing.map(name=>({code:'image_missing',message:'Picture could not be read and was left out: '+name}))];
 return packageCardPages({source,site,style,blobs,version,publishedVersion,engineVersion,now,missing,styled:!!sectionLook||!!css,extraWarnings:warnings});
}

export async function packageCardPages({source,site,style,blobs,version,publishedVersion,engineVersion,now=()=>new Date(),missing=[],styled=true,extraWarnings=[]}){
 const width=String(Math.max(2,String(blobs.length).length)),pages=blobs.map((blob,i)=>({name:String(i+1).padStart(Number(width),'0')+'.png',blob}));
 const {work}=source,record={...work.data,kind:work.kind,media:work.media,version,publishedVersion};
 const {fields,warnings}=outputFields('cards',record,{cover:pages[0]?.name||null}),caption=[fields.title,fields.caption].filter(Boolean).join('\n\n');
 const files=[];
 for(const page of pages)files.push({path:page.name,role:'page',type:'image/png',bytes:page.blob.size,sha256:await sha256(await page.blob.arrayBuffer())});
 const captionBytes=new TextEncoder().encode(caption);files.push({path:'caption.txt',role:'text',type:'text/plain',bytes:captionBytes.length,sha256:await sha256(captionBytes)});
 const manifest=outputManifest({format:'cards',source:record,site:{id:site?.id||'unknown',name:site?.name||''},style,createdAt:now().toISOString(),engine:{name:'rssd-obsidian',version:engineVersion},
  sourceHash:await workFingerprint(work.data,localMediaPaths(work.media)),fields,files,
  warnings:[...checkSource(record).warnings,...warnings,...extraWarnings]});
 // The post text shown beside the cards: the title and summary as written, and the work's tags.
 const post=postText({title:record.title,summary:record.summary,tags:work.data.tags});
 return {title:source.title,pages,caption,post,missing,manifest,sectionId:source.sectionId,styled,size:CARD_SIZE};
}
