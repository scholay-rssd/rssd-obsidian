import test from 'node:test';
import assert from 'node:assert/strict';
import {WORK_FORMS,formOf,formTarget} from '../src/work-tabs.mjs';

test('a work has four forms: two switch in the note, two open as tabs of their own',()=>{
 assert.deepEqual(WORK_FORMS.map(form=>form.id),['edit','proof','article','cards']);
 assert.deepEqual(WORK_FORMS.filter(form=>form.tab).map(form=>form.id),['article','cards']);
 for(const form of WORK_FORMS.filter(form=>form.tab))assert.ok(form.icon,'a button that opens a tab has that tab\'s icon');
});

test('a tab shows one form, and each form names the tab that shows it',()=>{
 assert.equal(formOf({type:'markdown',mode:'source'}),'edit');assert.equal(formOf({type:'markdown'}),'edit');
 assert.equal(formOf({type:'markdown',mode:'preview'}),'proof');
 assert.equal(formOf({type:'rssd-article'}),'article');assert.equal(formOf({type:'rssd-cards'}),'cards');
 assert.equal(formOf({type:'file-explorer'}),'');assert.equal(formOf(),'');
 for(const form of WORK_FORMS)assert.equal(formOf(formTarget(form.id)),form.id);
 assert.deepEqual(formTarget('proof'),{type:'markdown',mode:'preview'});assert.deepEqual(formTarget('cards'),{type:'rssd-cards'});
});
