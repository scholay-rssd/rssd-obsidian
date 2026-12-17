import {ItemView,Platform} from 'obsidian';
import {CENTER_VIEW,CENTER_PARTITION,centerPageUrl,embeddedLanding,obsidianTheme,themeScript,browserUserAgent} from './center-page.mjs';

const STYLE=`.rssd-center-view{padding:0!important;overflow:hidden}
.rssd-center-view webview{display:flex;width:100%;height:100%;border:0}
.rssd-center-view .rssd-center-away{padding:var(--size-4-4)}`;

/**
 * The Center's work centre in an Obsidian tab: the same pages as in a browser, drawn for Obsidian
 * (center-page.mjs). Desktop only: a phone has no web view, and its commands open the browser instead.
 */
export class CenterView extends ItemView{
 constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.screen='';this.workspaceId='';this.webview=null;this.shown='';}
 getViewType(){return CENTER_VIEW;}
 getDisplayText(){return 'RSSD Center';}
 getIcon(){return 'layout-dashboard';}
 getState(){return {...super.getState(),screen:this.screen,workspaceId:this.workspaceId};}
 async setState(state,result){
  this.screen=typeof state?.screen==='string'?state.screen:'';this.workspaceId=typeof state?.workspaceId==='string'?state.workspaceId:'';
  await super.setState(state,result);this.show();
 }
 async onOpen(){
  this.contentEl.addClass('rssd-center-view');
  this.addAction('external-link','Open in the browser',()=>{try{window.open(this.address(false));}catch{}});
  this.addAction('rotate-cw','Reload',()=>this.webview?.reload());
  this.registerEvent(this.app.workspace.on('css-change',()=>this.sendTheme()));
  // A restored or new tab gets its screen from setState right after this; show the overview if none comes.
  window.setTimeout(()=>{if(!this.shown)this.show();},0);
 }
 async onClose(){this.webview?.remove();this.webview=null;this.shown='';}
 mode(){return document.body.classList.contains('theme-dark')?'dark':'light';}
 address(embed=true){return centerPageUrl(this.plugin.centerAddress(),{screen:this.screen,workspaceId:this.workspaceId,mode:this.mode(),embed});}
 show(){
  const el=this.contentEl;let url;
  try{url=this.address();}catch(error){this.away(error.message);return;}
  if(Platform.isMobile){this.away('The Center opens in a tab on a computer. Here it opens in the browser.',true);return;}
  if(url===this.shown&&this.webview)return;
  this.shown=url;
  if(this.webview){this.webview.loadURL(url).catch(()=>{});return;}
  el.empty();el.createEl('style',{text:STYLE});
  const webview=el.createEl('webview',{attr:{partition:CENTER_PARTITION,allowpopups:'',useragent:browserUserAgent(navigator.userAgent),src:url}});
  webview.addEventListener('dom-ready',()=>this.sendTheme());
  webview.addEventListener('did-navigate',event=>{
   let origin;try{origin=this.plugin.centerAddress();}catch{return;}
   const next=embeddedLanding(origin,event.url,{mode:this.mode()});if(next)webview.loadURL(next).catch(()=>{});
  });
  this.webview=webview;
 }
 away(text,browser=false){
  const el=this.contentEl;el.empty();this.webview=null;this.shown='';
  const box=el.createDiv({cls:'rssd-center-away'});box.createEl('p',{text});
  if(browser)box.createEl('button',{text:'Open in the browser'}).addEventListener('click',()=>{try{window.open(this.address(false));}catch{}});
 }
 /** Obsidian's current theme, posted into the page only while it is the Center's. */
 sendTheme(){
  const webview=this.webview;if(!webview)return;
  let origin;try{origin=this.plugin.centerAddress();if(new URL(webview.getURL()).origin!==origin)return;}catch{return;}
  webview.executeJavaScript(themeScript(currentTheme())).catch(()=>{});
 }
}

/** Obsidian's theme variables, resolved to plain colours on a probe element. */
function currentTheme(){
 const probe=document.body.createDiv();probe.style.display='none';
 try{
  const colour=variable=>{probe.style.color='';probe.style.color=`var(${variable})`;return probe.style.color?getComputedStyle(probe).color:'';};
  probe.style.fontFamily='var(--font-interface)';
  return obsidianTheme({dark:document.body.classList.contains('theme-dark'),colour,font:getComputedStyle(probe).fontFamily});
 }finally{probe.remove();}
}
