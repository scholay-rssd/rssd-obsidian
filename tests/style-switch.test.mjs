import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {CARD_STYLE_ICONS,styleOptions,nextStyle,liveCardStyle} from '../src/style-switch.mjs';

const styles=[{id:'site',label:'算法排版'},{id:'ai-code',label:'智能排版'},{id:'ai-image',label:'模型生图'}];

test('the card styles are one group of three icons; a missing set keeps its place and says why',()=>{
 const options=styleOptions(styles,['site','ai-image'],'ai-image');
 assert.deepEqual(options.map(o=>[o.id,o.icon,o.available,o.active,o.name]),[
  ['site',CARD_STYLE_ICONS.site,true,false,'算法排版'],
  ['ai-code',CARD_STYLE_ICONS['ai-code'],false,false,'智能排版 · 暂无成品'],
  ['ai-image',CARD_STYLE_ICONS['ai-image'],true,true,'模型生图']]);
 assert.equal(new Set(Object.values(CARD_STYLE_ICONS)).size,3);
 assert.equal(styleOptions(styles,['site'],'ai-code').filter(o=>o.active).length,0);
});

test('arrow keys move between the styles that can be chosen, wrapping around',()=>{
 const options=styleOptions(styles,['site','ai-image'],'site');
 assert.equal(nextStyle(options,'site','ArrowRight'),'ai-image');
 assert.equal(nextStyle(options,'ai-image','ArrowRight'),'site');
 assert.equal(nextStyle(options,'site','ArrowLeft'),'ai-image');
 assert.equal(nextStyle(options,'ai-image','Home'),'site');
 assert.equal(nextStyle(options,'site','End'),'ai-image');
 assert.equal(nextStyle(options,'site','Enter'),null);
 assert.equal(nextStyle(styleOptions(styles,[],'site'),'site','ArrowRight'),null);
});

test('cards open on 模型生图, then 智能排版, and fall back to 算法排版',async()=>{
 const {CARD_STYLE_ORDER,preferredCardStyle}=await import('../src/style-switch.mjs');
 assert.deepEqual(CARD_STYLE_ORDER,['ai-image','ai-code','site']);
 assert.equal(preferredCardStyle(()=>true),'ai-image');
 assert.equal(preferredCardStyle(id=>id==='ai-code'),'ai-code');
 assert.equal(preferredCardStyle(()=>false),'site');
});

test('an edited work shows the cards laid out from its text, unless the writer picked a tab',()=>{
 // Opened on its AI set, then edited: the set was made from the saved version, so the view moves to the live layout.
 assert.equal(liveCardStyle({style:'ai-image',defaultStyle:'ai-image',edited:true,best:'ai-image'}),'site');
 // The edit undone or saved: back to the style the work opens on.
 assert.equal(liveCardStyle({style:'site',defaultStyle:'site',edited:false,best:'ai-code'}),'ai-code');
 assert.equal(liveCardStyle({style:'site',defaultStyle:'site',edited:true,best:'ai-code'}),'site');
 // A tab the writer picked stays, edited or not.
 assert.equal(liveCardStyle({style:'ai-code',defaultStyle:'site',edited:true,best:'ai-code'}),'ai-code');
 assert.equal(liveCardStyle({style:'site',defaultStyle:'ai-image',edited:false,best:'ai-image'}),'site');
 assert.equal(liveCardStyle({style:'site',defaultStyle:'site',edited:false,best:'site'}),'site');
});
test('the previews read the note as it is on screen and follow typing',()=>{
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 // What is previewed is the editor's text, not the file Obsidian writes a moment later.
 assert.match(main,/const content=await this\.plugin\.liveContent\(file\);/);
 assert.match(main,/workspace\.on\('editor-change',\(editor,info\)=>\{if\(this\.file&&info\?\.file===this\.file\)/);
 // The Center's card set of the saved version is not shown as the cards of an edited work.
 assert.match(main,/if\(await this\.editedLocally\(file,content\)\)throw Object\.assign\(Error\([^)]*\),\{code:'cards_outdated'\}\)/);
});
