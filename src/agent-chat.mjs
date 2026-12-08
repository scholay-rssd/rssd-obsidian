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

export class AgentChat{
 /** `launch` is {command, args, env}; `cwd` is the folder the agent works in; `onChange` is called after every change. */
 constructor({spawn,agent,launch,cwd,clientInfo,onChange=()=>{}}){
  Object.assign(this,{spawn,agent,launch,cwd,clientInfo,onChange});
  this.items=[];this.state='idle';this.mode=null;this.connection=null;this.sessionId=null;this.asks=new Map();this.askSeq=0;
 }
 changed(){try{this.onChange();}catch{}}
 push(item){this.items.push(item);this.changed();return item;}
 /** Text that streams in pieces joins the item before it when that is of the same kind. */
 append(kind,text){
  if(!text)return;
  const last=this.items.at(-1);
  if(last?.kind===kind)last.text+=text;else this.items.push({kind,text});
  this.changed();
 }
 async connect(){
  if(this.connection&&!this.connection.exited&&this.sessionId)return;
  this.state='starting';this.changed();
  this.connection=await AcpConnection.start({spawn:this.spawn,...this.launch,cwd:this.cwd,clientInfo:this.clientInfo,
   onRequest:(method,params)=>this.request(method,params),onNotification:(method,params)=>this.notification(method,params)});
  this.connection.onExit(why=>{
   this.sessionId=null;this.cancelAsks();
   if(this.state!=='stopped'){this.state='idle';this.push({kind:'error',text:this.agent.name+' stopped ('+why+').',detail:this.connection?.errors.trim()||''});}
  });
  const session=await this.connection.request('session/new',{cwd:this.cwd,mcpServers:[]},60000);
  this.sessionId=session.sessionId;
  // The mode the agent is in, by the name it gives it; null when the agent has no modes.
  const modes=session.modes?.availableModes||[],wanted=this.agent.askMode;
  let current=session.modes?.currentModeId??null;
  if(wanted&&current!==wanted&&modes.some(mode=>mode.id===wanted)){await this.connection.request('session/set_mode',{sessionId:this.sessionId,modeId:wanted},30000);current=wanted;}
  this.mode=current===null?null:{id:current,name:modes.find(mode=>mode.id===current)?.name||current,asksFirst:!!wanted&&current===wanted};
 }
 /** Send one turn. `links` are files to point the agent at: [{name, uri}]. */
 async send(text,{links=[]}={}){
  text=String(text||'').trim();
  if(!text||this.state==='running'||this.state==='starting')return false;
  this.push({kind:'user',text,links:links.map(link=>link.name)});
  try{
   await this.connect();
   this.state='running';this.changed();
   const prompt=[{type:'text',text},...links.map(link=>({type:'resource_link',name:link.name,uri:link.uri}))];
   const result=await this.connection.request('session/prompt',{sessionId:this.sessionId,prompt});
   if(result?.stopReason&&result.stopReason!=='end_turn')this.items.push({kind:'note',text:result.stopReason==='cancelled'?'Stopped.':'The turn ended: '+result.stopReason+'.'});
  }catch(error){
   // The connection's own exit listener has already said so when the agent went away mid-turn.
   if(error?.code!=='exited'||this.items.at(-1)?.kind!=='error')this.items.push({kind:'error',text:this.failure(error),detail:String(error?.detail||'')});
  }
  if(this.state!=='stopped')this.state='idle';
  this.changed();return true;
 }
 failure(error){
  const message=String(error?.message||error);
  if(error?.code==='ENOENT')return this.agent.name+' is not installed: '+this.agent.install;
  if(/auth/i.test(message)||error?.code===-32000)return message+' Sign in from a terminal with: '+this.agent.login;
  return message;
 }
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
   case 'tool_call':this.push({kind:'tool',id:update.toolCallId,title:update.title||update.kind||'Tool',toolKind:update.kind||'other',status:update.status||'pending'});break;
   case 'tool_call_update':{
    const tool=this.items.findLast(item=>item.kind==='tool'&&item.id===update.toolCallId);if(!tool)break;
    if(update.status)tool.status=update.status;if(update.title)tool.title=update.title;this.changed();break;
   }
   case 'plan':{
    const entries=(update.entries||[]).map(entry=>({text:String(entry.content||''),status:entry.status||'pending'}));
    const plan=this.items.findLast(item=>item.kind==='plan');
    if(plan){plan.entries=entries;this.changed();}else this.push({kind:'plan',entries});break;
   }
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
