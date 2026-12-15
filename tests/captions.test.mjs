import test from 'node:test';
import assert from 'node:assert/strict';
import {isCaption,pictureOnly} from '../src/captions.mjs';
import {isCardCaption} from '../src/cards.mjs';

test('cards and the WeChat copy share one rule for what is a caption and what it may sit under',()=>{
 assert.equal(isCardCaption,isCaption);
 assert.equal(isCaption('图：Schneider。供图：Austin Pets Alive!，原文博客',true),true);
 assert.equal(isCaption('图：Schneider。',false),false);
 const p=(text,img)=>({tagName:'P',textContent:text,querySelector:selector=>selector==='img'&&img?{}:null});
 assert.equal(pictureOnly(p('',true)),true);
 assert.equal(pictureOnly(p('有字也有图',true)),false);
 assert.equal(pictureOnly(p('',false)),false);
 assert.equal(pictureOnly({tagName:'TABLE'}),true);
 assert.equal(pictureOnly(null),false);
});
