import test from 'node:test';
import assert from 'node:assert/strict';
import {WORK_FORMS,formOf,formTarget} from '../src/work-tabs.mjs';

test('a work has three forms, each a tab of its own with an icon',()=>{
 assert.deepEqual(WORK_FORMS.map(form=>form.id),['edit','article','cards']);
 for(const form of WORK_FORMS){assert.ok(form.icon&&form.label&&form.hint);assert.equal(formOf(formTarget(form.id)),form.id);}
});

test('a tab is one form by its view type; the note is 编辑 in either of its modes',()=>{
 assert.equal(formOf({type:'markdown'}),'edit');
 assert.equal(formOf({type:'rssd-article'}),'article');assert.equal(formOf({type:'rssd-cards'}),'cards');
 assert.equal(formOf({type:'file-explorer'}),'');assert.equal(formOf(),'');
 assert.deepEqual(formTarget('edit'),{type:'markdown'});assert.deepEqual(formTarget('cards'),{type:'rssd-cards'});
});
