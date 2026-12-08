// An Agent Client Protocol connection: one agent subprocess speaking JSON-RPC 2.0 over stdio, one message per
// line. This module knows the framing and nothing else: what the agent may do is decided by whoever supplies
// `onRequest`. `spawn` is Node's child_process.spawn, handed in so the same code runs in Obsidian and in tests.

export const PROTOCOL_VERSION=1;

export class AcpError extends Error{
 constructor(message,code,detail){super(message);this.code=code;this.detail=detail;}
}

export class AcpConnection{
 constructor(child,{onRequest,onNotification}){
  this.child=child;this.onRequest=onRequest;this.onNotification=onNotification;
  this.next=1;this.pending=new Map();this.exited=null;this.errors='';this.exitListeners=new Set();
  let buffer='';
  child.stdout.setEncoding('utf8');child.stderr.setEncoding('utf8');
  child.stdout.on('data',chunk=>{
   buffer+=chunk;
   for(let at=buffer.indexOf('\n');at>=0;at=buffer.indexOf('\n')){const line=buffer.slice(0,at).trim();buffer=buffer.slice(at+1);if(line)this.receive(line);}
  });
  // The agent's error output, kept short, to show when it fails to start or to sign in.
  child.stderr.on('data',chunk=>{this.errors=(this.errors+chunk).slice(-4000);});
  // A pipe that closes under a write must not become an uncaught error in Obsidian's window.
  child.stdin.on('error',()=>{});
  // `code` is the system's own (ENOENT when the program is not there); otherwise the agent just went away.
  const gone=(why,code='exited')=>{
   if(this.exited)return;this.exited=why;
   for(const waiting of this.pending.values()){clearTimeout(waiting.timer);waiting.reject(new AcpError('The agent stopped ('+why+')',code,this.errors.trim()));}
   this.pending.clear();
   for(const listener of this.exitListeners)listener(why);
  };
  child.on('exit',(code,signal)=>gone(signal?'signal '+signal:'exit '+code));
  child.on('error',error=>gone(error.message,error.code||'exited'));
 }
 /** Start the agent and initialize it, with a time limit: an agent whose sign-in is broken may never answer. */
 static async start({spawn,command,args=[],cwd,env,onRequest,onNotification,clientInfo,initializeMs=30000}){
  const child=spawn(command,args,{cwd,env,stdio:['pipe','pipe','pipe']});
  const connection=new AcpConnection(child,{onRequest,onNotification});
  try{
   // No file or terminal capability is offered: the agent works with its own tools and asks before each use.
   connection.info=await connection.request('initialize',{protocolVersion:PROTOCOL_VERSION,
    clientCapabilities:{fs:{readTextFile:false,writeTextFile:false},terminal:false},clientInfo},initializeMs);
  }catch(error){connection.stop();throw new AcpError(error.message,error.code||'initialize',error.detail||connection.errors.trim());}
  return connection;
 }
 onExit(listener){this.exitListeners.add(listener);return()=>this.exitListeners.delete(listener);}
 write(message){
  if(this.exited||!this.child.stdin.writable)return false;
  this.child.stdin.write(JSON.stringify({jsonrpc:'2.0',...message})+'\n');return true;
 }
 request(method,params,timeoutMs){
  if(this.exited)return Promise.reject(new AcpError('The agent stopped ('+this.exited+')','exited',this.errors.trim()));
  const id=this.next++;
  return new Promise((resolve,reject)=>{
   const waiting={resolve,reject};
   if(timeoutMs)waiting.timer=setTimeout(()=>{this.pending.delete(id);reject(new AcpError('The agent did not answer '+method+' within '+Math.round(timeoutMs/1000)+' s','timeout'));},timeoutMs);
   this.pending.set(id,waiting);this.write({id,method,params});
  });
 }
 notify(method,params){this.write({method,params});}
 receive(line){
  let message;try{message=JSON.parse(line);}catch{this.errors=(this.errors+'[not JSON] '+line.slice(0,200)+'\n').slice(-4000);return;}
  if(message.method&&message.id!==undefined){
   Promise.resolve().then(()=>this.onRequest(message.method,message.params||{})).then(
    result=>this.write({id:message.id,result:result??null}),
    error=>this.write({id:message.id,error:{code:typeof error?.code==='number'?error.code:-32000,message:error?.message||String(error)}}));
   return;
  }
  // A handler that fails must not stop the stream.
  if(message.method){try{this.onNotification(message.method,message.params||{});}catch{}return;}
  const waiting=this.pending.get(message.id);if(!waiting)return;
  this.pending.delete(message.id);clearTimeout(waiting.timer);
  if(message.error)waiting.reject(new AcpError(message.error.message||'Agent error',message.error.code??'agent',message.error.data));
  else waiting.resolve(message.result);
 }
 stop(){if(!this.exited)try{this.child.kill();}catch{}}
}
