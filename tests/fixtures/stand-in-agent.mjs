// A stand-in ACP agent for tests: it answers initialize and session/new, and plays one scripted turn per prompt.
// "edit" asks for permission before a tool call; "wait" keeps the turn open until it is cancelled; "die" exits.
import readline from 'node:readline';
const send=message=>process.stdout.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');
const update=(sessionId,body)=>send({method:'session/update',params:{sessionId,update:body}});
const waiting=new Map();let next=1000,open=null,mode='auto';
const ask=(method,params)=>new Promise(resolve=>{const id=next++;waiting.set(id,resolve);send({id,method,params});});
readline.createInterface({input:process.stdin}).on('line',async line=>{
 const m=JSON.parse(line);
 if(m.method===undefined){waiting.get(m.id)?.(m);waiting.delete(m.id);return;}
 if(m.method==='initialize')return send({id:m.id,result:{protocolVersion:1,agentInfo:{name:'stand-in'},clientCapabilities:m.params.clientCapabilities}});
 if(m.method==='session/new')return process.env.STAND_IN_AUTH?send({id:m.id,error:{code:-32000,message:'Authentication required'}}):send({id:m.id,result:{sessionId:'s1',modes:{currentModeId:'auto',availableModes:[{id:'default',name:'Manual'},{id:'auto',name:'Auto'}]},configOptions:[{id:'model',name:'Model',category:'model',currentValue:'big',options:[{value:'big',name:'Big'},{value:'small',name:'Small'}]},{id:'effort',category:'thought_level',current:'high',values:['low','high']}]}});
 if(m.method==='session/set_config_option')return send({id:m.id,result:{configOptions:[{id:'model',name:'Model',category:'model',currentValue:m.params.value,options:[{value:'big',name:'Big'},{value:'small',name:'Small'}]}]}});
 if(m.method==='session/set_mode'){mode=m.params.modeId;return send({id:m.id,result:{}});}
 if(m.method==='session/cancel'){if(open){send({id:open,result:{stopReason:'cancelled'}});open=null;}return;}
 if(m.method==='session/prompt'){
  const text=m.params.prompt[0].text,links=m.params.prompt.filter(p=>p.type==='resource_link').map(p=>p.name);
  if(text==='die')process.exit(3);
  if(text==='wait'){open=m.id;update('s1',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'working'}});return;}
  update('other',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'not this session'}});
  update('s1',{sessionUpdate:'agent_thought_chunk',content:{type:'text',text:'thinking'}});
  update('s1',{sessionUpdate:'plan',entries:[{content:'step',status:'in_progress'}]});
  if(text==='edit'){
   update('s1',{sessionUpdate:'tool_call',toolCallId:'t1',title:'Edit Works/a.md',kind:'edit',status:'pending',locations:[{path:'/vault/Works/a.md',line:5},{nope:1}],rawInput:{file_path:'/vault/Works/a.md'}});
   const reply=await ask('session/request_permission',{sessionId:'s1',toolCall:{toolCallId:'t1',title:'Edit Works/a.md'},options:[{optionId:'yes',name:'Allow',kind:'allow_once'},{optionId:'no',name:'Reject',kind:'reject_once'}]});
   const outcome=reply.result.outcome;
   update('s1',{sessionUpdate:'tool_call_update',toolCallId:'t1',status:outcome.optionId==='yes'?'completed':'failed',content:[{type:'diff',path:'/vault/Works/a.md',oldText:'a',newText:'b'}]});
   update('s1',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'answer='+(outcome.optionId||outcome.outcome)}});
  }else{
   const denied=await ask('fs/read_text_file',{sessionId:'s1',path:'/etc/hosts'});
   update('s1',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:'Hello '}});
   update('s1',{sessionUpdate:'agent_message_chunk',content:{type:'text',text:text+(links.length?' ['+links.join(',')+']':'')+' fs='+(denied.error?.code)+' mode='+mode}});
  }
  send({id:m.id,result:{stopReason:'end_turn'}});
 }
});
