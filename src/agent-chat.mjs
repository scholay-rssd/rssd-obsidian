// One conversation with a coding agent over ACP, as a list of items a view can draw. No Obsidian here: the view
// hands in Node's spawn and is told when something changed.
//
// What the agent may do: it gets no file or terminal access from this client and works with its own tools.
// Every permission it asks for is put to the person; nothing is allowed on their behalf. Whether it asks at all
// is the agent's own mode, which follows the person's settings for that agent (Claude Code may be set to decide
// for itself), so an agent with a known ask-first mode is put into it when the conversation starts.
import {AcpConnection} from './acp.mjs';

/** Agents with an ACP entry point of their own or a published adapter, in the order offered. */
export const AGENTS=[
 {id:'claude',name:'Claude Code',command:'claude-agent-acp',args:[],askMode:'default',install:'npm install -g @agentclientprotocol/claude-agent-acp',login:'claude auth login'},
 {id:'codex',name:'Codex',command:'codex-acp',args:[],install:'npm install -g @agentclientprotocol/codex-acp',login:'codex login'},
 {id:'cursor',name:'Cursor',command:'cursor-agent',args:['acp'],install:'https://cursor.com/docs/cli/installation',login:'cursor-agent login'},
 {id:'antigravity',name:'Antigravity',command:'agy',args:['acp'],askMode:'default',install:'https://antigravity.google/docs/cli/reference.md',login:'agy'},
];

/**
 * The environment an agent starts in. An app opened from the Dock has a short PATH, so the usual places for
 * command-line tools are added; an adapter that is a Node script finds `node` the same way.
 */
export function agentEnvironment({env,home,delimiter=':',platform='darwin'}){
 const extra=platform==='win32'?[(env.APPDATA||home+'\\AppData\\Roaming')+'\\npm']:[home+'/.local/bin','/opt/homebrew/bin','/usr/local/bin'];
 const seen=new Set(),dirs=[...String(env.PATH||'').split(delimiter),...extra].filter(dir=>dir&&!seen.has(dir)&&seen.add(dir));
 return {...env,PATH:dirs.join(delimiter)};
}

/** Where `command` is on the PATH of `env`, or null. `isFile(path)` says whether a file is there. */
export function findCommand(command,{env,isFile,join,delimiter=':',platform='darwin'}){
 const suffixes=platform==='win32'?['.exe','.cmd','']:[''];
 for(const dir of String(env.PATH||'').split(delimiter).filter(Boolean))for(const suffix of suffixes){const path=join(dir,command+suffix);if(isFile(path))return path;}
 return null;
}

const textOf=content=>content?.type==='text'?String(content.text||''):'';
const list=value=>Array.isArray(value)?value:[];
const locations=value=>list(value).filter(place=>typeof place?.path==='string').map(place=>({path:place.path,line:place.line}));
/** An agent's options in one shape: [{id, name, category, current, values: [{value, name}]}]. Agents send values flat or in groups. */
export const options=value=>list(value).map(option=>({id:option.id,name:option.name||option.id,category:option.category||option.id,current:option.currentValue??option.current??null,
 values:(option.options?list(option.options).flatMap(v=>v.options?v.options:v.value!==undefined?[v]:[]):list(option.values).map(v=>({value:v}))).map(v=>({value:v.value,name:v.name||v.value}))}));

export class AgentChat{
 /** `launch` is {command, args, env}; `cwd` is the folder the agent works in; `onChange` is called after every change. */
 constructor({spawn,agent,launch,cwd,clientInfo,onChange=()=>{}}){
  Object.assign(this,{spawn,agent,launch,cwd,clientInfo,onChange});
  this.items=[];this.turns=[];this.busy=false;this.problem=null;this.state='idle';this.mode=null;this.config=[];this.info=null;this.now=()=>Date.now();this.connection=null;this.sessionId=null;this.asks=new Map();this.askSeq=0;
 }
 changed(){try{this.onChange();}catch{}}
 get turn(){return this.turns.at(-1)||null;}
 push(item){item.turn=this.turns.length-1;this.items.push(item);this.changed();return item;}
 /** Text that streams in pieces joins the item before it when that is of the same kind. */
 append(kind,text){
  if(!text)return;
  const last=this.items.at(-1);
  if(last?.kind===kind)last.text+=text;else this.items.push({kind,text,turn:this.turns.length-1});
  this.changed();
 }
 async connect(){
  if(this.connection&&!this.connection.exited&&this.sessionId)return;
  if(this.connecting)return this.connecting;
  return this.connecting=this.open().finally(()=>{this.connecting=null;});
 }
 async open(){
  if(this.state==='idle'){this.state='starting';this.changed();}
  this.connection=await AcpConnection.start({spawn:this.spawn,...this.launch,cwd:this.cwd,clientInfo:this.clientInfo,
   onRequest:(method,params)=>this.request(method,params),onNotification:(method,params)=>this.notification(method,params)});
  this.connection.onExit(why=>{
   this.sessionId=null;this.cancelAsks();
   if(this.state!=='stopped'){
    // Between turns the agent's end is a state of the conversation, not a line of a turn.
    const text=this.agent.name+' stopped ('+why+').',detail=this.connection?.errors.trim()||'';
    if(this.state==='running')this.push({kind:'error',text,detail});else{this.problem={text,detail};this.changed();}
    this.state='idle';
   }
  });
  const session=await this.connection.request('session/new',{cwd:this.cwd,mcpServers:[]},60000);
  this.sessionId=session.sessionId;this.info=this.connection.info?.agentInfo||{};this.config=options(session.configOptions);
  // The mode the agent is in, by the name it gives it; null when the agent has no modes.
  const modes=session.modes?.availableModes||[],wanted=this.agent.askMode;
  let current=session.modes?.currentModeId??null;
  if(wanted&&current!==wanted&&modes.some(mode=>mode.id===wanted)){await this.connection.request('session/set_mode',{sessionId:this.sessionId,modeId:wanted},30000);current=wanted;}
  this.modes=modes;this.setMode(current);
  if(this.state==='starting')this.state='idle';
  this.changed();
 }
 setMode(current){
  const wanted=this.agent.askMode;
  this.mode=current==null?null:{id:current,name:this.modes?.find(mode=>mode.id===current)?.name||current,asksFirst:!!wanted&&current===wanted};
  const option=this.config.find(o=>o.category==='mode');if(option&&current!=null)option.current=current;
 }
 /** Whether the agent answers: start it and open a session, without sending anything. */
 async check(){
  try{await this.connect();return true;}catch(error){this.problem={text:this.failure(error),detail:String(error?.detail||''),missing:error?.code==='ENOENT',signedOut:this.signedOut(error)};this.state='idle';this.changed();return false;}
 }
 /** Choose a value of one of the agent's own options (model, reasoning level). */
 async setConfig(id,value){
  if(!this.sessionId||this.state==='running')return false;
  const result=await this.connection.request('session/set_config_option',{sessionId:this.sessionId,configId:id,value},30000);
  if(result?.configOptions)this.config=options(result.configOptions);else{const option=this.config.find(o=>o.id===id);if(option)option.current=value;}
  this.changed();return true;
 }
 /** Send one turn. `links` are files to point the agent at: [{name, uri}]. */
 async send(text,{links=[]}={}){
  text=String(text||'').trim();
  if(!text||this.busy)return false;
  this.busy=true;
  const turn={startedAt:this.now(),endedAt:null,state:'running'};this.turns.push(turn);this.problem=null;
  this.push({kind:'user',text,links:links.map(link=>link.name)});
  try{
   await this.connect();
   this.state='running';this.changed();
   const prompt=[{type:'text',text},...links.map(link=>({type:'resource_link',name:link.name,uri:link.uri}))];
   const result=await this.connection.request('session/prompt',{sessionId:this.sessionId,prompt});
   turn.state=result?.stopReason==='cancelled'?'stopped':'completed';
   if(result?.stopReason&&result.stopReason!=='end_turn')this.push({kind:'note',text:result.stopReason==='cancelled'?'Stopped.':'The turn ended: '+result.stopReason+'.'});
  }catch(error){
   turn.state='failed';
   // The connection's own exit listener has already said so when the agent went away mid-turn.
   if(error?.code!=='exited'||this.items.at(-1)?.kind!=='error')this.push({kind:'error',text:this.failure(error),detail:String(error?.detail||'')});
  }
  turn.endedAt=this.now();this.busy=false;
  if(this.state!=='stopped')this.state='idle';
  this.changed();return true;
 }
 failure(error){
  const message=String(error?.message||error);
  if(error?.code==='ENOENT')return this.agent.name+' is not installed: '+this.agent.install;
  if(this.signedOut(error))return message.replace(/[.\s]*$/,'')+'. Sign in from a terminal with: '+this.agent.login;
  return message;
 }
 /** Whether the agent refused because nobody is signed in to it. */
 signedOut(error){return error?.code!=='ENOENT'&&(/auth/i.test(String(error?.message||error))||error?.code===-32000);}
 /** Requests the agent makes of this client. Only permission is answered; the rest was never offered. */
 request(method,params){
  if(method==='session/request_permission')return new Promise(resolve=>{
   const id='ask-'+(++this.askSeq),options=(params.options||[]).map(option=>({id:option.optionId,name:option.name||option.optionId,kind:option.kind||''}));
   const item={kind:'ask',id,title:params.toolCall?.title||'The agent asks for permission',options,answer:null};
   // Registered before anyone is told, so an answer given at once finds it.
   this.asks.set(id,{item,resolve});this.push(item);
  });
  const error=Error('This client does not offer '+method);error.code=-32601;throw error;
 }
 /** Answer a permission question with one of its options. */
 answer(id,optionId){
  const ask=this.asks.get(id);if(!ask||!ask.item.options.some(option=>option.id===optionId))return false;
  this.asks.delete(id);ask.item.answer=optionId;ask.resolve({outcome:{outcome:'selected',optionId}});this.changed();return true;
 }
 cancelAsks(){
  for(const {item,resolve} of this.asks.values()){item.answer='cancelled';resolve({outcome:{outcome:'cancelled'}});}
  this.asks.clear();
 }
 notification(method,params){
  if(method!=='session/update'||params.sessionId!==this.sessionId)return;
  const update=params.update||{};
  switch(update.sessionUpdate){
   case 'agent_message_chunk':this.append('agent',textOf(update.content));break;
   case 'agent_thought_chunk':this.append('thought',textOf(update.content));break;
   case 'tool_call':this.push({kind:'tool',id:update.toolCallId,title:update.title||update.kind||'Tool',toolKind:update.kind||'other',status:update.status||'pending',
    content:list(update.content),input:update.rawInput,locations:locations(update.locations)});break;
   case 'tool_call_update':{
    const tool=this.items.findLast(item=>item.kind==='tool'&&item.id===update.toolCallId);if(!tool)break;
    if(update.status)tool.status=update.status;if(update.title)tool.title=update.title;if(update.kind)tool.toolKind=update.kind;
    if(list(update.content).length)tool.content=update.content;if(update.rawInput!==undefined)tool.input=update.rawInput;
    if(locations(update.locations).length)tool.locations=locations(update.locations);
    this.changed();break;
   }
   case 'plan':{
    const entries=(update.entries||[]).map(entry=>({text:String(entry.content||''),status:entry.status||'pending'}));
    const plan=this.items.findLast(item=>item.kind==='plan');
    if(plan&&plan.turn===this.turns.length-1){plan.entries=entries;this.changed();}else this.push({kind:'plan',entries});break;
   }
   case 'current_mode_update':this.setMode(update.currentModeId);this.changed();break;
   case 'config_option_update':if(update.configOptions){this.config=options(update.configOptions);this.changed();}break;
  }
 }
 /** Stop the turn in progress; the agent answers the prompt with `cancelled`. */
 cancel(){
  if(this.state!=='running'||!this.sessionId)return;
  this.cancelAsks();this.connection.notify('session/cancel',{sessionId:this.sessionId});this.changed();
 }
 /** End the conversation and the agent's process. */
 stop(){this.state='stopped';this.cancelAsks();this.connection?.stop();this.connection=null;this.sessionId=null;}
}
