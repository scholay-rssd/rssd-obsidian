// The Center's own pages in an Obsidian tab. The Center draws its work centre for an embedding window when
// asked with ?embed=obsidian and takes the window's theme from a message posted into the page
// (rssd-center: rssd/UI.md, "Embedded in Obsidian"). This file holds the parts that need no Obsidian: the
// address of a screen, where a page the tab reaches should lead instead, and the theme message.

export const CENTER_VIEW='rssd-center';
// One persistent session for every Center tab, apart from Obsidian's own: one sign-in lasts across restarts.
export const CENTER_PARTITION='persist:rssd-center';
/** The screens a command opens: the Center's ?view= names, and 日程 (the calendar's agenda). */
export const CENTER_SCREENS=[['overview','总览'],['demands','需求池'],['agenda','日程'],['calendar','发布日历'],['works','作品库'],['workspaces','工作空间'],
 ['templates','写作模板'],['plugins','插件与设备'],['settings','设置']];
const SCREENS=new Set(['overview','demands','works','calendar','channels','workspaces','personas','sources','labels','hot','metrics','templates','plugins','settings']);
/** A screen that is one view of another: the agenda is the calendar opened at ?calendar=agenda. */
const VIEWS={agenda:{view:'calendar',calendar:'agenda'}};
const EMBED='obsidian';

/** The work centre's address for one screen. Embedded, it also names Obsidian and its light/dark. */
export function centerPageUrl(origin,{screen='',workspaceId='',mode='',embed=true}={}){
 const url=new URL('/rssd',origin),target=VIEWS[screen]||(SCREENS.has(screen)?{view:screen}:{});
 if(target.view)url.searchParams.set('view',target.view);
 if(target.calendar)url.searchParams.set('calendar',target.calendar);
 if(workspaceId)url.searchParams.set('workspaceId',workspaceId);
 if(embed){url.searchParams.set('embed',EMBED);if(mode==='light'||mode==='dark')url.searchParams.set('mode',mode);}
 return url.href;
}

/**
 * Where a page the tab has reached should lead instead, or null to stay. The Center's home (`/`), its
 * publishing calendar (`/launches`) and a work centre opened without ?embed= (the return from the sign-in
 * page, before the Center carried the query) lead to the embedded work centre, keeping their query. The
 * sign-in pages, device consent and other sites stay as they are.
 */
export function embeddedLanding(origin,href,{mode=''}={}){
 let url;try{url=new URL(href);}catch{return null;}
 if(url.origin!==origin||!['/','/launches','/rssd','/rssd/'].includes(url.pathname)||url.searchParams.get('embed')===EMBED)return null;
 const next=new URL('/rssd',origin);
 for(const [key,value] of url.searchParams)next.searchParams.append(key,value);
 next.searchParams.set('embed',EMBED);
 if(mode==='light'||mode==='dark')next.searchParams.set('mode',mode);
 return next.href;
}

/** Theme field → the Obsidian variable it is read from. */
export const THEME_SOURCES={background:'--background-primary',backgroundAlt:'--background-primary-alt',sidebar:'--background-secondary',
 text:'--text-normal',muted:'--text-muted',faint:'--text-faint',border:'--background-modifier-border',hover:'--background-modifier-hover',
 accent:'--interactive-accent',accentText:'--text-accent'};

/**
 * Obsidian's theme as the Center takes it. `colour(variable)` resolves one Obsidian variable to a plain CSS
 * colour (the view reads it back from a probe element, so a theme's calc() and nested var() arrive resolved);
 * `font` is the interface font list.
 */
export function obsidianTheme({dark,colour,font}){
 const theme={mode:dark?'dark':'light'};
 for(const [field,variable] of Object.entries(THEME_SOURCES)){const value=String(colour(variable)||'').trim();if(value)theme[field]=value;}
 if(font&&String(font).trim())theme.font=String(font).trim();
 return theme;
}

/** The script that posts `theme` into the Center page, run there by the tab. */
export const themeScript=theme=>`window.postMessage(${JSON.stringify({type:'rssd-embed:theme',theme})},location.origin)`;

/** Obsidian's user agent without its Electron and Obsidian marks, so the Center's sign-in pages treat the tab as a browser. */
export const browserUserAgent=agent=>String(agent||'').replace(/\s(?:obsidian|Electron)\/\S+/gi,'');
