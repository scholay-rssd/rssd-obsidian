import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {siteIcons,wechatSites} from '../build-templates.mjs';

test('every space with a 32-pixel site icon carries it into the build as a small PNG',()=>{
 const icons=siteIcons(),sites=wechatSites();
 assert.ok(Object.keys(icons).length>=10);
 let bytes=0;
 for(const [space,url] of Object.entries(icons)){
  assert.ok(sites[space],space+' is a space of a site');
  assert.match(url,/^data:image\/png;base64,[A-Za-z0-9+/=]+$/);
  const png=Buffer.from(url.split(',')[1],'base64');bytes+=png.length;
  assert.equal(png.subarray(1,4).toString('latin1'),'PNG');assert.equal(png.readUInt32BE(16),32);assert.equal(png.readUInt32BE(20),32);
 }
 // The icons ride in every build: together they stay small.
 assert.ok(bytes<40000,'icons are '+bytes+' bytes');
 // The switcher is wired to them, and the filter panel no longer offers spaces as a facet.
 const main=readFileSync(new URL('../src/main.js',import.meta.url),'utf8');
 assert.match(main,/SITE_ICONS\[id\]/);assert.doesNotMatch(main,/group\('spaces'/);
});
