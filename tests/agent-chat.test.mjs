import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {AgentChat,AGENTS,agentEnvironment,findCommand} from '../src/agent-chat.mjs';

const standIn=fileURLToPath(new URL('./fixtures/stand-in-agent.mjs',import.meta.url));
const chatWith=(env={},launch={command:process.execPath,args:[standIn]})=>new AgentChat({spawn,agent:AGENTS[0],launch:{...launch,env:{...process.env,...env}},cwd:process.cwd(),clientInfo:{name:'rssd-obsidian',version:'test'}});
const until=async check=>{for(let i=0;i<200;i++){if(check())return;await new Promise(r=>setTimeout(r,10));}throw Error('timed out waiting');};

test('a turn streams into one agent item, carries file links and offers the agent no file access',async t=>{
 const chat=chatWith();t.after(()=>chat.stop());
 await chat.send('world',{links:[{name:'Works/a.md',uri:'file:///vault/Works/a.md'}]});
 assert.deepEqual(chat.items.map(i=>i.kind),['user','thought','plan','agent']);
 assert.equal(chat.items.at(-1).text,'Hello world [Works/a.md] fs=-32601 mode=default');
 // Claude Code starts in whatever mode its own settings say; the conversation puts it in the one that asks.
 assert.deepEqual(chat.mode,{id:'default',name:'Manual',asksFirst:true});
 assert.equal(chat.connection.info.clientCapabilities.fs.writeTextFile,false);
 assert.equal(chat.state,'idle');
 await chat.send('again');assert.equal(chat.items.filter(i=>i.kind==='user').length,2);
 // Each item belongs to its turn, and a turn knows when it ran and how it ended.
 assert.deepEqual(chat.items.map(i=>i.turn),[0,0,0,0,1,1,1,1]);
 assert.deepEqual(chat.turns.map(t=>t.state),['completed','completed']);assert.ok(chat.turns[0].endedAt>=chat.turns[0].startedAt);
});

test('a permission question waits for the person and passes their choice on',async t=>{
 const chat=chatWith();t.after(()=>chat.stop());
 const turn=chat.send('edit');
 await until(()=>chat.items.some(i=>i.kind==='ask'));
 const ask=chat.items.find(i=>i.kind==='ask');
 assert.equal(chat.state,'running');assert.equal(ask.answer,null);
 assert.deepEqual(ask.options.map(o=>o.name),['Allow','Reject']);
 assert.equal(chat.answer(ask.id,'made-up'),false);
 assert.equal(await chat.send('second turn while running'),false);
 assert.equal(chat.answer(ask.id,'no'),true);assert.equal(chat.answer(ask.id,'yes'),false);
 await turn;
 const tool=chat.items.find(i=>i.kind==='tool');
 assert.equal(tool.status,'failed');
 // What the call reached and returned is kept for its card: files, the difference, its input.
 assert.deepEqual(tool.locations,[{path:'/vault/Works/a.md',line:5}]);assert.equal(tool.content[0].type,'diff');assert.equal(tool.input.file_path,'/vault/Works/a.md');
 assert.equal(chat.items.at(-1).text,'answer=no');
});

test('stopping a turn cancels an open question and ends the turn',async t=>{
 const chat=chatWith();t.after(()=>chat.stop());
 const turn=chat.send('wait');
 await until(()=>chat.items.some(i=>i.kind==='agent'));
 chat.cancel();await turn;
 assert.equal(chat.items.at(-1).text,'Stopped.');assert.equal(chat.state,'idle');assert.equal(chat.turn.state,'stopped');
});

test('an agent that needs signing in, exits or is missing is reported with what to do',async t=>{
 const auth=chatWith({STAND_IN_AUTH:'1'});t.after(()=>auth.stop());
 await auth.send('hi');
 assert.match(auth.items.at(-1).text,/Authentication required\. Sign in.*claude auth login/);
 const signedOut=chatWith({STAND_IN_AUTH:'1'});t.after(()=>signedOut.stop());
 assert.equal(await signedOut.check(),false);assert.equal(signedOut.problem.signedOut,true);assert.equal(signedOut.problem.missing,false);
 const dies=chatWith();t.after(()=>dies.stop());
 await dies.send('die');
 assert.equal(dies.items.filter(i=>i.kind==='error').length,1);assert.match(dies.items.at(-1).text,/stopped \(exit 3\)/);
 const missing=chatWith({}, {command:'/nonexistent/rssd-agent',args:[]});
 await missing.send('hi');
 assert.equal(missing.items.at(-1).kind,'error');assert.equal(missing.state,'idle');
});

test('the agent is started before the first message, to show whether it answers and what it offers',async t=>{
 const chat=chatWith();t.after(()=>chat.stop());
 assert.equal(await chat.check(),true);
 assert.equal(chat.state,'idle');assert.equal(chat.info.name,'stand-in');assert.equal(chat.mode.name,'Manual');
 // Options arrive in either of the shapes agents send.
 assert.deepEqual(chat.config.map(o=>[o.category,o.current,o.values.map(v=>v.name)]),[['model','big',['Big','Small']],['thought_level','high',['low','high']]]);
 assert.equal(await chat.setConfig('model','small'),true);assert.equal(chat.config.find(o=>o.id==='model').current,'small');
 await chat.send('hi');assert.equal(chat.items.at(-1).kind,'agent');
 const missing=chatWith({}, {command:'/nonexistent/rssd-agent',args:[]});
 assert.equal(await missing.check(),false);assert.equal(missing.problem.missing,true);assert.match(missing.problem.text,/not installed/);assert.equal(missing.items.length,0);
});

test('the agent is looked for where command-line tools are installed',()=>{
 const env=agentEnvironment({env:{PATH:'/usr/bin:/opt/homebrew/bin'},home:'/home/me'});
 assert.equal(env.PATH,'/usr/bin:/opt/homebrew/bin:/home/me/.local/bin:/usr/local/bin');
 const join=(a,b)=>a+'/'+b;
 assert.equal(findCommand('codex-acp',{env,join,isFile:p=>p==='/home/me/.local/bin/codex-acp'}),'/home/me/.local/bin/codex-acp');
 assert.equal(findCommand('codex-acp',{env,join,isFile:()=>false}),null);
});
