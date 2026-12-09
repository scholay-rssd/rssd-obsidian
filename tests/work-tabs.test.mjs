import test from 'node:test';
import assert from 'node:assert/strict';
import {WORK_FORMS,formOf,formTarget} from '../src/work-tabs.mjs';

test('a note\'s header opens the two outputs, each with its tab\'s icon',()=>{
 assert.deepEqual(WORK_FORMS.map(form=>form.id),['article','cards']);
 for(const form of WORK_FORMS){assert.ok(form.icon);assert.equal(formOf(formTarget(form.id)),form.id);}
});

test('a tab shows one form, and each form names the tab that shows it',()=>{
 assert.equal(formOf({type:'markdown',mode:'source'}),'edit');assert.equal(formOf({type:'markdown'}),'edit');
 assert.equal(formOf({type:'markdown',mode:'preview'}),'proof');
 assert.equal(formOf({type:'rssd-article'}),'article');assert.equal(formOf({type:'rssd-cards'}),'cards');
 assert.equal(formOf({type:'file-explorer'}),'');assert.equal(formOf(),'');
 assert.deepEqual(formTarget('proof'),{type:'markdown',mode:'preview'});assert.deepEqual(formTarget('cards'),{type:'rssd-cards'});
});
