// The agent conversation as a tab of the main area: the conversation in the middle, the work's note and its
// previews to its right. Its look and the way a turn is drawn follow Scholay Workbench's assistant (itself measured
// from Cursor's chat): a turn is the person's message, one fold of what the agent did on the way ("Worked for 15s"),
// its last words below the fold, and a foot; the box carries the agent, its mode and its model. Here the column is
// centred at a reading width instead of filling a side panel.
// Prototype: one conversation per tab, kept only while the tab is open.
import {ItemView,MarkdownRenderer,Component,Notice,Platform,TFile,setIcon} from 'obsidian';
import {AgentChat,AGENTS,agentEnvironment,findCommand} from './agent-chat.mjs';

export const AGENT_CHAT_VIEW='rssd-agent-chat';

// Colours are proportions of the theme's text colour: text 100%, secondary 60%, tertiary 38%, rules 12%, the box's
// edge 20%, fills 6% and 8%. Body 14/22, steps and tables 13, meta 12. Radius 10, the box 12.
export const AGENT_CHAT_STYLE=`
.rssd-chat.view-content{--c-fg:var(--text-normal);--c-fg-2:color-mix(in srgb,var(--c-fg) 60%,transparent);--c-fg-3:color-mix(in srgb,var(--c-fg) 38%,transparent);--c-fg-4:color-mix(in srgb,var(--c-fg) 22%,transparent);--c-rule:color-mix(in srgb,var(--c-fg) 12%,transparent);--c-edge:color-mix(in srgb,var(--c-fg) 20%,transparent);--c-fill:color-mix(in srgb,var(--c-fg) 6%,transparent);--c-fill-2:color-mix(in srgb,var(--c-fg) 8%,transparent);--c-out:16px;--c-in:27px;--c-col:780px;
 display:flex;flex-direction:column;height:100%;padding:0;gap:0;container-type:inline-size;background:var(--background-primary);color:var(--c-fg);font-size:14px;line-height:22px;}
.rssd-chat ::-webkit-scrollbar{width:12px;}
.rssd-chat ::-webkit-scrollbar-thumb{background-color:var(--c-fill-2);border:3px solid transparent;background-clip:content-box;border-radius:0;min-height:40px;}
.rssd-chat-col{width:100%;max-width:var(--c-col);margin-left:auto;margin-right:auto;box-sizing:border-box;}
.rssd-chat-head{display:flex;align-items:center;gap:2px;height:30px;flex:none;padding:3px calc(var(--c-out) - 4px) 3px var(--c-out);margin-top:4px;}
.rssd-chat-tab{flex:0 1 auto;min-width:0;max-width:min(320px,70%);height:24px;line-height:24px;padding:0 8px;border-radius:6px;font-size:13px;background:var(--c-fill);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rssd-chat-head-space{flex:1;}
.rssd-chat .rssd-chat-head-icon{flex:none;width:24px;height:24px;padding:0;color:var(--c-fg-2);}
.rssd-chat .rssd-chat-head-icon svg{width:16px;height:16px;}
.rssd-chat-callout{flex:none;margin-top:8px;padding:8px 10px;border:1px solid color-mix(in srgb,var(--text-error) 35%,transparent);border-radius:10px;font-size:13px;line-height:20px;display:flex;flex-direction:column;gap:4px;width:calc(100% - 2*var(--c-out));max-width:calc(var(--c-col) - 2*var(--c-out));}
.rssd-chat-callout pre{margin:0;font-size:12px;line-height:18px;color:var(--c-fg-3);white-space:pre-wrap;overflow-wrap:anywhere;max-height:90px;overflow:auto;}
.rssd-chat-callout button{align-self:flex-start;}
.rssd-chat-code{display:flex;align-items:center;gap:4px;background:var(--c-fill-2);border-radius:6px;padding:2px 8px;}
.rssd-chat-code code{flex:1;overflow-x:auto;white-space:nowrap;font-size:12px;background:none;}
.rssd-chat-log{flex:1;min-height:0;overflow-y:auto;overflow-x:hidden;display:flex;flex-direction:column;padding:4px 0 24px;user-select:text;}
.rssd-turn{display:flex;flex-direction:column;flex:none;}
.rssd-turn+.rssd-turn{margin-top:24px;}
.rssd-turn>*{min-width:0;}
.rssd-turn>*:not(.rssd-message.is-user){margin-left:var(--c-in);margin-right:var(--c-in);}
.rssd-message.is-user{position:sticky;top:0;z-index:2;margin:0 var(--c-out);padding:8px 10px;background:var(--background-primary);border:1px solid var(--c-rule);border-radius:10px;box-shadow:0 -4px 0 var(--background-primary);display:flex;flex-direction:column;gap:4px;}
.rssd-message.is-user:hover{border-color:var(--c-edge);}
.rssd-message.is-user .rssd-message-text{white-space:pre-wrap;}
.rssd-message.is-user .rssd-message-text:not(.is-expanded){display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4;overflow:hidden;cursor:pointer;}
.rssd-message.is-user .rssd-message-text.is-expanded{max-height:50vh;overflow-y:auto;}
.rssd-message.is-agent{display:flex;flex-direction:column;gap:16px;}
.rssd-chat-files{display:flex;flex-wrap:wrap;gap:4px;}
.rssd-chat-file{display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 6px;border:1px solid var(--c-rule);border-radius:6px;font-size:12px;line-height:20px;color:var(--c-fg-2);max-width:100%;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;}
.rssd-chat-file svg{width:12px;height:12px;flex:none;}
.rssd-chat-work{margin-top:16px;display:flex;flex-direction:column;}
.rssd-chat-work>summary{list-style:none;cursor:pointer;display:inline-flex;align-items:center;gap:4px;font-size:13px;line-height:20px;color:var(--c-fg-2);width:fit-content;}
.rssd-chat-work>summary::-webkit-details-marker{display:none;}
.rssd-chat-work>summary::after{content:"";width:14px;height:14px;opacity:0;background-color:var(--c-fg-3);-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E") center / 14px no-repeat;transition:transform 120ms;}
.rssd-chat-work>summary:hover::after,.rssd-chat-work[open]>summary::after{opacity:1;}
.rssd-chat-work[open]>summary::after{transform:rotate(180deg);}
.rssd-chat-work:hover>summary{color:var(--c-fg);}
.rssd-chat-work.is-running>summary{animation:rssd-chat-pulse 1.6s ease-in-out infinite;}
.rssd-chat-work>:not(summary){margin-top:16px;}
.rssd-chat-work>.is-folded{display:none;}
.rssd-chat .rssd-chat-earlier{align-self:flex-start;height:auto;padding:0;background:none;border:none;box-shadow:none;font-size:13px;line-height:20px;color:var(--c-fg-3);cursor:pointer;}
.rssd-chat .rssd-chat-earlier:hover{color:var(--c-fg);}
.rssd-chat-step{font-size:13px;line-height:20px;color:var(--c-fg-3);overflow-wrap:anywhere;}
.rssd-chat-step-label{color:var(--c-fg-2);}
.rssd-chat-step.is-warning .rssd-chat-step-label{color:var(--text-warning);}
.rssd-thought>summary{list-style:none;cursor:pointer;font-size:13px;line-height:20px;color:var(--c-fg-2);}
.rssd-thought>summary::-webkit-details-marker{display:none;}
.rssd-thought-text{margin-top:8px;font-size:13px;line-height:20px;color:var(--c-fg-3);white-space:pre-wrap;overflow-wrap:anywhere;}
.rssd-tool{display:block;border:1px solid var(--c-rule);border-radius:10px;overflow:hidden;}
.rssd-tool>summary{display:flex;align-items:center;gap:8px;height:38px;padding:0 10px;cursor:pointer;list-style:none;font-size:13px;color:var(--c-fg-2);}
.rssd-tool>summary::-webkit-details-marker{display:none;}
.rssd-tool.is-empty>summary{cursor:default;}
.rssd-tool[open]:not(.is-empty)>summary{border-bottom:1px solid var(--c-rule);}
.rssd-tool-kind,.rssd-tool-state{display:inline-flex;align-items:center;flex:none;color:var(--c-fg-3);}
.rssd-tool-kind svg,.rssd-tool-state svg{width:14px;height:14px;}
.rssd-tool-title{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.rssd-tool-state.is-failed{color:var(--text-error);}
.rssd-tool-state.is-pending svg,.rssd-tool-state.is-in_progress svg,.rssd-plan-item.is-in_progress svg{animation:rssd-chat-spin 1s linear infinite;}
.rssd-tool.is-failed{border-color:color-mix(in srgb,var(--text-error) 35%,transparent);}
.rssd-tool.is-outside{border-color:color-mix(in srgb,var(--text-warning) 45%,transparent);}
.rssd-tool-body{display:flex;flex-direction:column;gap:6px;padding:8px 10px 10px;max-height:240px;overflow-y:auto;font-family:var(--font-monospace);font-size:12px;line-height:18px;color:color-mix(in srgb,var(--c-fg) 40%,transparent);}
.rssd-tool.is-empty .rssd-tool-body{display:none;}
.rssd-tool-body pre{margin:0;padding:0;background:none;white-space:pre-wrap;overflow-wrap:anywhere;font-size:12px;line-height:18px;color:inherit;}
.rssd-tool-locations{display:flex;flex-wrap:wrap;gap:4px 10px;}
.rssd-tool-location{overflow-wrap:anywhere;color:var(--c-fg-2);}
.rssd-tool-location.is-outside{color:var(--text-warning);}
.rssd-tool-input>summary{cursor:pointer;font-family:var(--font-interface);}
.rssd-chat-diff{border-radius:6px;overflow:auto;max-height:200px;color:var(--c-fg);}
.rssd-chat-diff-line{white-space:pre-wrap;overflow-wrap:anywhere;padding:0 6px;}
.rssd-chat-diff-line.is-add{background:color-mix(in srgb,var(--color-green) 14%,transparent);}
.rssd-chat-diff-line.is-remove{background:color-mix(in srgb,var(--color-red) 14%,transparent);}
.rssd-chat-diff-line.is-same{color:var(--c-fg-3);}
.rssd-chat-pill{display:inline-flex;align-items:center;height:18px;padding:0 6px;border-radius:9px;font-size:12px;background:var(--c-fill);color:var(--c-fg-2);white-space:nowrap;font-family:var(--font-interface);}
.rssd-chat-pill.is-warning,.rssd-chat-pill.is-failed{color:var(--text-warning);}
.rssd-plan{display:flex;flex-direction:column;gap:2px;font-size:13px;line-height:20px;color:var(--c-fg-2);}
.rssd-plan-item{display:flex;align-items:center;gap:6px;}
.rssd-plan-item svg{width:14px;height:14px;flex:none;}
.rssd-plan-item.is-completed{color:var(--c-fg-3);text-decoration:line-through;}
.rssd-message-text{font-size:14px;line-height:22px;color:var(--c-fg);min-width:0;overflow-wrap:anywhere;}
.rssd-message-text.is-final{margin-top:16px;}
.rssd-message-text p{margin:0 0 16px;}
.rssd-message-text>:first-child{margin-top:0;}
.rssd-message-text>:last-child,.rssd-message-text>:last-child>:last-child{margin-bottom:0;}
.rssd-message-text :is(h1,h2){font-size:17px;line-height:24px;font-weight:600;margin:24px 0 12px;}
.rssd-message-text :is(h3,h4,h5,h6){font-size:14px;line-height:22px;font-weight:600;margin:20px 0 8px;}
.rssd-message-text strong{font-weight:600;}
.rssd-message-text :is(ul,ol){margin:0 0 16px;padding-left:28px;}
.rssd-message-text li{margin:0;padding:0;line-height:22px;}
.rssd-message-text li+li{margin-top:9px;}
.rssd-message-text ul>li::marker{font-size:12px;}
.rssd-message-text :not(pre)>code{overflow-wrap:anywhere;word-break:break-all;font-family:var(--font-monospace);font-size:12px;line-height:18px;padding:1px 4px;border-radius:4px;background:var(--c-fill-2);color:var(--c-fg);}
.rssd-message-text pre{position:relative;max-width:100%;overflow-x:auto;white-space:pre;margin:0 0 16px;padding:10px;border:1px solid var(--c-rule);border-radius:10px;background:transparent;font-size:12px;line-height:18px;}
.rssd-message-text pre>code{white-space:pre;}
.rssd-message-text pre .copy-code-button{position:absolute;top:6px;right:6px;margin:0;width:22px;height:22px;padding:0;display:flex;align-items:center;justify-content:center;border-radius:6px;background:var(--background-primary);box-shadow:none;color:var(--c-fg-3);opacity:0;transition:opacity 120ms;}
.rssd-message-text pre:hover .copy-code-button{opacity:1;}
.rssd-message-text table{width:100%;margin:0 0 16px;border-collapse:separate;border-spacing:0;border:1px solid var(--c-rule);border-radius:10px;overflow:hidden;font-size:13px;line-height:18px;}
.rssd-message-text :is(th,td){overflow-wrap:break-word;min-width:3em;padding:8px 11px;border:none;border-top:1px solid var(--c-rule);text-align:left;background:transparent;}
.rssd-message-text :is(th,td)+:is(th,td){border-left:1px solid var(--c-rule);}
.rssd-message-text thead tr:first-child>*{border-top:none;}
.rssd-message-text th{font-weight:600;}
.rssd-message-text a{color:var(--c-fg);text-decoration:underline;text-decoration-color:var(--c-fg-3);text-underline-offset:2px;}
.rssd-message-text blockquote{margin:0 0 16px;padding-left:12px;border-left:2px solid var(--c-rule);color:var(--c-fg-2);}
.rssd-turn-foot{margin-top:8px;height:24px;display:flex;align-items:center;gap:4px;font-size:12px;color:var(--c-fg-2);margin-left:calc(var(--c-in) - 4px)!important;}
.rssd-chat .rssd-turn-foot .clickable-icon{width:22px;height:22px;padding:0;color:var(--c-fg-3);}
.rssd-turn-foot .clickable-icon svg{width:14px;height:14px;}
.rssd-turn-time{margin-left:4px;}
.rssd-chat-note{font-size:13px;line-height:20px;color:var(--c-fg-3);margin-top:12px;white-space:pre-wrap;overflow-wrap:anywhere;}
.rssd-chat-note.is-warning{color:var(--text-warning);}
.rssd-chat-note pre{margin:4px 0 0;font-size:12px;line-height:18px;color:var(--c-fg-3);white-space:pre-wrap;max-height:120px;overflow:auto;background:none;padding:0;}
.rssd-chat-card{margin-top:16px;border:1px solid var(--c-edge);border-radius:10px;padding:10px;font-size:13px;line-height:20px;display:flex;flex-direction:column;gap:8px;}
.rssd-chat-card-head{display:flex;align-items:center;gap:6px;color:var(--c-fg);font-weight:500;overflow-wrap:anywhere;}
.rssd-chat-card-head svg{width:14px;height:14px;flex:none;color:var(--c-fg-3);}
.rssd-chat-card-actions{display:flex;flex-wrap:wrap;gap:6px;}
.rssd-chat .rssd-chat-card-actions button{height:24px;padding:0 8px;border-radius:6px;font-size:12px;font-weight:500;box-shadow:none;background:var(--c-fill-2);color:var(--c-fg);}
.rssd-chat .rssd-chat-card-actions button.is-main{background:var(--c-fg);color:var(--background-primary);}
.rssd-chat .rssd-chat-card-actions button:hover{filter:brightness(1.1);}
.rssd-typing{display:inline-flex;align-items:center;gap:4px;padding:4px 0;margin-top:12px;}
.rssd-typing>span{width:6px;height:6px;border-radius:50%;background:var(--c-fg-3);animation:rssd-chat-bounce 1.2s infinite ease-in-out;}
.rssd-typing>span:nth-child(2){animation-delay:.15s;}
.rssd-typing>span:nth-child(3){animation-delay:.3s;}
.rssd-chat-welcome{margin:auto;max-width:30em;display:flex;flex-direction:column;align-items:center;gap:8px;text-align:center;padding:24px var(--c-in);}
.rssd-chat-welcome-icon{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--c-fill-2);color:var(--c-fg-2);}
.rssd-chat-welcome-icon svg{width:18px;height:18px;}
.rssd-chat-welcome-title{font-size:14px;line-height:22px;font-weight:600;}
.rssd-chat-welcome-meta{font-size:12px;line-height:18px;color:var(--c-fg-3);}
.rssd-chat-suggestions{display:flex;flex-direction:column;gap:4px;width:100%;margin-top:8px;}
.rssd-chat .rssd-chat-suggestion{height:auto;min-height:32px;white-space:normal;text-align:left;justify-content:flex-start;padding:6px 10px;border:1px solid var(--c-rule);border-radius:10px;background:transparent;box-shadow:none;font-size:13px;line-height:20px;color:var(--c-fg-2);}
.rssd-chat .rssd-chat-suggestion:hover{color:var(--c-fg);border-color:var(--c-edge);background:transparent;}
.rssd-chat-composer{flex:none;padding:0 var(--c-out) 34px;}
.rssd-chat-input{display:flex;flex-direction:column;padding:10px 10px 8px 11px;border:1px solid var(--c-edge);border-radius:12px;background:var(--background-primary);}
.rssd-chat-input:focus-within{border-color:color-mix(in srgb,var(--c-fg) 30%,transparent);}
.rssd-chat-context{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;}
.rssd-chat-context:empty{display:none;}
.rssd-chat .rssd-chat-input textarea{border:none;box-shadow:none;background:transparent;resize:none;padding:0 0 0 1px;min-height:22px;max-height:260px;font-size:14px;line-height:22px;color:var(--c-fg);}
.rssd-chat .rssd-chat-input textarea:focus{box-shadow:none;}
.rssd-chat .rssd-chat-input textarea::placeholder{color:var(--c-fg-4);}
.rssd-chat-input-bar{display:flex;align-items:flex-end;gap:6px;margin-top:12px;min-height:22px;}
.rssd-chat-picks{flex:1 1 auto;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px 2px;}
.rssd-chat-pick{position:relative;display:inline-flex;align-items:center;height:20px;min-width:0;flex:none;max-width:100%;color:color-mix(in srgb,var(--c-fg) 74%,transparent);border-radius:10px;}
.rssd-chat-pick:hover{color:var(--c-fg);}
.rssd-chat-pick.is-pill{background:var(--c-fill);padding:0 6px 0 5px;gap:5px;}
.rssd-chat-pick.is-label{padding:0 4px;font-size:12px;color:var(--c-fg-3);white-space:nowrap;}
.rssd-chat .rssd-chat-pick select{appearance:none;-webkit-appearance:none;border:none;box-shadow:none;background:transparent;height:20px;min-width:2.5em;max-width:11em;padding:0 14px 0 4px;margin:0;font-size:12px;line-height:20px;color:inherit;text-overflow:ellipsis;cursor:pointer;field-sizing:content;}
.rssd-chat .rssd-chat-pick.is-pill select{padding-left:0;}
.rssd-chat-chevron{position:absolute;right:2px;display:inline-flex;pointer-events:none;color:var(--c-fg-3);}
.rssd-chat-pick.is-pill .rssd-chat-chevron{right:5px;}
.rssd-chat-chevron svg{width:11px;height:11px;}
.rssd-chat-pick-mark{position:relative;display:inline-flex;width:14px;height:14px;flex:none;}
.rssd-chat-pick-mark svg{width:14px;height:14px;}
.rssd-chat-dot{position:absolute;right:-2px;bottom:-2px;width:6px;height:6px;border-radius:50%;background:var(--text-faint);box-shadow:0 0 0 1.5px var(--background-primary);}
.rssd-chat-dot.is-ok{background:var(--color-green);}
.rssd-chat-dot.is-down{background:var(--color-red);}
.rssd-chat-dot.is-checking{background:var(--color-yellow);animation:rssd-chat-pulse 1.2s ease-in-out infinite;}
.rssd-chat-bar-end{flex:none;display:flex;align-items:center;gap:4px;height:22px;}
.rssd-chat .rssd-chat-send{flex:none;width:22px;height:22px;padding:0;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;background:var(--c-fg);color:var(--background-primary);box-shadow:none;}
.rssd-chat .rssd-chat-send svg{width:14px;height:14px;stroke-width:2.5;}
.rssd-chat .rssd-chat-send:disabled{background:var(--c-fill-2);color:var(--c-fg-3);opacity:1;}
.rssd-chat .rssd-chat-send.is-stop{background:var(--c-fill-2);color:var(--c-fg);}
.rssd-chat .rssd-chat-send.is-stop svg{width:10px;height:10px;fill:currentColor;}
@container (max-width:360px){.rssd-chat.view-content{--c-in:16px;--c-out:10px;}}
@keyframes rssd-chat-spin{to{transform:rotate(360deg);}}
@keyframes rssd-chat-pulse{50%{opacity:.35;}}
@keyframes rssd-chat-bounce{0%,80%,100%{transform:translateY(0);opacity:.4;}40%{transform:translateY(-4px);opacity:1;}}
`;

const TOOL_ICONS={read:'file-text',edit:'pencil',delete:'trash',move:'move',search:'search',execute:'terminal',think:'brain',fetch:'globe',switch_mode:'toggle-left'};
const SUGGESTIONS=['总结我打开的这篇作品的论点，不要改文件','检查这篇作品的参考文献：哪些没有链接，哪些在正文里没有被引用？','给这篇作品提三条修改建议，不要改文件','把我打开的这篇作品的摘要改得更具体，改之前先给我看'];
/** A permission's answers in the reader's language; "always" keeps the agent's own words, which say what it covers. */
const OPTION_TEXT={allow_once:'允许',allow_always:'本次对话都允许',reject_once:'拒绝',reject_always:'始终拒绝'};
const ago=at=>{const s=Math.max(0,Math.round((Date.now()-at)/1000));return s<60?'刚刚':s<3600?Math.floor(s/60)+' 分钟前':s<86400?Math.floor(s/3600)+' 小时前':Math.floor(s/86400)+' 天前';};

/** The lines two texts differ by, with the lines around them: [{kind: ' ' | '-' | '+', text}]. */
export function lineDiff(before,after,limit=400){
 const a=String(before??'').split('\n'),b=String(after??'').split('\n');
 let head=0;while(head<a.length&&head<b.length&&a[head]===b[head])head++;
 let tail=0;while(tail<a.length-head&&tail<b.length-head&&a[a.length-1-tail]===b[b.length-1-tail])tail++;
 const same=lines=>lines.map(text=>({kind:' ',text}));
 return [...same(a.slice(Math.max(0,head-2),head)),...a.slice(head,a.length-tail).map(text=>({kind:'-',text})),...b.slice(head,b.length-tail).map(text=>({kind:'+',text})),...same(a.slice(a.length-tail,a.length-tail+2))].slice(0,limit);
}

export class AgentChatView extends ItemView{
 constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.chat=null;this.turnEls=[];this.folds=new Map();this.expanded=new Set();this.unfolded=new Set();this.timer=null;this.seq=0;}
 getViewType(){return AGENT_CHAT_VIEW;}
 getDisplayText(){return '智能体';}
 getIcon(){return 'bot';}
 /** Node in Obsidian's window; absent on a phone or tablet. */
 node(){
  try{const load=window.require;if(Platform.isMobile||typeof load!=='function')return null;return {spawn:load('child_process').spawn,fs:load('fs'),path:load('path'),os:load('os'),url:load('url')};}catch{return null;}
 }
 base(){return this.app.vault.adapter.getBasePath();}
 async onOpen(){
  const el=this.contentEl;el.empty();el.addClass('rssd-chat');
  this.markdown=new Component();this.addChild(this.markdown);
  const node=this.node();
  if(!node){el.createDiv({cls:'rssd-chat-welcome'}).createDiv({cls:'rssd-chat-welcome-meta',text:'智能体对话只能在电脑上使用。'});return;}
  this.env=agentEnvironment({env:process.env,home:node.os.homedir(),delimiter:node.path.delimiter,platform:process.platform});
  const isFile=path=>{try{return node.fs.statSync(path).isFile();}catch{return false;}};
  this.agents=AGENTS.map(agent=>({...agent,path:findCommand(agent.command,{env:this.env,isFile,join:node.path.join,delimiter:node.path.delimiter,platform:process.platform})}));
  const saved=this.plugin.settings.chatAgent;
  this.agent=this.agents.find(agent=>agent.id===saved&&agent.path)||this.agents.find(agent=>agent.path)||this.agents[0];

  // Head: the conversation's name, then New.
  const head=el.createDiv({cls:'rssd-chat-head rssd-chat-col'});
  this.nameEl=head.createDiv({cls:'rssd-chat-tab'});head.createDiv({cls:'rssd-chat-head-space'});
  const fresh=head.createEl('button',{cls:'clickable-icon rssd-chat-head-icon',attr:{'aria-label':'新对话'}});setIcon(fresh,'plus');
  fresh.addEventListener('click',()=>this.reset());
  this.bannerEl=el.createDiv({cls:'rssd-chat-callout rssd-chat-col'});this.bannerEl.hide();
  this.logEl=el.createDiv({cls:'rssd-chat-log'});

  // The box: what goes with the turn, the text, then the agent, its mode and its model, and Send.
  const composer=el.createDiv({cls:'rssd-chat-composer rssd-chat-col'}),box=composer.createDiv({cls:'rssd-chat-input'});
  this.contextEl=box.createDiv({cls:'rssd-chat-context'});
  this.input=box.createEl('textarea',{attr:{rows:'1',placeholder:'交给智能体的任务…（⌘↩ 换行）'}});
  this.input.addEventListener('input',()=>this.grow());
  this.input.addEventListener('keydown',event=>{
   if(event.key!=='Enter'||event.isComposing||event.keyCode===229)return;
   if(event.metaKey||event.ctrlKey){event.preventDefault();this.input.setRangeText('\n',this.input.selectionStart,this.input.selectionEnd,'end');this.grow();}
   else if(!event.shiftKey&&!event.altKey){event.preventDefault();void this.submit();}
  });
  const bar=box.createDiv({cls:'rssd-chat-input-bar'});
  this.picksEl=bar.createDiv({cls:'rssd-chat-picks'});
  const end=bar.createDiv({cls:'rssd-chat-bar-end'});
  this.stopEl=end.createEl('button',{cls:'rssd-chat-send is-stop',attr:{'aria-label':'停止'}});setIcon(this.stopEl,'square');
  this.stopEl.addEventListener('click',()=>this.chat?.cancel());
  this.sendEl=end.createEl('button',{cls:'rssd-chat-send',attr:{'aria-label':'发送'}});setIcon(this.sendEl,'arrow-up');
  this.sendEl.addEventListener('click',()=>void this.submit());
  this.registerEvent(this.app.workspace.on('active-leaf-change',()=>this.paintContext()));
  this.registerEvent(this.app.workspace.on('file-open',()=>this.paintContext()));
  this.reset();
 }
 async onClose(){window.clearTimeout(this.timer);this.chat?.stop();this.chat=null;}
 grow(){this.input.style.height='auto';this.input.style.height=Math.min(this.input.scrollHeight,260)+'px';}
 /** The work the next message points the agent at: the one in front, or the one last opened from the list. */
 work(){return this.plugin.currentWork?.()||null;}
 paintContext(){
  if(!this.contextEl)return;
  const file=this.work(),key=file?.path||'';if(this.contextKey===key)return;
  this.contextKey=key;this.contextEl.empty();if(!file)return;
  const chip=this.contextEl.createSpan({cls:'rssd-chat-file',attr:{title:'随这条消息发给智能体：'+file.path}});
  setIcon(chip.createSpan(),'file-text');chip.createSpan({text:this.fileTitle(file.path)});
 }
 /** What a file chip reads: the work's title for a work note, else the file's name. */
 fileTitle(path){
  const file=this.app.vault.getAbstractFileByPath(path);
  return (file instanceof TFile&&this.plugin.workLabel?.(file)?.title)||(file instanceof TFile?file.basename:String(path).split('/').pop());
 }
 /** Start over with the chosen agent. The agent is started at once, to show whether it answers and what it offers. */
 reset(){
  const node=this.node();if(!node)return;
  this.chat?.stop();this.turnEls=[];this.folds.clear();this.expanded.clear();this.unfolded.clear();this.logEl.empty();this.picksKey=null;this.contextKey=null;
  const agent=this.agent;
  const chat=this.chat=new AgentChat({spawn:node.spawn,agent,launch:{command:agent.path||agent.command,args:agent.args,env:this.env},cwd:this.base(),
   clientInfo:{name:'rssd-obsidian',version:this.plugin.manifest.version},onChange:()=>{if(this.chat===chat)this.schedule();}});
  this.checked=null;
  if(agent.path)void chat.check().then(ok=>{if(this.chat===chat){this.checked=ok;this.schedule();}});
  else{chat.problem={text:agent.name+' 没有安装。',detail:'',missing:true};this.checked=false;}
  this.draw();this.paintContext();
 }
 async submit(){
  const text=this.input.value.trim(),chat=this.chat;
  if(!text||!chat||chat.busy||!this.agent.path)return;
  const node=this.node(),file=this.work();
  const links=file?[{name:file.path,uri:node.url.pathToFileURL(node.path.join(this.base(),file.path)).href}]:[];
  this.input.value='';this.grow();this.stick=true;
  await chat.send(text,{links});
 }
 schedule(){if(this.timer)return;this.timer=window.setTimeout(()=>{this.timer=null;this.draw();},80);}
 /** A path as the reader knows it: inside the vault, from the vault's folder. */
 label(path){const base=this.base();return path===base?'.':path.startsWith(base+'/')?path.slice(base.length+1):path;}
 outside(path){return path.startsWith('/')&&!(path===this.base()||path.startsWith(this.base()+'/'));}
 /** Open a file the agent named: beside the conversation when it is in the vault, otherwise say where it is. */
 async openPath(path,line){
  if(this.outside(path)){new Notice('在资料库之外：'+path);return;}
  const file=this.app.vault.getAbstractFileByPath(this.label(path));
  if(!(file instanceof TFile)){new Notice('文件不存在：'+this.label(path));return;}
  if(this.plugin.isWork?.(file)){await this.plugin.openWorkFile(file);return;}
  const leaf=this.plugin.previewTab?.()||this.app.workspace.getLeaf('tab');
  await leaf.openFile(file,{active:true,...(line?{eState:{line:Math.max(0,line-1)}}:{})});
 }
 keepFold(details,key,open){
  if(this.folds.has(key)?this.folds.get(key):open)details.setAttr('open','');
  details.addEventListener('toggle',()=>this.folds.set(key,details.open));
 }

 draw(){
  const chat=this.chat;if(!chat||!this.logEl)return;
  const first=chat.items.find(item=>item.kind==='user');
  this.nameEl.setText(first?first.text.split('\n')[0].slice(0,40):'新对话');
  this.drawBanner();this.drawPicks();
  const running=chat.state==='running'||chat.busy;
  this.stopEl.toggle(running);this.sendEl.toggle(!running);
  this.sendEl.disabled=!this.agent.path||this.checked===false;
  void this.drawLog();
 }
 drawBanner(){
  const el=this.bannerEl,problem=this.chat.problem,key=problem?JSON.stringify(problem):'';
  if(this.bannerKey===key)return;this.bannerKey=key;el.empty();el.toggle(!!problem);if(!problem)return;
  el.createDiv({text:this.agent.name+(problem.missing?' 没有安装':problem.signedOut?' 没有登录':' 没有响应')});
  // What to run in a terminal, with a button to copy it; any other failure is shown as the agent said it.
  const run=problem.missing?this.agent.install:problem.signedOut?this.agent.login:'';
  if(run){
   el.createDiv({text:problem.missing?'在终端里安装它的 ACP 命令，然后重试：':'在终端里登录，然后重试：'});
   const code=el.createDiv({cls:'rssd-chat-code'});code.createEl('code',{text:run});
   const copy=code.createEl('button',{cls:'clickable-icon',attr:{'aria-label':'复制'}});setIcon(copy,'copy');
   copy.addEventListener('click',()=>void navigator.clipboard.writeText(run).then(()=>new Notice('已复制')));
  }else el.createEl('pre',{text:[problem.text,problem.detail.slice(-300)].filter(Boolean).join('\n')});
  el.createEl('button',{text:'重试'}).addEventListener('click',()=>this.retry());
 }
 /** Look for the agents again (one may have been installed since) and start over. */
 retry(){
  const node=this.node(),isFile=path=>{try{return node.fs.statSync(path).isFile();}catch{return false;}};
  for(const agent of this.agents)agent.path=findCommand(agent.command,{env:this.env,isFile,join:node.path.join,delimiter:node.path.delimiter,platform:process.platform});
  this.reset();
 }
 /** The agent, with its state as a dot; the mode it is in; then its own options (model, reasoning level). */
 drawPicks(){
  const chat=this.chat,state=this.checked===null?'checking':this.checked&&!chat.problem?'ok':'down';
  const key=JSON.stringify([this.agent.id,state,chat.mode,chat.config,chat.busy]);
  if(this.picksKey===key||this.picksEl.contains(document.activeElement))return;
  this.picksKey=key;const bar=this.picksEl;bar.empty();
  const chevron=wrap=>setIcon(wrap.createSpan({cls:'rssd-chat-chevron'}),'chevron-down');
  const pill=bar.createDiv({cls:'rssd-chat-pick is-pill'}),mark=pill.createSpan({cls:'rssd-chat-pick-mark'});
  setIcon(mark,'bot');
  mark.createSpan({cls:'rssd-chat-dot is-'+state,attr:{'aria-label':state==='checking'?'正在启动智能体…':state==='ok'?'已连接：'+[chat.info?.title||chat.info?.name,chat.info?.version].filter(Boolean).join(' '):'没有响应'}});
  const pick=pill.createEl('select',{attr:{'aria-label':'智能体'}});
  for(const agent of this.agents)pick.createEl('option',{value:agent.id,text:agent.name+(agent.path?'':'（未安装）')});
  pick.value=this.agent.id;pick.disabled=chat.busy;
  pick.addEventListener('change',async()=>{this.agent=this.agents.find(agent=>agent.id===pick.value);this.plugin.settings.chatAgent=this.agent.id;await this.plugin.saveSettings();pick.blur();this.reset();});
  chevron(pill);
  if(chat.mode)bar.createSpan({cls:'rssd-chat-pick is-label',text:chat.mode.asksFirst?'先问再做':chat.mode.name,
   attr:{title:chat.mode.asksFirst?'模式：'+chat.mode.name+'。改文件和运行命令前会先问你。':'模式：'+chat.mode.name+'。是否先问由这个智能体自己的设置决定。'}});
  for(const option of chat.config){
   if(!['model','thought_level'].includes(option.category)||option.values.length<2)continue;
   const wrap=bar.createDiv({cls:'rssd-chat-pick'}),select=wrap.createEl('select',{attr:{'aria-label':option.name}});
   for(const value of option.values)select.createEl('option',{value:value.value,text:value.name});
   select.value=option.current??'';select.disabled=chat.busy;
   select.title=option.name+'：'+(option.values.find(value=>value.value===select.value)?.name||select.value);
   select.addEventListener('change',()=>{select.blur();void chat.setConfig(option.id,select.value).catch(error=>new Notice('没有改成：'+error.message));});
   chevron(wrap);
  }
 }
 /** Draw the turns: a turn is drawn again only when what it shows changed, and swapped in whole when ready. */
 async drawLog(){
  const chat=this.chat,log=this.logEl,seq=++this.seq;
  const atEnd=this.stick||log.scrollHeight-log.scrollTop-log.clientHeight<80;this.stick=false;
  if(!chat.turns.length){
   if(!log.querySelector('.rssd-chat-welcome')){log.empty();this.turnEls=[];this.drawWelcome(log);}
   return;
  }
  log.querySelector('.rssd-chat-welcome')?.remove();
  for(let index=0;index<chat.turns.length;index++){
   const turn=chat.turns[index],items=chat.items.filter(item=>item.turn===index);
   const key=JSON.stringify([turn.state,turn.endedAt,items],(name,value)=>name==='resolve'?undefined:value);
   const held=this.turnEls[index];if(held?.key===key)continue;
   const el=createDiv({cls:'rssd-turn rssd-chat-col'});
   await this.drawTurn(el,turn,items,index);
   if(seq!==this.seq||this.chat!==chat)return;
   if(held)held.el.replaceWith(el);else log.appendChild(el);
   this.turnEls[index]={key,el};
  }
  if(atEnd)log.scrollTop=log.scrollHeight;
 }
 drawWelcome(log){
  const welcome=log.createDiv({cls:'rssd-chat-welcome'});
  setIcon(welcome.createDiv({cls:'rssd-chat-welcome-icon'}),'bot');
  welcome.createDiv({cls:'rssd-chat-welcome-title',text:'把任务交给 '+this.agent.name});
  welcome.createDiv({cls:'rssd-chat-welcome-meta',text:'它在这个资料库的文件夹里工作，用的是这台电脑上它自己的登录和设置。打开的作品会随消息一起发给它。'});
  const list=welcome.createDiv({cls:'rssd-chat-suggestions'});
  for(const text of SUGGESTIONS)list.createEl('button',{cls:'rssd-chat-suggestion',text}).addEventListener('click',()=>{this.input.value=text;this.grow();this.input.focus();});
 }
 /** One turn: the person's message, what the agent did on the way in one fold, its last words, and how the turn ended. */
 async drawTurn(turnEl,turn,items,index){
  const running=turn.state==='running';
  let work=null,reply=null,thoughtEl=null,planEl=null,lastText=null,thoughts=0;
  const asks=[],errors=[];
  const workEl=()=>{if(!work){work=turnEl.createEl('details',{cls:'rssd-chat-work'});work.createEl('summary');}return work;};
  const replyEl=()=>{if(!reply||reply.parentElement!==work)reply=workEl().createDiv({cls:'rssd-message is-agent'});return reply;};
  const step=(label,detail,warning=false)=>{
   const el=workEl().createDiv({cls:'rssd-chat-step'+(warning?' is-warning':'')});
   el.createSpan({cls:'rssd-chat-step-label',text:label});if(detail)el.createSpan({text:' '+detail});
   reply=null;thoughtEl=null;
  };
  for(const item of items){
   switch(item.kind){
    case 'user':{
     const box=turnEl.createDiv({cls:'rssd-message is-user'}),said=box.createDiv({cls:'rssd-message-text',text:item.text}),id=String(index);
     // A long message shows its first lines, above all while it stays at the top; a click unfolds it.
     said.toggleClass('is-expanded',this.expanded.has(id));
     said.addEventListener('click',()=>{if(window.getSelection()?.toString())return;this.expanded.has(id)?this.expanded.delete(id):this.expanded.add(id);said.toggleClass('is-expanded',this.expanded.has(id));});
     if(item.links?.length){
      const files=box.createDiv({cls:'rssd-chat-files'});
      for(const name of item.links){const chip=files.createSpan({cls:'rssd-chat-file',attr:{title:name}});setIcon(chip.createSpan(),'file-text');chip.createSpan({text:this.fileTitle(name)});}
     }
     break;
    }
    // Thoughts with only tool calls between them are one "Thought".
    case 'thought':
     if(thoughtEl)thoughtEl.appendText('\n\n'+item.text);
     else{const details=replyEl().createEl('details',{cls:'rssd-thought'});details.createEl('summary',{text:'思考'});this.keepFold(details,index+':thought:'+(++thoughts),false);thoughtEl=details.createDiv({cls:'rssd-thought-text',text:item.text});}
     break;
    case 'agent':{
     thoughtEl=null;
     const body=replyEl().createDiv({cls:'rssd-message-text'});
     await MarkdownRenderer.render(this.app,item.text,body,'',this.markdown);
     lastText={el:body,text:item.text};break;
    }
    case 'tool':{
     const el=workEl().createEl('details',{cls:'rssd-tool'});reply=null;
     this.drawTool(el,item);this.keepFold(el,index+':tool:'+item.id,false);break;
    }
    // A turn shows its latest plan only.
    case 'plan':{
     planEl?.remove();planEl=workEl().createDiv({cls:'rssd-plan'});reply=null;thoughtEl=null;
     for(const entry of item.entries){
      const row=planEl.createDiv({cls:'rssd-plan-item is-'+entry.status});
      setIcon(row.createSpan(),entry.status==='completed'?'check-circle-2':entry.status==='in_progress'?'loader':'circle');row.createSpan({text:entry.text});
     }
     break;
    }
    case 'ask':
     if(item.answer===null)asks.push(item);
     else{const chosen=item.options.find(option=>option.id===item.answer);step(this.cleanTitle(item.title),item.answer==='cancelled'?'已取消':'你的回答：'+this.optionText(chosen),item.answer==='cancelled'||!!chosen?.kind.startsWith('reject'));}
     break;
    case 'note':if(item.text!=='Stopped.')step(item.text,'',true);break;
    case 'error':errors.push(item);break;
   }
  }
  // The last words stand below the fold once the turn has ended.
  const final=!running?lastText:null;
  if(final){const parent=final.el.parentElement;turnEl.appendChild(final.el);final.el.addClass('is-final');if(parent&&!parent.childElementCount)parent.remove();}
  if(work){
   const summary=work.querySelector('summary');
   if(work.childElementCount<=1)work.remove();
   else if(running){
    work.addClass('is-running');summary.setText('正在处理');this.keepFold(work,index+':work:running',true);
    // While it runs only the latest steps show; the earlier ones wait behind one line.
    const steps=Array.from(work.children).filter(child=>child.tagName!=='SUMMARY'),hidden=steps.length-4;
    if(hidden>1&&!this.unfolded.has(index)){
     for(const child of steps.slice(0,hidden))child.addClass('is-folded');
     const more=createEl('button',{cls:'rssd-chat-earlier',text:'前面还有 '+hidden+' 步'});
     more.addEventListener('click',()=>{this.unfolded.add(index);for(const child of steps)child.removeClass('is-folded');more.remove();});
     summary.insertAdjacentElement('afterend',more);
    }
   }else{
    const seconds=turn.endedAt?Math.max(1,Math.round((turn.endedAt-turn.startedAt)/1000)):null;
    summary.setText(seconds?'处理了 '+seconds+' 秒':'处理完成');this.keepFold(work,index+':work',false);
   }
  }
  // A question waits in the open, under what led to it.
  for(const ask of asks){
   const card=turnEl.createDiv({cls:'rssd-chat-card'}),head=card.createDiv({cls:'rssd-chat-card-head'});
   setIcon(head.createSpan(),'shield-question');head.createSpan({text:this.cleanTitle(ask.title)});
   const row=card.createDiv({cls:'rssd-chat-card-actions'});
   for(const option of ask.options){
    const button=row.createEl('button',{text:this.optionText(option),attr:{title:option.name}});
    if(option.kind==='allow_once')button.addClass('is-main');
    button.addEventListener('click',()=>this.chat?.answer(ask.id,option.id));
   }
  }
  if(running){
   if(!asks.length){const typing=turnEl.createDiv({cls:'rssd-typing',attr:{'aria-label':'正在处理…'}});for(let i=0;i<3;i++)typing.createSpan();}
   return;
  }
  // Under the last words: copy them, how the turn ended when it did not complete, and when.
  const foot=turnEl.createDiv({cls:'rssd-turn-foot'});
  if(final){
   const copy=foot.createEl('button',{cls:'clickable-icon',attr:{'aria-label':'复制'}});setIcon(copy,'copy');
   copy.addEventListener('click',()=>void navigator.clipboard.writeText(final.text).then(()=>new Notice('已复制')));
  }
  if(turn.state!=='completed')foot.createSpan({cls:'rssd-chat-pill is-'+turn.state,text:turn.state==='stopped'?'已停止':'失败'});
  if(turn.endedAt)foot.createSpan({cls:'rssd-turn-time',text:ago(turn.endedAt),attr:{title:new Date(turn.endedAt).toLocaleString()}});
  for(const error of errors){const note=turnEl.createDiv({cls:'rssd-chat-note is-warning',text:error.text});if(error.detail)note.createEl('pre',{text:error.detail.slice(-600)});}
 }
 optionText(option){return option?OPTION_TEXT[option.kind]||option.name:'';}
 /** A call's title without the vault's own folder in it: `cd "<vault>" && ls` reads `ls`. */
 cleanTitle(title){
  const base=this.base();
  return String(title||'').split('cd "'+base+'" && ').join('').split("cd '"+base+"' && ").join('').split('cd '+base+' && ').join('').split('cd '+base+'; ').join('').split(base+'/').join('').split(base).join('.');
 }
 /** A tool call as a card: its kind, its title and its state; opened, the files it reached, what it returned, its input. */
 drawTool(el,item){
  const outside=(item.locations||[]).some(place=>this.outside(place.path));
  const summary=el.createEl('summary');
  setIcon(summary.createSpan({cls:'rssd-tool-kind'}),TOOL_ICONS[item.toolKind]||'wrench');
  summary.createSpan({cls:'rssd-tool-title',text:this.cleanTitle(item.title)||'工具调用',attr:{title:item.title}});
  if(outside)summary.createSpan({cls:'rssd-chat-pill is-warning',text:'资料库之外'});
  setIcon(summary.createSpan({cls:'rssd-tool-state is-'+item.status}),item.status==='completed'?'check':item.status==='failed'?'x':'loader');
  const body=el.createDiv({cls:'rssd-tool-body'});
  if(item.locations?.length){
   const where=body.createDiv({cls:'rssd-tool-locations'});
   for(const place of item.locations.slice(0,12)){
    const link=where.createEl('a',{cls:'rssd-tool-location'+(this.outside(place.path)?' is-outside':''),text:this.label(place.path)+(place.line?':'+place.line:''),href:'#'});
    link.addEventListener('click',event=>{event.preventDefault();void this.openPath(place.path,place.line);});
   }
  }
  for(const block of (item.content||[]).slice(0,20)){
   if(block?.type==='diff'){
    const diff=body.createDiv({cls:'rssd-chat-diff'});
    for(const line of lineDiff(block.oldText,block.newText))diff.createDiv({cls:'rssd-chat-diff-line '+(line.kind==='+'?'is-add':line.kind==='-'?'is-remove':'is-same'),text:line.kind+' '+line.text});
   }else{
    const content=block?.type==='content'?block.content:block;
    if(content?.type==='text'&&content.text)body.createEl('pre',{text:String(content.text).slice(0,6000)});
   }
  }
  if(item.input!=null&&!(typeof item.input==='object'&&!Object.keys(item.input).length)){
   const details=body.createEl('details',{cls:'rssd-tool-input'});details.createEl('summary',{text:'输入'});
   details.createEl('pre',{text:JSON.stringify(item.input,null,1).slice(0,6000)});
  }
  el.toggleClass('is-failed',item.status==='failed');el.toggleClass('is-outside',outside);el.toggleClass('is-empty',!body.childElementCount);
 }
}
