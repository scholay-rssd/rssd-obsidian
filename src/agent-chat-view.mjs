// The agent conversation as a tab of the main area: the conversation in the middle, the work's note and its
// previews to its right. Prototype: one conversation per tab, kept only while the tab is open.
import {ItemView,MarkdownRenderer,Component,Notice,Platform,setIcon} from 'obsidian';
import {AgentChat,AGENTS,agentEnvironment,findCommand} from './agent-chat.mjs';

export const AGENT_CHAT_VIEW='rssd-agent-chat';

export const AGENT_CHAT_STYLE=`
.rssd-chat{display:flex;flex-direction:column;height:100%;padding:0!important;container-type:inline-size;}
.rssd-chat-head,.rssd-chat-list,.rssd-chat-foot{width:100%;max-width:780px;margin:0 auto;padding:0 20px;box-sizing:border-box;}
.rssd-chat-head{display:flex;align-items:center;gap:8px;padding-top:10px;padding-bottom:8px;color:var(--text-muted);font-size:var(--font-ui-small);}
.rssd-chat-head select{max-width:160px;}
.rssd-chat-work{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.rssd-chat-scroll{flex:1;overflow-y:auto;}
.rssd-chat-list{display:flex;flex-direction:column;gap:10px;padding-top:8px;padding-bottom:24px;user-select:text;}
.rssd-chat-empty{color:var(--text-faint);padding:15vh 0;text-align:center;}
.rssd-chat-user{align-self:flex-end;max-width:85%;background:var(--background-modifier-hover);border-radius:12px;padding:8px 12px;white-space:pre-wrap;word-break:break-word;}
.rssd-chat-link{display:block;color:var(--text-muted);font-size:var(--font-ui-smaller);margin-top:4px;}
.rssd-chat-agent>:first-child{margin-top:0;}.rssd-chat-agent>:last-child{margin-bottom:0;}
.rssd-chat-thought{color:var(--text-faint);font-size:var(--font-ui-small);white-space:pre-wrap;border-left:2px solid var(--background-modifier-border);padding-left:10px;max-height:6.5em;overflow:hidden;}
.rssd-chat-tool,.rssd-chat-note{display:flex;align-items:center;gap:6px;color:var(--text-muted);font-size:var(--font-ui-small);}
.rssd-chat-tool .svg-icon{width:14px;height:14px;flex:none;}
.rssd-chat-tool[data-status=failed]{color:var(--text-error);}
.rssd-chat-tool span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.rssd-chat-plan{margin:0;padding-left:1.4em;color:var(--text-muted);font-size:var(--font-ui-small);}
.rssd-chat-plan li[data-status=completed]{text-decoration:line-through;color:var(--text-faint);}
.rssd-chat-ask{border:1px solid var(--background-modifier-border);border-radius:10px;padding:10px 12px;}
.rssd-chat-ask-title{margin-bottom:8px;word-break:break-word;}
.rssd-chat-ask-options{display:flex;flex-wrap:wrap;gap:6px;}
.rssd-chat-ask-answer{color:var(--text-muted);font-size:var(--font-ui-small);}
.rssd-chat-error{color:var(--text-error);white-space:pre-wrap;word-break:break-word;}
.rssd-chat-error pre{color:var(--text-muted);font-size:var(--font-ui-smaller);max-height:9em;overflow:auto;}
.rssd-chat-foot{padding-top:8px;padding-bottom:14px;}
.rssd-chat-box{display:flex;align-items:flex-end;gap:8px;border:1px solid var(--background-modifier-border);border-radius:12px;padding:8px 8px 8px 12px;background:var(--background-primary);}
.rssd-chat-box:focus-within{border-color:var(--interactive-accent);}
.rssd-chat-box textarea{flex:1;border:0!important;box-shadow:none!important;background:transparent;resize:none;padding:4px 0;min-height:24px;max-height:40vh;font:inherit;}
.rssd-chat-state{color:var(--text-faint);font-size:var(--font-ui-smaller);padding:4px 2px 0;min-height:1.4em;}
`;

const TOOL_ICONS={read:'file-text',edit:'pencil',delete:'trash-2',move:'folder-input',search:'search',execute:'terminal',think:'brain',fetch:'globe',other:'wrench'};
const STATE_TEXT={idle:'',starting:'Starting the agent…',running:'Working…',stopped:''};

export class AgentChatView extends ItemView{
 constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.chat=null;this.rendered=new Map();this.timer=null;}
 getViewType(){return AGENT_CHAT_VIEW;}
 getDisplayText(){return '智能体';}
 getIcon(){return 'bot';}
 /** Node in Obsidian's window; absent on a phone or tablet. */
 node(){
  try{const load=window.require;if(Platform.isMobile||typeof load!=='function')return null;return {spawn:load('child_process').spawn,fs:load('fs'),path:load('path'),os:load('os'),url:load('url')};}catch{return null;}
 }
 async onOpen(){
  const el=this.contentEl;el.empty();el.addClass('rssd-chat');
  this.markdown=new Component();this.addChild(this.markdown);
  const node=this.node();
  if(!node){el.createDiv({cls:'rssd-chat-list'}).createDiv({cls:'rssd-chat-empty',text:'智能体对话只能在电脑上使用。'});return;}
  this.env=agentEnvironment({env:process.env,home:node.os.homedir(),delimiter:node.path.delimiter,platform:process.platform});
  const isFile=path=>{try{return node.fs.statSync(path).isFile();}catch{return false;}};
  this.agents=AGENTS.map(agent=>({...agent,path:findCommand(agent.command,{env:this.env,isFile,join:node.path.join,delimiter:node.path.delimiter,platform:process.platform})}));
  const saved=this.plugin.settings.chatAgent;
  this.agent=this.agents.find(agent=>agent.id===saved&&agent.path)||this.agents.find(agent=>agent.path)||this.agents[0];

  const head=el.createDiv({cls:'rssd-chat-head'});
  const pick=head.createEl('select',{cls:'dropdown'});
  for(const agent of this.agents)pick.createEl('option',{value:agent.id,text:agent.name+(agent.path?'':'（未安装）')});
  pick.value=this.agent.id;
  pick.addEventListener('change',async()=>{
   this.agent=this.agents.find(agent=>agent.id===pick.value);this.plugin.settings.chatAgent=this.agent.id;await this.plugin.saveSettings();this.reset();
  });
  this.workEl=head.createSpan({cls:'rssd-chat-work'});
  const fresh=head.createEl('button',{cls:'clickable-icon',attr:{'aria-label':'新对话'}});setIcon(fresh,'plus');
  fresh.addEventListener('click',()=>this.reset());

  this.scrollEl=el.createDiv({cls:'rssd-chat-scroll'});this.listEl=this.scrollEl.createDiv({cls:'rssd-chat-list'});
  const foot=el.createDiv({cls:'rssd-chat-foot'}),box=foot.createDiv({cls:'rssd-chat-box'});
  this.input=box.createEl('textarea',{attr:{rows:'1',placeholder:'交给智能体的任务…','aria-label':'Enter 发送，Shift+Enter 换行'}});
  this.input.addEventListener('input',()=>this.grow());
  this.input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();void this.submit();}});
  this.button=box.createEl('button',{cls:'mod-cta'});
  this.button.addEventListener('click',()=>this.chat?.state==='running'?this.chat.cancel():void this.submit());
  this.stateEl=foot.createDiv({cls:'rssd-chat-state'});
  this.registerEvent(this.app.workspace.on('active-leaf-change',()=>this.showWork()));
  this.registerEvent(this.app.workspace.on('file-open',()=>this.showWork()));
  this.reset();this.showWork();
 }
 async onClose(){window.clearTimeout(this.timer);this.chat?.stop();this.chat=null;}
 grow(){this.input.style.height='auto';this.input.style.height=Math.min(this.input.scrollHeight,window.innerHeight*0.4)+'px';}
 /** The work the next message points the agent at: the one in front, or the one last opened from the list. */
 work(){return this.plugin.currentWork?.()||null;}
 showWork(){
  if(!this.workEl)return;
  const file=this.work(),label=file?this.plugin.workLabel?.(file):null;
  this.workEl.setText(file?'当前作品：'+(label?.title||label||file.basename):'没有打开作品');
  this.workEl.setAttr('title',file?file.path:'');
 }
 /** Start over with the chosen agent; the agent's process starts with the first message. */
 reset(){
  const node=this.node();if(!node)return;
  this.chat?.stop();this.rendered.clear();this.listEl.empty();
  const agent=this.agent,base=this.app.vault.adapter.getBasePath();
  this.chat=new AgentChat({spawn:node.spawn,agent,launch:{command:agent.path||agent.command,args:agent.args,env:this.env},cwd:base,
   clientInfo:{name:'rssd-obsidian',version:this.plugin.manifest.version},onChange:()=>this.schedule()});
  this.draw();
 }
 async submit(){
  const text=this.input.value.trim(),chat=this.chat;
  if(!text||!chat||chat.state==='running'||chat.state==='starting')return;
  if(!this.agent.path){new Notice(this.agent.name+' 没有安装：'+this.agent.install,10000);return;}
  const node=this.node(),file=this.work();
  const links=file?[{name:file.path,uri:node.url.pathToFileURL(node.path.join(this.app.vault.adapter.getBasePath(),file.path)).href}]:[];
  this.input.value='';this.grow();
  await chat.send(text,{links});
 }
 schedule(){if(this.timer)return;this.timer=window.setTimeout(()=>{this.timer=null;this.draw();},60);}
 /** Draw the items: one element per item, redrawn only when what it shows changed. */
 draw(){
  const chat=this.chat;if(!chat||!this.listEl)return;
  const atEnd=this.scrollEl.scrollHeight-this.scrollEl.scrollTop-this.scrollEl.clientHeight<60;
  if(!chat.items.length&&!this.listEl.childElementCount)this.listEl.createDiv({cls:'rssd-chat-empty',text:'把任务交给 '+this.agent.name+'。它在这个资料库的文件夹里工作，用的是这台电脑上它自己的登录和设置。'});
  else if(chat.items.length)this.listEl.querySelector('.rssd-chat-empty')?.remove();
  chat.items.forEach((item,index)=>{
   const key=JSON.stringify(item,(name,value)=>name==='resolve'?undefined:value);
   let entry=this.rendered.get(index);
   if(entry?.key===key)return;
   if(!entry){entry={el:this.listEl.createDiv()};this.rendered.set(index,entry);}
   entry.key=key;entry.el.empty();entry.el.className='rssd-chat-'+item.kind;
   this.drawItem(entry.el,item);
  });
  const running=chat.state==='running';
  this.button.setText(running?'停止':'发送');this.button.toggleClass('mod-warning',running);this.button.toggleClass('mod-cta',!running);
  this.button.disabled=chat.state==='starting';
  const mode=chat.mode?(chat.mode.asksFirst?'改文件和运行命令前会先问你':'模式：'+chat.mode.name+'（是否先问由它自己的设置决定）'):'';
  this.stateEl.setText(chat.items.some(item=>item.kind==='ask'&&item.answer===null)?'等你回答上面的问题':[STATE_TEXT[chat.state],mode].filter(Boolean).join(' · '));
  if(atEnd)this.scrollEl.scrollTop=this.scrollEl.scrollHeight;
 }
 drawItem(el,item){
  switch(item.kind){
   case 'user':el.createSpan({text:item.text});for(const name of item.links||[])el.createSpan({cls:'rssd-chat-link',text:'↳ '+name});break;
   case 'agent':void MarkdownRenderer.render(this.app,item.text,el,'',this.markdown);break;
   case 'thought':el.setText(item.text.split('\n').slice(-4).join('\n'));break;
   case 'note':el.setText(item.text);break;
   case 'tool':{
    el.dataset.status=item.status;
    setIcon(el.createSpan(),item.status==='failed'?'x':item.status==='completed'?'check':TOOL_ICONS[item.toolKind]||'wrench');
    el.createSpan({text:item.title});break;
   }
   case 'plan':{const list=el.createEl('ul',{cls:'rssd-chat-plan'});for(const entry of item.entries)list.createEl('li',{text:entry.text,attr:{'data-status':entry.status}});break;}
   case 'ask':{
    el.createDiv({cls:'rssd-chat-ask-title',text:item.title});
    if(item.answer!==null){el.createDiv({cls:'rssd-chat-ask-answer',text:item.answer==='cancelled'?'已取消':'你的回答：'+(item.options.find(option=>option.id===item.answer)?.name||item.answer)});break;}
    const row=el.createDiv({cls:'rssd-chat-ask-options'});
    for(const option of item.options){
     const button=row.createEl('button',{text:option.name});
     if(option.kind.startsWith('reject'))button.addClass('mod-warning');
     button.addEventListener('click',()=>this.chat?.answer(item.id,option.id));
    }
    break;
   }
   case 'error':el.createDiv({text:item.text});if(item.detail)el.createEl('pre',{text:item.detail});break;
  }
 }
}
