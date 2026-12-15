// Captions written as plain paragraphs: 图 1：…, or 图：… directly under a picture. Cards and the WeChat copy
// both set them apart from the running text.
const CAPTION_NUMBERED=/^(?:图|表)\s*[0-9一二三四五六七八九十]+\s*[｜|：:．.]/u;
const CAPTION_LABEL=/^(?:(?:图|表)\s*[0-9一二三四五六七八九十]*\s*[｜|：:．.]|(?:figure|fig\.?|table)\s*\d*\s*[:.|｜])/iu;
/**
 * Whether a paragraph is the caption of a picture or table. A numbered label (图 1：) is one anywhere;
 * an unnumbered one (图：, Figure:) only directly under the picture or table it describes.
 */
export function isCaption(text,afterPicture){
 const value=String(text||'').trim();
 return CAPTION_NUMBERED.test(value)||(!!afterPicture&&CAPTION_LABEL.test(value));
}
/** Whether an element holds only a picture (or is a picture or a table), so the paragraph after it may caption it. */
export const pictureOnly=el=>!!el&&(el.tagName==='IMG'||el.tagName==='TABLE'||(el.tagName==='P'&&!(el.textContent||'').trim()&&!!el.querySelector('img')));
