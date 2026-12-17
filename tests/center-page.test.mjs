import test from 'node:test';
import assert from 'node:assert/strict';
import {centerPageUrl,embeddedLanding,obsidianTheme,themeScript,browserUserAgent,CENTER_SCREENS,THEME_SOURCES} from '../src/center-page.mjs';

const origin='https://center.example.org';

test('a screen opens embedded, with Obsidian light or dark; in the browser it is the plain page',()=>{
 assert.equal(centerPageUrl(origin,{screen:'demands',mode:'dark'}),origin+'/rssd?view=demands&embed=obsidian&mode=dark');
 assert.equal(centerPageUrl(origin,{screen:'calendar',workspaceId:'metho',embed:false,mode:'dark'}),origin+'/rssd?view=calendar&workspaceId=metho');
 // An unknown screen or mode is left to the Center's default.
 assert.equal(centerPageUrl(origin,{screen:'nowhere',mode:'sepia'}),origin+'/rssd?embed=obsidian');
 // 日程 is the calendar opened at its agenda; every other command names its screen.
 assert.equal(centerPageUrl(origin,{screen:'agenda',mode:'light'}),origin+'/rssd?view=calendar&calendar=agenda&embed=obsidian&mode=light');
 for(const [screen] of CENTER_SCREENS.filter(([id])=>id!=='agenda'))assert.match(centerPageUrl(origin,{screen}),new RegExp('view='+screen+'&'));
 assert.deepEqual(CENTER_SCREENS.map(([,label])=>label),['总览','需求池','日程','发布日历','作品库','工作空间','写作模板','插件与设备','设置']);
});

test('the Center home, its publishing calendar and an unembedded work centre lead back to the embedded page',()=>{
 assert.equal(embeddedLanding(origin,origin+'/',{mode:'light'}),origin+'/rssd?embed=obsidian&mode=light');
 assert.equal(embeddedLanding(origin,origin+'/launches'),origin+'/rssd?embed=obsidian');
 // The return from the sign-in page keeps the screen it asked for, and a platform's return keeps its notice.
 assert.equal(embeddedLanding(origin,origin+'/rssd?view=channels&added=true',{mode:'dark'}),origin+'/rssd?view=channels&added=true&embed=obsidian&mode=dark');
 // Already embedded, signing in, consenting to a device or another site: stay.
 for(const href of [origin+'/rssd?view=demands&embed=obsidian',origin+'/auth?view=demands&embed=obsidian',origin+'/auth/login',origin+'/rssd/authorize?code=ABCDEF1234','https://example.org/','not a url'])
  assert.equal(embeddedLanding(origin,href),null,href);
});

test('the theme is read from Obsidian variables and posted into the page as one message',()=>{
 const seen=[],colour=variable=>{seen.push(variable);return variable==='--text-faint'?'':' rgb(1, 2, 3) ';};
 const theme=obsidianTheme({dark:true,colour,font:' "Inter", sans-serif '});
 assert.deepEqual(seen,Object.values(THEME_SOURCES));
 assert.equal(theme.mode,'dark');assert.equal(theme.background,'rgb(1, 2, 3)');assert.equal(theme.font,'"Inter", sans-serif');
 assert.equal('faint' in theme,false);
 assert.equal(obsidianTheme({dark:false,colour:()=>'',font:''}).mode,'light');
 const posted=[];
 new Function('window','location',themeScript(theme))({postMessage:(data,target)=>posted.push([data,target])},{origin});
 assert.deepEqual(posted,[[{type:'rssd-embed:theme',theme},origin]]);
});

test('the tab presents itself to sign-in pages as a plain browser',()=>{
 assert.equal(browserUserAgent('Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) obsidian/1.11.4 Chrome/142.0.0.0 Electron/39.2.0 Safari/537.36'),
  'Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36');
});
