import test from 'node:test';
import assert from 'node:assert/strict';
import {missingAnswers,answerSheet,sheetFromSaved,draftKey,unavailableReason,sheetItems} from '../src/annotation-model.mjs';
import {createCenterClient} from '../src/center-client.mjs';

// Sections in the shape the Center sends, with the item IDs of form version 1 that these tests name.
const anchors={1:'低',3:'中',5:'高'},options=[{id:'accurate',label:'准确'},{id:'two-part',label:'两截'}];
const sections=[
 {id:'article-facts',title:'事实与来源',items:[{id:'fact-spot-check',type:'check',text:'抽查',note:true},{id:'references-match',type:'check',text:'对应'}]},
 {id:'article-answer',title:'是否回答了问题',items:[{id:'title-fit',type:'choice',text:'标题',options},{id:'density',type:'scale',text:'密度',anchors}]},
 {id:'article-images',title:'配图',items:[{id:'captions',type:'check',text:'图注',optional:true}]},
];
// With the form contract at hand (a core checkout that has it), the same checks run against the real form too.
const contract=await import('../../contracts/annotation-forms.mjs').catch(()=>null);
const fill=()=>Object.fromEntries(sheetItems(sections).map(item=>[item.id,{value:item.type==='scale'?4:item.type==='check'?false:item.options.at(-1).id}]));

test('a sheet is complete when every required item of the shown sections is answered',()=>{
 assert.equal(missingAnswers(sections,{}).length,sheetItems(sections).filter(item=>!item.optional).length);
 const answers=fill();assert.deepEqual(missingAnswers(sections,answers),[]);
 const optional=sheetItems(sections).find(item=>item.optional);delete answers[optional.id];assert.deepEqual(missingAnswers(sections,answers),[]);
 answers.density={value:9};answers['title-fit']={value:'not-an-option'};answers['fact-spot-check']={value:'yes'};
 assert.deepEqual(missingAnswers(sections,answers).map(item=>item.id),['fact-spot-check','title-fit','density']);
});
test('what is sent passes the form\'s own check; notes go only where an item takes one',()=>{
 const answers=fill();answers['fact-spot-check'].note='  第三段的年份查不到出处  ';answers.density.note='这题不收备注';answers['no-such-item']={value:1};
 const sheet=answerSheet(sections,answers);
 assert.equal(sheet['fact-spot-check'].note,'第三段的年份查不到出处');assert.equal('note' in sheet.density,false);assert.equal('no-such-item' in sheet,false);
 if(contract){
  const work={workType:'article',family:'animal',cards:true},real=contract.annotationSectionsFor(contract.ANNOTATION_FORM,work);
  const full=Object.fromEntries(sheetItems(real).map(item=>[item.id,{value:item.type==='scale'?4:item.type==='check'?false:item.options.at(-1).id}]));
  assert.deepEqual(missingAnswers(real,full),[]);
  const sent=answerSheet(real,full);assert.deepEqual(contract.validateAnnotationAnswers(contract.ANNOTATION_FORM,work,sent),sent);
 }
 // A false and a 1 are answers, not blanks.
 assert.equal(sheet['fact-spot-check'].value,false);assert.equal(answerSheet(sections,{density:{value:1}}).density.value,1);
});
test('a saved sheet is read back for editing, without items the form no longer shows',()=>{
 const saved={'fact-spot-check':{value:true,note:'查到了'},density:{value:5},'legal-jurisdiction':{value:true},'title-fit':{value:'gone'}};
 assert.deepEqual(sheetFromSaved(sections,saved),{'fact-spot-check':{value:true,note:'查到了'},density:{value:5}});
 assert.deepEqual(sheetFromSaved(sections,null),{});
});
test('a draft is kept per work, language, revision and form version; refusals are explained',()=>{
 const base={origin:'https://c.example',workspaceId:'pets',articleId:'a1',locale:'zh-CN',revision:2,formVersion:'1'};
 assert.notEqual(draftKey(base),draftKey({...base,revision:3}));assert.notEqual(draftKey(base),draftKey({...base,formVersion:'2'}));assert.equal(draftKey(base),draftKey({...base}));
 assert.match(unavailableReason({status:409,code:'not_published'}),/已发布/);assert.match(unavailableReason({status:409,code:'not_annotatable'}),/不做数据标注/);
 assert.match(unavailableReason({status:404,code:'http_error'}),/不支持数据标注/);assert.match(unavailableReason({status:404,code:'not_found'}),/找不到/);
 assert.equal(unavailableReason({status:500,code:'server_error'}),null);
});
test('the Center client reaches the annotation endpoints',async()=>{
 const requests=[],http=async request=>{requests.push(request);return {status:200,json:{}};};
 const client=createCenterClient({http,origin:'https://center.example.org',token:'rssd_device_'+'a'.repeat(48)});
 await client.annotationTarget('pets','news-one','zh-CN');await client.submitAnnotation({workspaceId:'pets',articleId:'news-one',formVersion:'1',answers:{}});
 assert.equal(requests[0].url,'https://center.example.org/api/rssd/v1/annotations/target?workspaceId=pets&articleId=news-one&locale=zh-CN');
 assert.deepEqual([requests[1].method,requests[1].url],['POST','https://center.example.org/api/rssd/v1/annotations']);
});

test('which works wait for annotation: published, not a record, and not yet answered under the current form',async()=>{
 const {spaceAnnotationState,withAnnotated,annotationStatus,nextToAnnotate}=await import('../src/annotation-model.mjs');
 const state=spaceAnnotationState('2',[
  {annotatorKind:'person',formVersion:'2',workId:'w1',locale:'zh-CN',revision:3},
  {annotatorKind:'person',formVersion:'2',workId:'w1',locale:'zh-CN',revision:3},
  {annotatorKind:'model',formVersion:'2',workId:'w2',locale:'zh-CN',revision:1},
  {annotatorKind:'person',formVersion:'1',workId:'w3',locale:'zh-CN',revision:1},
  {annotatorKind:'person',formVersion:'2',workId:'w4',revision:2},
 ]);
 assert.deepEqual(state,{formVersion:'2',done:{'w1|zh-CN':[3],'w4|zh-CN':[2]}});
 assert.equal(annotationStatus(state,{workId:'w1',publishedVersion:3}),'done');
 assert.equal(annotationStatus(state,{workId:'w1',publishedVersion:4}),'todo','a newer published revision waits again');
 assert.equal(annotationStatus(state,{workId:'w1',locale:'en',publishedVersion:3}),'todo');
 assert.equal(annotationStatus(state,{workId:'w2',publishedVersion:1}),'todo','a model\'s answers are not the person\'s');
 assert.equal(annotationStatus(state,{workId:'w3',publishedVersion:1}),'todo','answers to an older form do not count');
 for(const work of [{workId:'w5'},{workId:'w5',publishedVersion:0},{publishedVersion:2},{workId:'w5',publishedVersion:2,kind:'year'}])assert.equal(annotationStatus(state,work),'');
 assert.equal(annotationStatus(undefined,{workId:'w1',publishedVersion:3}),'','a space whose annotations were not read is not sorted');
 const after=withAnnotated(state,{workId:'w2',locale:'zh-CN',revision:1,formVersion:'2'});
 assert.equal(annotationStatus(after,{workId:'w2',publishedVersion:1}),'done');assert.equal(annotationStatus(state,{workId:'w2',publishedVersion:1}),'todo');
 assert.equal(withAnnotated(state,{workId:'w2',revision:1,formVersion:'3'}),state);
 const works=[{key:'a',annotation:'todo'},{key:'b',annotation:'done'},{key:'c',annotation:''},{key:'d',annotation:'todo'}];
 assert.equal(nextToAnnotate(works,'a').key,'d');assert.equal(nextToAnnotate(works,'d').key,'a','goes round to the top');
 assert.equal(nextToAnnotate(works,'b').key,'d');assert.equal(nextToAnnotate(works,'zz').key,'a');
 assert.equal(nextToAnnotate([{key:'a',annotation:'todo'},{key:'b',annotation:'done'}],'a'),null);assert.equal(nextToAnnotate([],'a'),null);
});

test('the Works filter narrows to 待标注 or 已标注',async()=>{
 const f=await import('../src/works-filter.mjs');
 const works=[{title:'a',annotation:'todo',publishedVersion:1,version:1},{title:'b',annotation:'done',publishedVersion:1,version:1},{title:'c',annotation:'',version:1}];
 const todo=f.toggled(f.emptyFilter(),'annotation','todo');
 assert.deepEqual(works.filter(work=>f.matches(work,todo)).map(work=>work.title),['a']);
 assert.equal(f.narrowedBy(todo),1);assert.deepEqual(f.activeChips(todo).map(chip=>chip.text),['待标注']);
 assert.deepEqual(f.withoutChip(todo,{facet:'annotation',value:'todo'}).annotation,[]);
 const counts=f.facetCounts(works,todo,()=>({}));
 assert.deepEqual([counts.annotation.get('todo'),counts.annotation.get('done')],[1,1],'the other option is still counted');
 assert.deepEqual(f.normalizeFilter({annotation:['todo','nope']}).annotation,['todo']);assert.deepEqual(f.normalizeFilter({}).annotation,[]);
});
