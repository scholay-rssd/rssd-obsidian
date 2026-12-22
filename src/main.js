// RSSD for Obsidian, stage 1: open a space from the RSSD Center as a vault of drafts, see each work's sync
// state, and save edits back as private drafts. Publishing is never done here.
import {Plugin,PluginSettingTab,Setting,SecretComponent,Notice,Modal,requestUrl,apiVersion,parseYaml,stringifyYaml,Platform,TFile,normalizePath,ItemView,MarkdownRenderer,Component,Menu,setIcon,getIcon} from 'obsidian';
import {OUTPUT_ATTRIBUTE,inOutput,stripReadingMarks} from './reading-marks.mjs';
import {createCenterClient,centerOrigin} from './center-client.mjs';
import {OperationGate,automationRequest,recordedOperation,diagnosticError} from './operations.mjs';
import {deviceLogin} from './device-login.mjs';
import {SyncEngine} from './sync-engine.mjs';
import {installTopicPool,poolSettingRows,isPoolVault,isCenterVault,POOL_DEFAULTS} from './pool-plugin.mjs';
import {latestPublications,publicationOf} from './publications.mjs';
import {POST_PLATFORMS,POST_TAG_COLORS,tagColor,brandPath,tagMenuIcon,iconChoices,OUTPUT_DESTINATION,NOT_TAGGED,postTarget,manifestHash,queuePost,sendQueued,spacePostState,tagsById,editionTags,tagChips,tagReminder,tagChanges,batchChosen,tagSwaps,tagName,tagIcon,postTag,postTagGroups,postHistory} from './external-posts.mjs';
/** Draw a tag's icon into `el`: a brand mark from its path, anything else as a Lucide icon. */
function drawTagIcon(el,id){
 const path=brandPath(id);if(!path){setIcon(el,id||'tag');return el;}
 el.empty();const svg=el.createSvg('svg',{cls:['svg-icon','rssd-brand-icon'],attr:{viewBox:'0 0 24 24',fill:'currentColor',stroke:'none','aria-hidden':'true'}});svg.createSvg('path',{attr:{d:path}});
 return el;
}
/** Give an element a tag's colour (the --rssd-tag variable its styles read), or take it away. */
function paintTag(el,hex){el.toggleClass('is-colored',!!hex);if(hex)el.style.setProperty('--rssd-tag',hex);else el.style.removeProperty('--rssd-tag');return el;}
import {readCardIndex,cloudCardOf,cloudCardPagePath,layoutMediaIds} from './cloud-cards.mjs';
import {rasterLayout,pictureToPng} from './cloud-card-raster.mjs';
import {StagedSyncEngine} from './staged-sync-engine.mjs';
import {canonicalPathIdentity,trackRename,trackDelete,confirmReturn} from './path-guard.mjs';
import {AutoSync,startupDelay,syncLease} from './auto-sync.mjs';
import {saveFailureMessage,saveManySummary} from './messages.mjs';
import {spaceInfo,readOnlyReason,spacesSummary} from './spaces.mjs';
import {readerCatalog,filterCatalog,readerArticle,MEDIA_HOST} from './reader.mjs';
import {workLabel,labelText,tabTitle} from './titles.mjs';
import {agoText,cardChips,cardStatus,cardAttention,shortDate,mediaName,noteFacts,lengthText,writerOf,writerLabel,isBrandLine} from './work-cards.mjs';
import {internalNotes,hasOpenChecks,runHistory,rowNotes,anchorMatches} from './private-notes.mjs';
import {WORK_FORMS,formOf,formTarget,tabPlan} from './work-tabs.mjs';
import {spaceAnnotationState,withAnnotated,annotationStatus,nextToAnnotate} from './annotation-model.mjs';
import {ANNOTATION_LABELS,emptyFilter,normalizeFilter,matches,facetCounts,narrowedBy,narrowedWithin,clearedWithin,spaceChoice,withSpace,activeChips,withoutChip,toggled,withDates,withDateChoice,withinSpaces,sorted,NO_WRITER,CARD_VARIANTS,STAGE_LABELS,STATUS_LABELS,CHECK_HINT,WORK_TYPE_LABELS,TOPIC_STATE_LABELS,DATE_RANGES,SORTS} from './works-filter.mjs';
import {CARD_STYLE_ICONS,CARD_STYLE_ORDER,preferredCardStyle,liveCardStyle,styleOptions,nextStyle} from './style-switch.mjs';
import {SettingsLog,baselineBucket} from './settings-log.mjs';
import {layoutMode,spaceFolderName,VaultLayout,prefixedVault,SPACES} from './vault-layout.mjs';
import {adoptKey,centerAccess,refreshKey} from './key-vault.mjs';
import {updateFromCenter,rollback,diskVersion,newerVersion} from './self-update.mjs';
import {SITE_SECTIONS} from '../../contracts/site-sections.mjs';
import {sectionWorkPolicy,MAX_WORK_TAGS} from '../../contracts/work-types.mjs';
import {wechatHtml,wechatSource,copyRich} from './wechat.mjs';
import {wechatTemplate,wechatSite,cardTemplate,WECHAT_SITES,SITE_ICONS} from './wechat-template.mjs';
import {decorateWechat,ARTICLE_THEMES,defaultArticleTheme} from './wechat-designs.mjs';
import {buildCards,packageCardPages,cardSetRefusal,TITLE_COVER_SITES} from './cards.mjs';
import {SCHOLAY_MARK} from './brand-mark.mjs';
import {cardFileName,exportFolderName,exportFiles} from './card-export.mjs';
import {desktop,chooseFolder,chooseFile,writeFolder,writeFile,reveal,CardDrag} from './desktop.mjs';
import {CARD_WIDTH,CARD_HEIGHT,PHONE_ZOOM,TILE_ZOOMS,clampCardIndex,fitCardWidth,stepCardZoom,stepTileZoom,zoomLabel} from './card-view.mjs';
import {ReviewSidebar,REVIEW_VIEW} from './review-sidebar.mjs';
import {CenterView} from './center-view.mjs';
import {CENTER_VIEW,CENTER_SCREENS,centerPageUrl} from './center-page.mjs';
import {CARD_STYLE_FOLDER,cardStylePath,checkCardStylesheet,cardStyleBrief} from './card-stylesheet.mjs';
import {DETAIL_FIELDS,IDENTITY_FIELDS,fieldText,counters,cleanValue,typeChoice,parseTagInput,tagProblems} from './details.mjs';
import {checkSource} from '../../contracts/output-package.mjs';
import {STATE_LABELS,WORKS_FOLDER,MEDIA_FOLDER,WORK_FIELDS,notePath,noteToWork,workFingerprint,syncFingerprint,sourceId,localMediaPaths} from './sync-model.mjs';

const TOKEN_SECRET='rssd-center-device-token';
// The Scholay Center. A build can point elsewhere with RSSD_DEFAULT_ORIGIN; the address stays editable until login.
export const DEFAULT_ORIGIN=typeof RSSD_DEFAULT_ORIGIN==='string'?RSSD_DEFAULT_ORIGIN:'https://post.linkc.cloud';
// Releases signed with this key are the only plugin updates a vault installs (release-key.pub, set at build).
const RELEASE_KEY=typeof RSSD_RELEASE_KEY==='string'&&RSSD_RELEASE_KEY?RSSD_RELEASE_KEY:null;
// The version a release build was built as. A development build has none and updates only on a manual check.
const BUILD_VERSION=typeof RSSD_BUILD_VERSION==='string'?RSSD_BUILD_VERSION:'';
const DEFAULTS={...POOL_DEFAULTS,tokenSecret:'',pluginUpdates:true,skippedPluginRelease:null,origin:'',readerSpace:'',readerLocale:'zh-CN',readerDrafts:false,deviceName:'',workspaceId:'',layout:'',center:false,publicationState:{},annotationState:{},externalPostState:{},externalPostQueue:[],cloudCards:{},keyRevoked:false,spaceFolders:{},syncSpaces:{},pathRecordsBySpace:{},baselines:{},baselinesByLocale:{},pathRecords:{},allowAutomation:false,autoSync:true,previewOpened:false,layoutVersion:0,propertiesBefore:null};
const LOCALES=['zh-CN','en'];
// The RSSD tabs, in order: each is one output of the open work, so Obsidian's own tab bar is where you choose
// between them.
const SIDEBAR_VIEWS=Object.freeze([['rssd-article','article'],['rssd-cards','cards']]);
// Outline and details were center tabs once. They are pages of the work panel in the right sidebar now; a tab
// an earlier version left open is closed when the layout is arranged.
const LEGACY_PANEL_VIEWS=Object.freeze(['rssd-outline','rssd-details']);
// Both open as tabs in the note's own tab bar, where each has the full width. Wherever a tab is moved
// afterwards, it is reopened there.
const EDITOR_VIEWS=Object.freeze(SIDEBAR_VIEWS.map(([type])=>type));
// Work notes show their title and date; the stable ID file name stays underneath. The inline title and the
// header title are hidden for them because editing either one renames the file and would stop its sync.
const TITLE_STYLE=`
/* Reading mode of a work note is a proofreading view: a page-width column, Chinese typography, clear heading
   steps, quiet citation numbers, references set apart, captions under pictures, the brand line marked, and a
   context line under the title. Editing mode and every other note keep the theme. */
.rssd-work-note .markdown-reading-view{--file-line-width:680px;background:var(--background-secondary)}
/* 校对 is a proof sheet, so it cannot be mistaken for the editor: a page on a desk, headed by what the proof is of.
   The properties are not on the page; they are in the work panel's 详情. */
.rssd-work-note .markdown-reading-view .markdown-preview-view{padding-top:28px}
.rssd-work-note .markdown-reading-view .markdown-preview-sizer{box-sizing:content-box;margin-inline:auto;padding-top:44px;padding-inline:clamp(20px,6%,56px);background:var(--background-primary);border-radius:6px;box-shadow:0 1px 3px rgba(0,0,0,.08),0 10px 28px rgba(0,0,0,.07)}
.rssd-work-note .markdown-reading-view .metadata-container{display:none}
.rssd-context .rssd-proof-badge{padding:0 7px;border-radius:3px;background:var(--interactive-accent);color:var(--text-on-accent);font-weight:var(--font-semibold);letter-spacing:.08em}
.rssd-work-note .markdown-reading-view .markdown-preview-view{font-family:"PingFang SC","Noto Sans CJK SC","Source Han Sans SC","Microsoft YaHei",var(--font-text);line-height:1.8;letter-spacing:.01em}
.rssd-work-note .markdown-reading-view p{margin-block:0 1em}
.rssd-work-note .markdown-reading-view h1{font-size:1.65em;line-height:1.4;margin-block:.2em .4em}
.rssd-work-note .markdown-reading-view h2{font-size:1.3em;line-height:1.5;margin-block:1.8em .6em;padding-bottom:.3em;border-bottom:1px solid var(--background-modifier-border)}
.rssd-work-note .markdown-reading-view h3{font-size:1.1em;line-height:1.6;margin-block:1.4em .5em}
.rssd-work-note .markdown-reading-view sup.footnote-ref{font-size:.7em}
.rssd-work-note .markdown-reading-view sup.footnote-ref a{color:var(--text-faint);text-decoration:none}
.rssd-work-note .markdown-reading-view section.footnotes{margin-top:2.4em;padding-top:1em;border-top:1px solid var(--background-modifier-border);color:var(--text-muted);font-size:.9em}
.rssd-work-note .markdown-reading-view .rssd-reference-block h1,.rssd-work-note .markdown-reading-view .rssd-reference-block h2,.rssd-work-note .markdown-reading-view .rssd-reference-block h3,.rssd-work-note .markdown-reading-view .rssd-reference-block h4{margin-top:2.4em;padding-top:1em;border-top:1px solid var(--background-modifier-border);border-bottom:0;font-size:1em;color:var(--text-muted)}
.rssd-work-note .markdown-reading-view .rssd-reference-block+div{color:var(--text-muted);font-size:.9em;line-height:1.65}
.rssd-work-note .markdown-reading-view .rssd-reference-block+div li{margin-block:.35em}
.rssd-work-note .markdown-reading-view img{display:block;max-width:100%;margin:1.2em auto .4em;border-radius:4px}
.rssd-figcaption{margin:0 auto 1.2em;max-width:90%;color:var(--text-muted);font-size:.85em;line-height:1.6;text-align:center}
.rssd-figcaption.is-missing{color:var(--text-error)}
.rssd-brand-line{position:relative}
.rssd-brand-line::after{content:"Brand";margin-left:6px;padding:0 5px;border-radius:3px;background:color-mix(in srgb,var(--color-green) 15%,transparent);color:var(--color-green);font-size:.75em;vertical-align:1px}
.rssd-row-note-mark{display:inline-flex;margin-left:4px;color:var(--color-orange);cursor:pointer;vertical-align:-2px}.rssd-row-note-mark svg{width:14px;height:14px}
.rssd-row-note-box{margin:.2em 0 1em;padding:6px 10px;border-left:3px solid var(--color-orange);border-radius:0;background:color-mix(in srgb,var(--color-orange) 8%,transparent);font-family:var(--font-interface);font-size:var(--font-ui-small);line-height:1.6}
.rssd-row-note-label{color:var(--text-muted);font-size:var(--font-ui-smaller)}.rssd-row-note-text{white-space:pre-wrap}
.rssd-details-private{margin:var(--size-4-3) 0;padding-top:var(--size-4-2);border-top:1px solid var(--background-modifier-border)}
.rssd-details-private-item{margin:6px 0}.rssd-details-private-label{color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-details-private-text{white-space:pre-wrap;font-size:var(--font-ui-small);line-height:1.6}
.rssd-details-private-item.is-checks{padding:6px 8px;border-left:3px solid var(--color-orange);background:color-mix(in srgb,var(--color-orange) 8%,transparent)}
.rssd-details-runs>summary{cursor:pointer;color:var(--text-muted);font-size:var(--font-ui-smaller);margin-top:6px}
.rssd-context{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;margin:0 0 1.8em;color:var(--text-muted);font-family:var(--font-interface);font-size:var(--font-ui-smaller);line-height:1.6}
.rssd-context-section{padding:0 6px;border-radius:3px;background:color-mix(in srgb,var(--rssd-section,var(--text-muted)) 14%,transparent);color:var(--rssd-section,var(--text-muted))}
.rssd-work-note .inline-title,.rssd-work-note .view-header-title-parent,.rssd-work-note .view-header-title,.rssd-work-output .view-header-title-parent,.rssd-work-output .view-header-title{display:none}
.rssd-work-header{display:flex;align-items:center;flex:1 1 auto;min-width:0;white-space:nowrap;font-weight:var(--font-semibold);padding:0 var(--size-2-2)}
.rssd-work-header .rssd-date{flex:0 0 auto;margin-right:2px}
/* The title is a field that looks like a heading until the pointer or the caret is on it. */
.rssd-work-header input.rssd-work-title{flex:1 1 auto;min-width:0;height:26px;padding:0 6px;margin:0;outline:none;border:1px solid transparent;border-radius:6px;background:none;box-shadow:none;color:var(--text-normal);font:inherit;font-size:var(--font-ui-medium);font-weight:var(--font-semibold);text-overflow:ellipsis;-webkit-app-region:no-drag}
.rssd-work-header input.rssd-work-title:hover{background:var(--background-modifier-hover)}
.rssd-work-header input.rssd-work-title:focus{background:var(--background-modifier-form-field);border-color:var(--interactive-accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--interactive-accent) 22%,transparent);text-overflow:clip}
/* Two rows: the views, then the chosen output's styles, its status, refresh and its action. */
.rssd-preview-bar,.rssd-preview-controls{display:flex;align-items:center;gap:var(--size-4-2);padding:var(--size-4-1) var(--size-4-2);border-bottom:1px solid var(--background-modifier-border)}
.rssd-preview-views,.rssd-preview-actions{display:flex;align-items:center;gap:var(--size-2-1);flex:0 0 auto}
.rssd-preview-actions{margin-left:auto}
/* Theme tabs are small squares in the section's own colour: tinted when idle, solid and raised when chosen.
   --rssd-accent is set from the open work's section. */
.rssd-preview-controls{--rssd-accent:var(--interactive-accent);position:sticky;top:0;z-index:3;background:var(--background-primary)}
/* In the tab's header: no bar of its own, and the title gives way before the styles do. */
.rssd-preview-controls.is-in-header{position:static;flex:0 1 auto;min-width:0;gap:var(--size-4-2);padding:0;margin:0 var(--size-2-2) 0 var(--size-4-2);border:0;background:none;-webkit-app-region:no-drag}
.rssd-preview-controls.is-in-header button.rssd-preview-tab{height:22px;font-size:var(--font-ui-smaller);white-space:nowrap}
.rssd-preview-controls.is-in-header button.rssd-preview-tab.is-active{transform:none}
.rssd-preview-controls.is-in-header .rssd-preview-info{display:none}
.rssd-preview-controls.is-in-header .rssd-preview-actions{margin-left:0}
/* In a narrow header the title gives way first (the tab already names the work), then the styles scroll. */
.rssd-work-output .view-header-title-container{flex:1 1 0;min-width:0}
.rssd-preview-controls.is-in-header .rssd-preview-styles{min-width:96px}
.rssd-preview-controls.is-in-header .rssd-preview-actions,.rssd-preview-controls.is-in-header>button{flex:0 0 auto}
/* In the status bar the controls are a compact row; another tab's controls take their place when it comes to the front. */
.rssd-preview-controls button.rssd-preview-tab{display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;height:24px;min-width:24px;padding:0 8px;margin:0;border:0;border-radius:5px;background:color-mix(in srgb,var(--rssd-accent) 12%,transparent);box-shadow:inset 0 -1px 0 color-mix(in srgb,var(--rssd-accent) 22%,transparent);color:var(--rssd-accent);font-size:var(--font-ui-smaller);font-weight:var(--font-semibold);line-height:1;white-space:nowrap;cursor:pointer;transition:background .12s,box-shadow .12s,transform .12s}
.rssd-preview-controls button.rssd-preview-tab.is-number{width:24px;padding:0;font-variant-numeric:tabular-nums}
.rssd-preview-controls button.rssd-preview-tab:hover{background:color-mix(in srgb,var(--rssd-accent) 22%,transparent)}
.rssd-preview-controls button.rssd-preview-tab.is-active{background:var(--rssd-accent);color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2),0 2px 6px color-mix(in srgb,var(--rssd-accent) 35%,transparent);transform:translateY(-1px)}
.rssd-preview-controls button.rssd-preview-tab:not(.is-number)+button.rssd-preview-tab.is-number{margin-left:var(--size-2-2)}
.rssd-preview-styles{display:flex;align-items:center;gap:var(--size-2-1);flex:0 1 auto;min-width:0;overflow-x:auto;scrollbar-width:none}
.rssd-style-switch{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:7px;background:color-mix(in srgb,var(--rssd-accent) 9%,transparent);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--rssd-accent) 20%,transparent)}
.rssd-style-switch button.rssd-style-option{display:inline-flex;align-items:center;justify-content:center;flex:none;width:30px;height:24px;padding:0;margin:0;border:0;border-radius:5px;background:none;box-shadow:none;color:var(--text-muted);cursor:pointer}
.rssd-style-switch button.rssd-style-option svg{width:16px;height:16px}
.rssd-style-switch button.rssd-style-option:hover{background:color-mix(in srgb,var(--rssd-accent) 18%,transparent);color:var(--text-normal)}
.rssd-style-switch button.rssd-style-option.is-active{background:var(--rssd-accent);color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.2),0 2px 6px color-mix(in srgb,var(--rssd-accent) 30%,transparent)}
.rssd-style-switch button.rssd-style-option[aria-disabled="true"]{opacity:.35;background:none;cursor:not-allowed}
.rssd-style-switch button.rssd-style-option:focus-visible{outline:2px solid var(--rssd-accent);outline-offset:1px}
/* Cards keep their controls in the tab, so a wide style name can wrap instead of squeezing the status bar. */
.rssd-preview-controls.is-in-pane{flex-wrap:wrap;row-gap:4px}
.rssd-preview-controls.is-in-pane .rssd-preview-styles{flex-wrap:wrap;overflow:visible}
.rssd-preview-controls .rssd-preview-info{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-preview-bar button.rssd-preview-icon,.rssd-preview-controls button.rssd-preview-icon{display:flex;align-items:center;justify-content:center;height:auto;padding:var(--size-2-3);border:0;border-radius:var(--radius-s);background:none;box-shadow:none;color:var(--icon-color);cursor:pointer}
.rssd-preview-bar button.rssd-preview-icon:hover,.rssd-preview-controls button.rssd-preview-icon:hover{background:var(--background-modifier-hover);color:var(--icon-color-hover)}
.rssd-preview-bar button.rssd-preview-icon.is-active{background:var(--background-modifier-active-hover);color:var(--interactive-accent)}
.rssd-preview-controls button.rssd-preview-icon.mod-cta{background:var(--interactive-accent);color:var(--text-on-accent)}
.rssd-preview-controls button.rssd-preview-icon.mod-cta:hover{background:var(--interactive-accent-hover)}
.rssd-preview-host{display:block}
/* The Cards tab fills the pane and shows the pictures one at a time or all as tiles. */
.view-content:has(> .rssd-preview.is-cards){overflow:hidden}
.rssd-preview.is-cards{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden}
.rssd-preview.is-cards .rssd-preview-stage{flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
.rssd-preview-stage.is-cards .rssd-preview-host{display:none}
.rssd-card-view{display:none;flex:1 1 auto;flex-direction:row;min-height:0}
.rssd-preview-stage.is-cards .rssd-card-view{display:flex}
/* One row, three groups: where you are on the left, how you look in the middle, size and output on the right. */
.rssd-reader-toolbar.is-in-pane{gap:6px 10px;padding:6px 10px;align-items:center;flex-shrink:0;flex-wrap:wrap}
.rssd-reader-toolbar>.rssd-preview-icon{order:0}
.rssd-card-toolbar{display:contents}
.rssd-card-toolbar[hidden]{display:none}
.rssd-card-nav,.rssd-card-modes,.rssd-card-size{display:inline-flex;align-items:center;gap:2px;flex:0 0 auto}
.rssd-card-nav{order:1}
.rssd-card-modes{order:2;margin-inline:auto;padding:2px;border-radius:var(--radius-m);background:var(--background-modifier-hover)}
.rssd-card-size{order:3}
.rssd-reader-toolbar .rssd-preview-styles{order:4;flex:none}
.rssd-reader-toolbar .rssd-preview-actions{order:5;margin-left:0}
.rssd-reader-toolbar button,.rssd-reader-toolbar select,.rssd-preview-controls.is-in-pane select{height:28px;font-size:var(--font-ui-small)}
.rssd-reader-toolbar select{max-width:100%;cursor:pointer}
.rssd-preview-controls.is-in-pane button.rssd-preview-tab{height:28px;font-size:var(--font-ui-small)}
.rssd-preview-controls select.rssd-appearance{height:28px;max-width:7em;font-size:var(--font-ui-small)}
.rssd-reader-toolbar button.rssd-preview-icon{height:28px;min-width:28px;padding:0 6px}
.rssd-reader-toolbar button:disabled{opacity:.35;cursor:default}
.rssd-card-count{min-width:3.6em;padding:0 2px;color:var(--text-muted);font-size:var(--font-ui-small);font-variant-numeric:tabular-nums;text-align:center}
.rssd-reader-toolbar .rssd-card-modes button.rssd-preview-icon{height:24px;min-width:30px;border-radius:var(--radius-s);color:var(--text-muted)}
.rssd-reader-toolbar .rssd-card-modes button.rssd-preview-icon[aria-pressed="true"]{background:var(--background-primary);color:var(--text-normal);box-shadow:var(--shadow-s)}
.rssd-reader-toolbar button.rssd-card-zoom{min-width:3.4em;padding:0 4px;border:0;border-radius:var(--radius-s);background:none;box-shadow:none;color:var(--text-muted);font-variant-numeric:tabular-nums;cursor:pointer}
.rssd-reader-toolbar button.rssd-card-zoom:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
/* The stage is a quiet surface a shade away from the card, so the card's own edge shows without an outline. */
.rssd-card-pages{flex:1 1 auto;min-width:0;min-height:0;overflow:auto;background:var(--background-secondary)}
.rssd-preview.is-dark .rssd-card-pages{background:#1d1d1f}
.rssd-card-pages img{display:block;flex:none;height:auto;max-width:none;border-radius:6px;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.12),0 6px 20px rgba(0,0,0,.14)}
.rssd-preview.is-dark .rssd-card-pages img{background:#000;box-shadow:0 0 0 1px rgba(255,255,255,.08),0 6px 20px rgba(0,0,0,.5)}
.rssd-card-pages.is-page{display:flex;padding:16px}
.rssd-card-pages.is-page img{margin:auto;cursor:zoom-in}
.rssd-card-pages.is-all{display:grid;grid-template-columns:repeat(auto-fill,min(var(--rssd-card-tile,216px),100%));justify-content:center;align-content:start;gap:16px;padding:16px}
.rssd-card-pages.is-all img{width:100%;cursor:pointer}
.rssd-card-pages.is-all img.is-current{outline:2px solid var(--interactive-accent);outline-offset:3px}
.rssd-card-rail{flex:0 0 clamp(86px,12%,132px);min-height:0;overflow:auto;padding:12px 8px;border-right:1px solid var(--background-modifier-border);background:var(--background-primary)}
.rssd-card-rail[hidden]{display:none}
/* The post text beside the cards: read and copied on the spot, each part on its own. */
.rssd-card-copy{flex:0 0 clamp(200px,26%,320px);min-height:0;overflow:auto;padding:12px;border-left:1px solid var(--background-modifier-border);background:var(--background-primary);font-size:var(--font-ui-small)}
.rssd-card-copy[hidden]{display:none}
.rssd-card-copy-head{display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:10px;font-weight:var(--font-semibold)}
.rssd-card-copy-part{margin-bottom:14px}
.rssd-card-copy-row{display:flex;align-items:center;gap:6px;margin-bottom:4px;color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-card-copy-label{flex:1 1 auto}
.rssd-card-copy-count{font-variant-numeric:tabular-nums}.rssd-card-copy-count.is-over{color:var(--text-error)}
.rssd-card-copy-text{padding:6px 8px;border-radius:var(--radius-s);background:var(--background-secondary);line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;cursor:text}
.rssd-card-copy-note{margin-top:4px;color:var(--text-error);font-size:var(--font-ui-smaller);line-height:1.5}
.rssd-card-copy-text.is-empty{color:var(--text-faint);cursor:default}
.rssd-card-copy button.rssd-card-copy-all{height:auto;padding:2px 8px;font-size:var(--font-ui-smaller)}
.rssd-card-rail button{display:flex;flex-direction:column;align-items:center;gap:4px;width:100%;height:auto;padding:6px;margin-bottom:6px;border:0;border-radius:var(--radius-m);box-shadow:none;background:transparent;color:var(--text-faint);font-size:11px;font-variant-numeric:tabular-nums;cursor:pointer}
.rssd-card-rail button img{display:block;width:100%;height:auto;aspect-ratio:3/4;border-radius:3px;box-shadow:0 0 0 1px var(--background-modifier-border)}
.rssd-card-rail button[aria-current]{background:var(--background-modifier-hover);color:var(--text-normal)}
.rssd-card-rail button[aria-current] img{box-shadow:0 0 0 2px var(--interactive-accent)}
.rssd-works{display:flex;flex-direction:column;padding:0!important}
.rssd-works-top{position:sticky;top:0;z-index:2;padding:var(--size-4-2) var(--size-4-2) var(--size-4-1);background:var(--background-secondary);border-bottom:1px solid var(--background-modifier-border)}
.rssd-works-bar{display:flex;align-items:center;gap:var(--size-2-2)}
.rssd-space-nav{position:relative;margin-bottom:var(--size-4-2)}
.rssd-space-nav button{box-shadow:none;height:auto;cursor:pointer}
.rssd-space-nav button.rssd-space-head{display:flex;align-items:center;gap:var(--size-4-2);width:100%;padding:6px 8px;border:1px solid var(--background-modifier-border);border-radius:var(--radius-m);background:var(--background-primary);text-align:left}
.rssd-space-nav button.rssd-space-head:hover{border-color:var(--background-modifier-border-hover)}
.rssd-space-nav button.rssd-space-head.is-open{border-color:var(--interactive-accent)}
.rssd-space-icon{flex:none;display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;overflow:hidden;background:#fff;color:#111;font-weight:600;font-size:14px;line-height:1}
.rssd-space-icon img{display:block;width:100%;height:100%;object-fit:contain}
.rssd-space-icon.is-all{background:var(--background-modifier-hover);color:var(--text-muted)}
.rssd-space-icon.is-all svg{width:16px;height:16px}
.rssd-space-icon.is-letter{background:var(--interactive-accent);color:var(--text-on-accent)}
.rssd-space-names{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.rssd-space-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:var(--font-semibold);color:var(--text-normal);line-height:1.3}
.rssd-space-sub{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--font-ui-smaller);color:var(--text-muted);line-height:1.3}
.rssd-space-switch{flex:none;display:flex;color:var(--text-faint)}
.rssd-space-switch svg{width:14px;height:14px}
.rssd-space-list{position:absolute;top:100%;left:0;right:0;z-index:5;display:flex;flex-direction:column;gap:1px;margin-top:4px;padding:4px;max-height:min(60vh,420px);overflow-y:auto;border:1px solid var(--background-modifier-border);border-radius:var(--radius-m);background:var(--background-primary);box-shadow:var(--shadow-s)}
.rssd-space-nav button.rssd-space-row{display:flex;align-items:center;gap:var(--size-4-2);width:100%;padding:4px 6px;border:0;border-radius:var(--radius-s);background:none;text-align:left;justify-content:flex-start}
.rssd-space-nav button.rssd-space-row:hover,.rssd-space-nav button.rssd-space-row:focus-visible{background:var(--background-modifier-hover)}
.rssd-space-row .rssd-space-icon{width:22px;height:22px;border-radius:5px;font-size:12px}
.rssd-space-row-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--text-normal)}
.rssd-space-row-count{flex:none;font-size:var(--font-ui-smaller);color:var(--text-faint);font-variant-numeric:tabular-nums}
.rssd-space-row.is-all{margin-top:3px;border-top:1px solid var(--background-modifier-border);border-radius:0 0 var(--radius-s) var(--radius-s);padding-top:7px}
.rssd-works-search{flex:1 1 auto;min-width:0;width:100%;font-size:var(--font-ui-small)}
.rssd-works-layout,.rssd-works-filter{flex:0 0 auto}
.rssd-works-filter{position:relative}.rssd-works-filter.is-active{color:var(--interactive-accent)}
.rssd-works-filter-count{position:absolute;top:-2px;right:-2px;min-width:14px;height:14px;padding:0 3px;border-radius:7px;background:var(--interactive-accent);color:var(--text-on-accent);font-size:9px;line-height:14px;text-align:center}
/* The filters in force, each removable, under the search box. */
.rssd-works-active{display:flex;flex-wrap:wrap;gap:4px;margin-top:var(--size-4-1)}.rssd-works-active:empty{display:none}
.rssd-works button.rssd-works-tag{display:inline-flex;align-items:center;gap:2px;height:auto;max-width:100%;padding:0 4px 0 8px;border:1px solid var(--background-modifier-border);border-radius:999px;background:var(--background-primary);box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-works-tag>span:first-child{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rssd-works-tag-x{display:flex}.rssd-works-tag-x svg{width:12px;height:12px}
.rssd-works button.rssd-works-clear{height:auto;padding:0 6px;border:0;background:none;box-shadow:none;color:var(--text-faint);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-works-section{display:inline-block;margin-right:5px;padding:0 5px;border-radius:3px;background:color-mix(in srgb,var(--rssd-section,var(--text-muted)) 14%,transparent);color:var(--rssd-section,var(--text-muted));font-size:var(--font-ui-smaller);font-weight:var(--font-normal);line-height:1.5;vertical-align:1px;white-space:nowrap}
.rssd-works-row .rssd-works-section{flex:0 0 auto;margin-right:0}
.rssd-works-type{display:inline-block;margin-right:5px;padding:0 4px;border:1px solid var(--background-modifier-border);border-radius:3px;color:var(--text-muted);font-size:var(--font-ui-smaller);font-weight:var(--font-normal);line-height:1.4;vertical-align:1px;white-space:nowrap}
.rssd-works-row .rssd-works-type{flex:0 0 auto;margin-right:0}
/* The filter panel opens in place under the search box, so the list it narrows stays in view below it. */
.rssd-filter-panel{margin-top:var(--size-4-1);max-height:min(46vh,440px);overflow-y:auto;padding:0 var(--size-4-2);border:1px solid var(--background-modifier-border);border-radius:var(--radius-m);background:var(--background-primary);font-size:var(--font-ui-small)}
.rssd-filter-head{position:sticky;top:0;z-index:1;display:flex;align-items:center;gap:6px;padding:var(--size-2-3) 0;border-bottom:1px solid var(--background-modifier-border);background:var(--background-primary)}
.rssd-filter-head-count{flex:1 1 auto;min-width:0;color:var(--text-normal);font-weight:var(--font-semibold)}
.rssd-filter-panel .rssd-filter-head button{height:auto;padding:2px 10px;font-size:var(--font-ui-smaller)}
.rssd-filter-group{padding:var(--size-4-2) 0;border-bottom:1px solid var(--background-modifier-border)}.rssd-filter-group:last-child{border-bottom:0}
.rssd-filter-panel button.rssd-filter-title{display:flex;align-items:center;justify-content:flex-start;gap:4px;width:100%;height:auto;padding:0;border:0;background:none;box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-smaller);font-weight:var(--font-semibold);cursor:pointer}
.rssd-filter-group.is-open>.rssd-filter-title{margin-bottom:var(--size-2-3)}
.rssd-filter-chevron{display:flex}.rssd-filter-chevron svg{width:12px;height:12px}
.rssd-filter-title-chosen{min-width:14px;padding:0 4px;border-radius:7px;background:var(--interactive-accent);color:var(--text-on-accent);font-size:9px;font-weight:var(--font-normal);line-height:14px;text-align:center}
.rssd-filter-segments{display:flex;border:1px solid var(--background-modifier-border);border-radius:var(--radius-s);overflow:hidden}
.rssd-filter-panel button.rssd-filter-segment{flex:1 1 0;height:auto;padding:3px 6px;border:0;border-radius:0;background:none;box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-filter-panel button.rssd-filter-segment.is-active{background:var(--interactive-accent);color:var(--text-on-accent)}
.rssd-filter-toggles{display:flex;flex-wrap:wrap;gap:4px}
.rssd-filter-panel button.rssd-filter-toggle{height:auto;padding:1px 9px;border:1px solid var(--background-modifier-border);border-radius:999px;background:none;box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-filter-panel button.rssd-filter-toggle.is-active{border-color:var(--interactive-accent);background:var(--interactive-accent);color:var(--text-on-accent)}
.rssd-filter-panel button.rssd-filter-toggle:disabled{opacity:1;cursor:default}
.rssd-filter-option{display:flex;align-items:center;gap:6px;padding:2px 0;cursor:pointer}.rssd-filter-option input{margin:0}
.rssd-filter-option-name{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rssd-filter-option-count{color:var(--text-faint);font-variant-numeric:tabular-nums}.rssd-filter-option.is-empty{color:var(--text-faint)}
.rssd-filter-dates{display:grid;grid-template-columns:auto 1fr;gap:4px 8px;align-items:center;margin-top:6px}.rssd-filter-dates input{width:100%;font-size:var(--font-ui-smaller)}
.rssd-filter-subtitle{margin:6px 0 2px;color:var(--text-faint);font-size:var(--font-ui-smaller)}.rssd-filter-title+.rssd-filter-subtitle{margin-top:0}
.rssd-filter-panel button.rssd-filter-without{flex:0 0 auto;height:auto;padding:0 6px;border:1px solid var(--background-modifier-border);border-radius:999px;background:none;box-shadow:none;color:var(--text-faint);font-size:10px;line-height:1.5;cursor:pointer}
.rssd-filter-panel button.rssd-filter-without.is-active{border-color:var(--text-error);background:none;color:var(--text-error)}
.rssd-filter-panel button.rssd-filter-batch{width:100%;height:auto;margin-top:8px;padding:3px 8px;font-size:var(--font-ui-smaller)}
.rssd-tag-batch-row{display:flex;align-items:center;gap:8px;padding:3px 0}.rssd-tag-batch-row>span:nth-child(2){flex:1 1 auto;min-width:0}
.rssd-tag-batch-row .rssd-filter-segments{flex:0 0 auto}.rssd-tag-batch button.rssd-filter-segment{flex:0 0 auto;height:auto;padding:2px 10px;border:0;border-radius:0;background:none;box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-tag-batch button.rssd-filter-segment.is-active{background:var(--interactive-accent);color:var(--text-on-accent)}
.rssd-tag-batch-summary{margin:var(--size-4-3) 0;padding:var(--size-4-2);border-radius:var(--radius-s);background:var(--background-secondary);font-size:var(--font-ui-small)}.rssd-tag-batch-warning{color:var(--text-warning)}
/* External-post tags: pills on the card and in the strip under the search box; a click filters by the tag. */
.rssd-works-tags,.rssd-works-tag-strip{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.rssd-works-tag-strip{padding:2px var(--size-4-2) 6px;color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-works-tag-strip-label{display:flex;color:var(--text-faint)}.rssd-works-tag-strip-label svg{width:13px;height:13px}
button.rssd-works-tagged,button.rssd-works-tag-add,button.rssd-works-tag-toggle{display:inline-flex;align-items:center;gap:3px;height:20px;padding:0 7px;margin:0;border:1px solid var(--background-modifier-border);border-radius:10px;background:var(--background-secondary);box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-smaller);line-height:18px;white-space:nowrap;cursor:pointer}
button.rssd-works-tagged:hover,button.rssd-works-tag-toggle:hover,button.rssd-works-tag-add:hover{border-color:var(--interactive-accent);color:var(--text-normal)}
button.rssd-works-tagged.is-filtering,button.rssd-works-tag-toggle.is-on{border-color:var(--interactive-accent);background:color-mix(in srgb,var(--interactive-accent) 14%,transparent);color:var(--text-accent)}
button.rssd-works-tagged.is-warning{border-color:var(--color-orange);color:var(--color-orange)}
button.rssd-works-tagged.is-pending{border-style:dashed}
/* A tag's own colour: its icon, and a tint of its border. Brand marks are filled drawings, sized like the Lucide icons. */
.is-colored>.rssd-works-fact-icon:first-child,.rssd-tag-icon.is-colored,button.rssd-works-tag-look.is-colored,button.rssd-tag-icon-choice.is-colored{color:var(--rssd-tag)}
button.rssd-works-tagged.is-colored,button.rssd-works-tag-toggle.is-colored{border-color:color-mix(in srgb,var(--rssd-tag) 45%,var(--background-modifier-border))}
button.rssd-works-tagged.is-colored.is-filtering,button.rssd-works-tag-toggle.is-colored.is-on{border-color:var(--rssd-tag);background:color-mix(in srgb,var(--rssd-tag) 14%,transparent);color:var(--text-normal)}
svg.rssd-brand-icon{width:12px;height:12px;stroke:none}
button.rssd-works-tag-toggle.is-styling{outline:2px solid var(--interactive-accent);outline-offset:1px}
.rssd-works-tag-check svg{width:11px;height:11px}
button.rssd-works-tag-look{display:inline-flex;align-items:center;justify-content:center;flex:none;width:24px;height:24px;padding:0;border:1px solid var(--background-modifier-border);border-radius:var(--radius-s);background:var(--background-primary);box-shadow:none;color:var(--text-muted);cursor:pointer}
button.rssd-works-tag-look.is-active{border-color:var(--interactive-accent)}
button.rssd-works-tag-look svg{width:14px;height:14px}
.rssd-tag-palette{display:grid;gap:4px;padding:6px;border-radius:var(--radius-s);background:var(--background-primary)}
.rssd-tag-palette-colors{display:flex;flex-wrap:wrap;gap:5px}
button.rssd-tag-color{width:18px;height:18px;padding:0;border:2px solid var(--background-primary);border-radius:50%;background:var(--rssd-tag);box-shadow:0 0 0 1px var(--background-modifier-border);cursor:pointer}
button.rssd-tag-color.is-none{background:linear-gradient(to top right,transparent 44%,var(--text-faint) 45%,var(--text-faint) 55%,transparent 56%)}
button.rssd-tag-color.is-on{box-shadow:0 0 0 2px var(--interactive-accent)}
.rssd-tag-palette-icons{display:grid;grid-template-columns:repeat(auto-fill,26px);gap:2px;max-height:112px;overflow-y:auto}
button.rssd-tag-icon-choice{display:flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:0;border-radius:var(--radius-s);background:none;box-shadow:none;color:var(--text-muted);cursor:pointer}
button.rssd-tag-icon-choice:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
button.rssd-tag-icon-choice.is-on{background:color-mix(in srgb,var(--interactive-accent) 16%,transparent);color:var(--text-accent)}
button.rssd-tag-icon-choice svg{width:15px;height:15px}
button.rssd-works-tag-link.is-active{font-weight:var(--font-semibold)}
.rssd-works-tag-count{color:var(--text-faint);font-variant-numeric:tabular-nums}
button.rssd-works-tag-add{border-style:dashed;background:none;color:var(--text-faint)}
button.rssd-works-tag-add.is-active{border-style:solid;border-color:var(--interactive-accent);color:var(--text-accent)}
/* A work with no tag: the way to add one is at the end of the facts row, on the card under the pointer or the open card. */
button.rssd-works-tag-add.is-lone{margin-left:auto;height:16px;padding:0 5px;opacity:0}
.rssd-works-card:hover button.rssd-works-tag-add.is-lone,.rssd-works-card.is-active button.rssd-works-tag-add.is-lone,button.rssd-works-tag-add.is-lone.is-active,button.rssd-works-tag-add.is-lone:focus-visible{opacity:1}
.rssd-works-tag-editor{display:grid;gap:6px;margin-top:2px;padding:8px;border:1px solid var(--background-modifier-border);border-radius:var(--radius-s);background:var(--background-secondary);cursor:default}
.rssd-works-tag-group{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.rssd-works-tag-group-name{flex:0 0 100%;color:var(--text-faint);font-size:var(--font-ui-smaller)}
button.rssd-works-tag-toggle{background:var(--background-primary)}
.rssd-works-tag-note,.rssd-works-tag-foot{color:var(--text-faint);font-size:var(--font-ui-smaller)}
.rssd-works-tag-new{display:flex;gap:4px;min-width:0}
.rssd-works-tag-new input{flex:1 1 0;min-width:0;height:24px;padding:0 6px;font-size:var(--font-ui-smaller)}
.rssd-works-tag-new input.rssd-works-tag-new-group{flex:0 1 84px}
.rssd-works-tag-new button{flex:none;height:24px;padding:0 8px;font-size:var(--font-ui-smaller)}
.rssd-works-tag-foot{display:flex;align-items:center;gap:10px}
.rssd-works-tag-foot span{margin-right:auto}
button.rssd-works-tag-link{height:auto;padding:0;border:0;background:none;box-shadow:none;color:var(--text-accent);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-tag-picker-work{margin:0 0 var(--size-4-2);font-weight:var(--font-semibold)}
.rssd-filter-note{margin-top:4px;color:var(--text-faint);font-size:var(--font-ui-smaller)}
.rssd-filter-saved,.rssd-filter-save{display:flex;align-items:center;gap:4px;margin-bottom:4px}
.rssd-filter-panel button.rssd-filter-saved-name{flex:1 1 auto;min-width:0;height:auto;padding:2px 8px;justify-content:flex-start;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--font-ui-smaller)}
.rssd-filter-save input{flex:1 1 auto;min-width:0;font-size:var(--font-ui-smaller)}.rssd-filter-panel .rssd-filter-save button{flex:0 0 auto;height:auto;padding:2px 10px;font-size:var(--font-ui-smaller)}
/* Which language's works are listed: shown only in a vault that has English works. */
.rssd-works-locale{flex:0 0 auto;min-width:24px;justify-content:center;font-size:var(--font-ui-smaller);font-weight:var(--font-semibold)}
.rssd-works-list{flex:1 1 auto;padding:var(--size-2-2) var(--size-2-2) var(--size-4-2)}
.rssd-works-row{display:flex;align-items:center;gap:6px;padding:3px 6px;border-radius:var(--radius-s);font-size:var(--font-ui-small);cursor:pointer;min-width:0}
.rssd-works-row:hover{background:var(--background-modifier-hover)}
.rssd-works-row.is-active{background:var(--background-modifier-active-hover);color:var(--text-normal)}
.rssd-works-dot{flex:0 0 7px;width:7px;height:7px;border-radius:50%;background:var(--background-modifier-border)}
.rssd-works-dot.is-synced{background:var(--color-green)}.rssd-works-dot.is-edited{background:var(--color-orange)}.rssd-works-dot.is-saving{background:var(--color-blue)}.rssd-works-dot.is-conflict{background:var(--color-red)}.rssd-works-dot.is-unlinked{background:var(--text-faint)}
.rssd-works-date{flex:0 0 auto;color:var(--text-faint);font-size:var(--font-ui-smaller);font-variant-numeric:tabular-nums}
.rssd-works-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rssd-works-more,.rssd-works-empty{padding:4px 6px;color:var(--text-muted);font-size:var(--font-ui-smaller);cursor:pointer}
.rssd-works-empty{cursor:default;padding:var(--size-4-3) var(--size-4-2)}
.rssd-works-foot{position:sticky;bottom:0;padding:var(--size-4-1) var(--size-4-2);border-top:1px solid var(--background-modifier-border);background:var(--background-secondary);color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-works-foot-body{display:flex;align-items:center;gap:var(--size-4-2)}
/* The footer's stages: a bar along its top edge (sliding while updating, filling while saving), a spinning icon
   on the busy button, then a short check-mark pop when done or a shake when something was not saved. */
.rssd-works-progress{position:absolute;left:0;top:-1px;height:2px;width:0;background:var(--interactive-accent);opacity:0;transition:width .35s ease,opacity .4s ease}
.rssd-works-progress.is-active{opacity:1}
.rssd-works-progress.is-sliding{width:30%;animation:rssd-slide 1.2s ease-in-out infinite}
.rssd-works button.rssd-works-pull{display:inline-flex;align-items:center;gap:4px}
.rssd-works-pull-icon{display:flex}.rssd-works-pull-icon svg{width:12px;height:12px}
.rssd-works-pull.is-busy .rssd-works-pull-icon svg{animation:rssd-spin .9s linear infinite}
.rssd-works button.rssd-works-pull.is-done{color:var(--color-green);animation:rssd-pop .45s ease-out}
.rssd-works button.rssd-works-pull.is-failed{color:var(--color-red);animation:rssd-shake .4s ease-in-out}
.rssd-works-pulled.is-fresh{animation:rssd-fade .6s ease-out}
/* Update and Save in the sidebar's tab bar: icons with a count badge, a thin bar under them while busy. */
/* Obsidian flashes a tab header yellow for 750ms when revealLeaf switches tabs. The active tab's two
   bottom corners are drawn separately in the tab colour, so the flash left square notches there. */
.workspace-split.mod-root .workspace-tab-header.is-flashing{background-color:var(--tab-background-active)!important;color:var(--tab-text-color-focused-active);mix-blend-mode:normal;border-radius:var(--tab-radius-active);transition:none}
.workspace-split.mod-root .workspace-tab-header.is-flashing:not(.is-active){background-color:transparent!important}
/* One tab per work: an output tab behind another is folded away, and in front it stands in for its work's note. */
.workspace-tab-header.rssd-tab-folded{display:none}
/* The same switch at the start of the header of a work's three tabs: which form this is, and the way to the others. */
.rssd-form-switch{display:inline-flex;align-items:center;flex:0 0 auto;gap:2px;margin:0 var(--size-4-3) 0 var(--size-2-2);padding:3px;border:1px solid var(--background-modifier-border);border-radius:9px;background:var(--background-secondary);-webkit-app-region:no-drag}
.rssd-form-switch button{display:inline-flex;align-items:center;gap:5px;flex:none;height:24px;padding:0 10px;margin:0;border:0;border-radius:6px;background:none;box-shadow:none;color:var(--text-muted);font-size:var(--font-ui-small);line-height:24px;cursor:pointer;transition:background-color .12s,color .12s}
.rssd-form-switch button svg{width:14px;height:14px}
.rssd-form-switch button:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
.rssd-form-switch button:focus-visible{outline:2px solid var(--interactive-accent);outline-offset:1px}
.rssd-form-switch button[aria-checked="true"]{background:var(--background-primary);color:var(--text-normal);font-weight:var(--font-semibold);box-shadow:0 0 0 1px var(--background-modifier-border),0 1px 3px rgba(0,0,0,.18)}
.rssd-form-switch button[aria-checked="true"] svg{color:var(--interactive-accent)}
/* The left sidebar's tab icons are hidden: the ribbon switches between Files, Search and Works. */
body.rssd-one-row .mod-left-split .workspace-tab-header-container-inner{display:none}
body.rssd-one-row .mod-left-split .workspace-tab-header-container .workspace-tab-header-spacer{flex:1 1 auto}
.rssd-works-headbar{position:relative;display:flex;align-items:center;margin-left:var(--size-2-2);-webkit-app-region:no-drag}
.rssd-works-headbar-body{display:flex;align-items:center;gap:2px}
.rssd-works-headbar .rssd-works-progress{top:auto;bottom:-3px}
.rssd-works-headbar button.rssd-works-headbutton{position:relative;height:auto;padding:var(--size-2-2);border:0;background:none;box-shadow:none}
.rssd-works-headbar button.rssd-works-headbutton:disabled{opacity:.45;cursor:default}
.rssd-works-headbar button.rssd-works-headbutton.has-edits{color:var(--interactive-accent)}
.rssd-works-headbar button.is-busy svg{animation:rssd-spin .9s linear infinite}
.rssd-works-headbar button.is-done{color:var(--color-green);animation:rssd-pop .45s ease-out}
.rssd-works-headbar button.is-failed{color:var(--color-red);animation:rssd-shake .4s ease-in-out}
.rssd-works-headbadge{position:absolute;top:-2px;right:-4px;min-width:14px;height:14px;padding:0 3px;border-radius:7px;background:var(--interactive-accent);color:var(--text-on-accent);font-size:9px;line-height:14px;text-align:center;pointer-events:none}
@keyframes rssd-slide{from{left:-30%}to{left:100%}}
@keyframes rssd-spin{to{transform:rotate(360deg)}}
@keyframes rssd-pop{0%{transform:scale(.92);opacity:.5}60%{transform:scale(1.06)}100%{transform:scale(1);opacity:1}}
@keyframes rssd-shake{0%,100%{transform:translateX(0)}25%{transform:translateX(-3px)}75%{transform:translateX(3px)}}
@keyframes rssd-fade{from{opacity:.2}to{opacity:1}}
@media (prefers-reduced-motion:reduce){.rssd-works-foot *{animation:none!important;transition:none!important}}
.rssd-works-pulled{flex:1 1 auto}
.rssd-works button.rssd-works-pull{height:auto;padding:2px 10px;font-size:var(--font-ui-smaller)}
/* Cards: the title, what needs attention, the first picture, then the date, length and picture count. The
   open work's card also carries its actions. */
.rssd-works-card{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;margin:0 2px 6px;padding:7px 8px 6px;border:1px solid var(--background-modifier-border);border-radius:var(--radius-s);background:var(--background-primary);cursor:pointer}
.rssd-works-card:hover{border-color:var(--background-modifier-border-hover)}
.rssd-works-card.is-active{border-color:var(--interactive-accent)}
.rssd-works-card-body{min-width:0}
.rssd-works-card-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere;color:var(--text-normal);font-size:var(--font-ui-small);font-weight:var(--font-medium);line-height:1.35}
.rssd-works-status{cursor:help}.rssd-works-status .rssd-works-fact-icon svg{width:14px;height:14px}
.rssd-works-status.is-success{color:var(--color-green)}.rssd-works-card.rssd-works-topic{border-style:dashed;background:var(--background-modifier-hover);color:var(--text-faint)}.rssd-works-topic .rssd-works-card-title,.rssd-works-row.rssd-works-topic .rssd-works-title{color:var(--text-muted)}.rssd-works-topic .rssd-works-section{opacity:.75}.rssd-works-row.rssd-works-topic{background:var(--background-modifier-hover)}.rssd-works-row.rssd-works-topic .rssd-works-status{margin-right:4px}.rssd-works-type{display:inline-flex;vertical-align:-2px;margin-right:4px;color:var(--text-muted)}.rssd-works-type svg{width:13px;height:13px}
.rssd-works-writer:has(.rssd-works-actions){overflow:visible}.rssd-works-writer .rssd-works-actions{display:inline-flex;gap:0;margin-left:auto;padding:0;border:0}.rssd-works-actions .rssd-works-action.clickable-icon{padding:1px 3px;height:auto;border-radius:var(--radius-s)}.rssd-works-actions .rssd-works-action.is-active{background:var(--background-modifier-active-hover);color:var(--text-accent)}.rssd-works-actions .rssd-works-action svg{width:13px;height:13px}
.rssd-works-status.is-warning{color:var(--color-orange)}.rssd-works-status.is-danger{color:var(--color-red)}.rssd-works-status.is-site{color:var(--color-blue)}.rssd-works-status.is-plain{color:var(--text-faint)}
.rssd-works-facts{display:flex;flex-wrap:wrap;gap:2px 10px;color:var(--text-muted);font-size:var(--font-ui-smaller);font-variant-numeric:tabular-nums}
.rssd-works-fact,.rssd-works-writer{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
.rssd-works-fact-icon{display:flex}.rssd-works-fact-icon svg{width:12px;height:12px}
.rssd-works-fact.is-missing,.rssd-works-writer.is-missing{color:var(--text-faint)}
.rssd-works-fact.is-absent>span:last-child{text-decoration:line-through}
.rssd-works-machine{display:inline-flex;align-items:center;gap:3px;margin-left:10px}
.rssd-works-writer{grid-column:1/-1;min-width:0;overflow:hidden;color:var(--text-muted);font-size:var(--font-ui-smaller);text-overflow:ellipsis}
.rssd-works-actions{grid-column:1/-1;display:flex;flex-wrap:wrap;gap:4px;margin-top:2px;padding-top:6px;border-top:1px solid var(--background-modifier-border)}
.rssd-works button.rssd-works-action{display:inline-flex;align-items:center;gap:4px;height:auto;padding:2px 8px;font-size:var(--font-ui-smaller)}
.rssd-works-action-icon{display:flex}.rssd-works-action-icon svg{width:12px;height:12px}
.rssd-details,.rssd-outline{padding:var(--size-4-2) var(--size-4-3);font-size:var(--font-ui-small)}
.rssd-outline-item{display:block;width:100%;text-align:left;padding:3px var(--size-2-2);border-radius:var(--radius-s);color:var(--text-muted);cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rssd-outline-item:hover{background:var(--background-modifier-hover);color:var(--text-normal)}
.rssd-outline-item.is-level-1{color:var(--text-normal);font-weight:var(--font-semibold)}
.rssd-details-empty{color:var(--text-muted);padding:var(--size-4-2) 0}
.rssd-details-field{margin-bottom:var(--size-4-3)}
.rssd-details-label{display:block;margin-bottom:var(--size-2-1);color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-details-input{width:100%;font-size:var(--font-ui-small)}
textarea.rssd-details-input{resize:vertical;min-height:4.5em;line-height:var(--line-height-normal)}
.rssd-details-meter{display:flex;gap:var(--size-4-2);justify-content:flex-end;margin-top:2px}
.rssd-details-count{color:var(--text-faint);font-size:var(--font-ui-smaller);font-variant-numeric:tabular-nums}
.rssd-details-count.is-over{color:var(--text-warning)}
.rssd-details-checks{margin:var(--size-4-2) 0 var(--size-4-3);padding:var(--size-4-2);border-radius:var(--radius-s);background:var(--background-secondary)}
.rssd-details-check{color:var(--text-warning);font-size:var(--font-ui-smaller);line-height:var(--line-height-tight);margin-top:2px}
.rssd-details-link{border-top:1px solid var(--background-modifier-border);padding-top:var(--size-4-2)}
.rssd-details-link>summary{cursor:pointer;color:var(--text-muted);font-size:var(--font-ui-smaller)}
.rssd-details-state{margin:var(--size-4-2) 0;color:var(--text-normal)}
.rssd-details-row{display:flex;gap:var(--size-4-2);padding:2px 0;font-size:var(--font-ui-smaller)}
.rssd-details-key{flex:0 0 7.5em;color:var(--text-muted)}
.rssd-details-value{flex:1 1 auto;min-width:0;overflow-wrap:anywhere;color:var(--text-normal);font-family:var(--font-monospace)}
.rssd-details-note{margin-top:var(--size-4-2);color:var(--text-faint);font-size:var(--font-ui-smaller)}
.rssd-details-work{margin-bottom:var(--size-4-3)}
.rssd-details-work .rssd-details-meter{flex-wrap:wrap}
.rssd-details-source{font-family:var(--font-interface)}
.rssd-details-action{margin-top:var(--size-4-2)}
/* While a preview is built the last result stays visible, dimmed, under a spinner that follows the scroll. */
.rssd-preview-stage{position:relative;min-height:180px}
.rssd-preview-loading{position:absolute;inset:0;z-index:2;display:none;background:color-mix(in srgb,var(--background-primary) 78%,transparent)}
.rssd-preview-stage.is-loading>.rssd-preview-loading{display:block}
.rssd-preview-loading-box{position:sticky;top:56px;display:flex;align-items:center;gap:var(--size-4-2);width:max-content;max-width:calc(100% - 32px);margin:24px auto 0;padding:var(--size-4-2) var(--size-4-4);background:var(--background-primary);border:1px solid var(--background-modifier-border);border-radius:var(--radius-m);box-shadow:var(--shadow-s)}
.rssd-preview-spinner{flex:0 0 auto;width:18px;height:18px;border:2px solid var(--background-modifier-border);border-top-color:var(--interactive-accent);border-radius:50%;animation:rssd-spin .8s linear infinite}
.rssd-preview-loading-text{color:var(--text-muted);font-size:var(--font-ui-small)}
@keyframes rssd-spin{to{transform:rotate(360deg)}}
@media (prefers-reduced-motion:reduce){.rssd-preview-spinner{animation-duration:2.4s}}
.rssd-work-header .rssd-date,.nav-file-title-content .rssd-date{color:var(--text-faint);font-size:var(--font-ui-smaller);margin-right:.5em;font-variant-numeric:tabular-nums}
`;
const http=request=>requestUrl(request);
// The device key's own path to the Center. A 401 answer means the key was revoked (or deleted) at the Center.
export const CENTER_KEYS_PATH='/rssd?tab=workers';
// The folder cards were last exported to, kept on this device only.
// Cards leave the vault under the work's title, not its note name, which is an ID.
const cardName=(file,cards)=>cards?.title||file.basename;
const CARD_EXPORT_KEY='rssd-card-export-folder',CARD_COPY_KEY='rssd-card-copy-panel';

class CodeModal extends Modal{
 constructor(app,info){super(app);this.info=info;}
 onOpen(){
  const {contentEl}=this;contentEl.createEl('h3',{text:'Approve this device in your browser'});
  contentEl.createEl('p',{text:'Open the link, check the code and choose the spaces this vault may use.'});
  contentEl.createEl('p').createEl('a',{text:this.info.verificationUriComplete,href:this.info.verificationUriComplete});
  contentEl.createEl('h2',{text:this.info.userCode});
  contentEl.createEl('p',{text:'This window closes when you approve. Closing it cancels the login.'});
 }
 onClose(){this.contentEl.empty();this.onCancel?.();}
}

// The external-post tags of one edition: tick the ones that are true now, from the organization's shared list. Tags
// are people's own words ("文章已发", "贴图待发"); the platform only gives a tag its icon. A tag not in the list yet is
// made here, and then everyone picks it. Who changed what is taken from the device key at the Center.
class TagPickerModal extends Modal{
 constructor(app,plugin,file){super(app);this.plugin=plugin;this.file=file;}
 onOpen(){
  const {contentEl}=this,plugin=this.plugin,target=plugin.postTarget(this.file);
  contentEl.addClass('rssd-tag-picker');
  contentEl.createEl('h3',{text:'外发标记'});
  // Opened from the Works list as well, where the work is not the one in the editor: say which it is.
  const workTitle=String(this.app.metadataCache.getFileCache(this.file)?.frontmatter?.title||this.file.basename);
  contentEl.createEl('p',{cls:'rssd-tag-picker-work',text:workTitle});
  contentEl.createEl('p',{text:'勾上现在属实的标记（第 '+target.revision+' 版），去掉不再属实的。标记的意思就是它的字面意思；平台只决定图标。'});
  const current=plugin.tagsOfFile(this.file),chosen=new Set(Object.keys(current));
  let url='';
  const list=contentEl.createDiv({cls:'rssd-tag-picker-list'});
  const draw=()=>{
   list.empty();
   const byId=plugin.postTagsById(target.workspaceId),shown=Object.values(byId).filter(tag=>!tag.retiredAt||chosen.has(tag.id)||current[tag.id]);
   const groups=postTagGroups(shown,{all:true});
   if(!groups.length)list.createDiv({cls:'setting-item-description',text:'标记清单还是空的，或还没从 Center 读到。可以在下面新建一个。'});
   for(const group of groups){
    list.createEl('h4',{text:group.retired?'已停用':group.group||'未分组'});
    for(const tag of group.tags){
     const row=list.createEl('label',{cls:'rssd-tag-picker-row'});
     const box=row.createEl('input',{type:'checkbox'});box.checked=chosen.has(tag.id);
     // A retired tag can be taken off but not put on again.
     box.disabled=!!tag.retiredAt&&!chosen.has(tag.id);
     box.addEventListener('change',()=>{if(box.checked)chosen.add(tag.id);else chosen.delete(tag.id);});
     paintTag(drawTagIcon(row.createSpan({cls:'rssd-tag-icon'}),tagIcon(tag)),tagColor(tag));
     row.createSpan({text:tag.text});
     if(tag.platform&&POST_PLATFORMS[tag.platform]&&POST_PLATFORMS[tag.platform].label!==group.group)row.createSpan({cls:'rssd-tag-platform',text:POST_PLATFORMS[tag.platform].label});
     const entry=current[tag.id];if(entry)row.setAttribute('aria-label','已挂上，第 '+entry.revision+' 版'+(entry.actorName?'，'+entry.actorName:''));
    }
   }
  };
  draw();
  new Setting(contentEl).setName('链接').setDesc('选填，帖子的 https 地址，记在这次新勾上的标记上').addText(t=>{t.setPlaceholder('https://').onChange(v=>{url=v;});t.inputEl.style.width='18em';});
  // A new tag: its own words, a group to sit in, and a platform for the icon.
  const create=contentEl.createEl('details',{cls:'rssd-tag-picker-new'});create.createEl('summary',{text:'清单里没有？新建一个标记'});
  let text='',group='',platform='';
  const groupsKnown=[...new Set(Object.values(plugin.postTagsById(target.workspaceId)).map(tag=>tag.group).filter(Boolean))];
  new Setting(create).setName('标记文字').setDesc('最多 20 个字，例如“视频待剪”').addText(t=>t.onChange(v=>{text=v;}));
  new Setting(create).setName('组').setDesc('选填，例如“小红书”').addText(t=>{t.onChange(v=>{group=v;});const id='rssd-tag-groups';t.inputEl.setAttribute('list',id);const options=create.createEl('datalist',{attr:{id}});for(const g of groupsKnown)options.createEl('option',{value:g});});
  new Setting(create).setName('平台').setDesc('只决定图标').addDropdown(d=>{d.addOption('','不选');for(const [id,info] of Object.entries(POST_PLATFORMS))d.addOption(id,info.label);d.onChange(v=>{platform=v;});});
  new Setting(create).addButton(b=>b.setButtonText('新建并勾上').onClick(async()=>{
   b.setDisabled(true);
   try{const tag=await plugin.createPostTag(target.workspaceId,{text,group,platform});chosen.add(tag.id);draw();new Notice('已新建标记：'+tagName(tag),5000);create.open=false;}
   catch(error){new Notice('没有新建：'+(error?.message||error),8000);}
   finally{b.setDisabled(false);}
  }));
  const submit=async()=>{
   try{
    const changed=await plugin.setPostTags(this.file,[...chosen],{url:url.trim()||undefined});
    new Notice(changed?'外发标记已更新。':'外发标记没有变化。',5000);this.close();
   }catch(error){new Notice(error?.code==='invalid_url'?'链接要以 https:// 开头。':'没有保存：'+(error?.message||error),8000);}
  };
  new Setting(contentEl).addButton(b=>b.setButtonText('取消').onClick(()=>this.close())).addButton(b=>b.setButtonText('保存').setCta().onClick(()=>void submit()));
  // Read the list again, so a tag a colleague made a minute ago is there.
  void plugin.refreshPostTags(target.workspaceId).then(changed=>{if(changed&&this.contentEl.isConnected)draw();});
 }
 onClose(){this.contentEl.empty();}
}

// Tags for several works at once: the works the Works list shows now. Each tag is left alone, put on or taken off;
// a work that already matches is not touched, and one the Center does not have yet is skipped. Nothing is sent until
// the button is pressed, and the summary says how many works it will change.
// How many records a change to several works queues before it sends them (the queue keeps QUEUE_LIMIT).
const TAG_BATCH=40;
class TagBatchModal extends Modal{
 constructor(app,plugin,files,{narrowed=true,done=()=>{}}={}){super(app);this.plugin=plugin;this.files=files;this.narrowed=narrowed;this.done=done;}
 onOpen(){
  const {contentEl}=this,plugin=this.plugin,files=this.files;
  contentEl.addClass('rssd-tag-batch');
  contentEl.createEl('h3',{text:'批量挂外发标记'});
  contentEl.createEl('p',{text:'对作品列表现在列出的 '+files.length+' 篇生效。每个标记选“挂上”或“去掉”，不选就不动。'});
  if(!this.narrowed)contentEl.createEl('p',{cls:'rssd-tag-batch-warning',text:'现在没有任何筛选：这是这种语言的全部作品。'});
  const byId=plugin.allPostTags(),choice=new Map(),list=contentEl.createDiv(),summary=contentEl.createDiv({cls:'rssd-tag-batch-summary'});
  const plan=()=>({add:[...choice].filter(([,v])=>v==='add').map(([id])=>id),remove:[...choice].filter(([,v])=>v==='remove').map(([id])=>id)});
  let run;
  const say=()=>{
   const {add,remove}=plan(),names=ids=>ids.map(id=>'“'+tagName(byId[id])+'”').join('、');
   summary.empty();
   if(!add.length&&!remove.length){summary.setText('还没有选标记。');run?.setDisabled(true);return;}
   const count=plugin.countTagChanges(files,{add,remove});
   summary.createDiv({text:[add.length?'挂上 '+names(add):'',remove.length?'去掉 '+names(remove):''].filter(Boolean).join('；')+'。'});
   summary.createDiv({text:count.changed+' 篇会有变化'+(count.untouched?'，'+count.untouched+' 篇已经是这样':'')+(count.skipped?'，'+count.skipped+' 篇还没存到 Center，会跳过':'')+'。'});
   run?.setDisabled(!count.changed);run?.setButtonText(count.changed?'给 '+count.changed+' 篇执行':'执行');
  };
  for(const group of postTagGroups(Object.values(byId))){
   list.createEl('h4',{text:group.group||'未分组'});
   for(const tag of group.tags){
    const row=list.createDiv({cls:'rssd-tag-batch-row'});paintTag(drawTagIcon(row.createSpan({cls:'rssd-tag-icon'}),tagIcon(tag)),tagColor(tag));row.createSpan({text:tag.text});
    const seg=row.createDiv({cls:'rssd-filter-segments'}),buttons={};
    for(const [id,label] of [['add','挂上'],['remove','去掉']]){
     const b=buttons[id]=seg.createEl('button',{cls:'rssd-filter-segment',text:label});b.setAttribute('aria-pressed','false');
     b.addEventListener('click',()=>{const on=choice.get(tag.id)===id;if(on)choice.delete(tag.id);else choice.set(tag.id,id);for(const [key,el] of Object.entries(buttons)){const active=choice.get(tag.id)===key;el.toggleClass('is-active',active);el.setAttribute('aria-pressed',String(active));}say();});
    }
   }
  }
  new Setting(contentEl).addButton(b=>b.setButtonText('取消').onClick(()=>this.close())).addButton(b=>{run=b;b.setButtonText('执行').setCta().onClick(async()=>{
   b.setDisabled(true);
   try{
    const result=await plugin.setPostTagsOfMany(files,plan(),(at,of)=>summary.setText('正在处理 '+at+' / '+of+'…'));
    const told=result.refused?'还有 '+result.waiting+' 条外发记录没发到 Center。先联网把它们发完，再批量挂标记。':
     '已改 '+result.changed+' 篇'+(result.skipped?'，跳过 '+result.skipped+' 篇':'')+(result.stopped?'；Center 连不上，后面的 '+result.left+' 篇没有动':'')+(result.waiting?'；'+result.waiting+' 条记录还在等待发到 Center':'')+'。';
    new Notice(told,result.stopped||result.refused?12000:6000);this.done();this.close();
   }catch(error){new Notice('没有完成：'+(error?.message||error),10000);b.setDisabled(false);}
  });});
  say();
 }
 onClose(){this.contentEl.empty();}
}

class WelcomeModal extends Modal{
 constructor(app,plugin){super(app);this.plugin=plugin;}
 onOpen(){
  const {contentEl}=this,plugin=this.plugin;
  contentEl.createEl('h3',{text:'连接 RSSD'});
  contentEl.createEl('p',{text:'填入你的 RSSD 密钥。密钥里有哪些站点，这个 vault 就下载哪些站点的作品，之后自动保持同步。'});
  let value='';
  new Setting(contentEl).setName('密钥').addText(t=>{t.inputEl.type='password';t.setPlaceholder('rssd_device_…').onChange(v=>{value=v;});t.inputEl.style.width='18em';window.setTimeout(()=>t.inputEl.focus(),0);})
   .addButton(b=>b.setButtonText('连接').setCta().onClick(async()=>{
    b.setDisabled(true);
    try{await plugin.adoptToken(value);this.close();await plugin.openWorks();}
    catch(error){new Notice('没有连接：'+error.message,12000);}
    finally{b.setDisabled(false);}
   }));
  const help=contentEl.createEl('p',{cls:'setting-item-description'});
  let origin='';try{origin=centerOrigin(plugin.settings.origin);}catch{}
  if(origin){help.appendText('还没有密钥？请管理员');const a=help.createEl('a',{text:'在 RSSD Center 生成密钥',href:origin+CENTER_KEYS_PATH});a.target='_blank';help.appendText('；管理员自己也可以');}
  const browser=help.createEl('a',{text:'用浏览器登录',href:'#'});help.appendText('。');
  browser.addEventListener('click',async event=>{
   event.preventDefault();this.close();
   try{await plugin.login({openBrowser:true});await plugin.openWorks();}
   catch(error){if(error?.code!=='cancelled')new Notice('Login failed: '+error.message,10000);}
  });
  contentEl.createEl('p',{text:'Center: '+plugin.settings.origin,cls:'setting-item-description'});
  new Setting(contentEl).addButton(b=>b.setButtonText('稍后').onClick(()=>this.close()));
 }
 onClose(){this.contentEl.empty();}
}

export default class RssdPlugin extends Plugin{
 async onload(){
  this.settings=Object.assign({},DEFAULTS,await this.loadData());
  // Baseline changes a previous session journaled but had not yet folded into the settings file.
  await this.log().load();
  this.operations=new OperationGate();
  // An empty address before any login takes the default Center, so a new vault needs no typing.
  if(!this.settings.origin&&!this.token()&&!this.settings.boundSpace){this.settings.origin=DEFAULT_ORIGIN;this.settings.boundOrigin=DEFAULT_ORIGIN;}
  if(!this.settings.boundOrigin)this.settings.boundOrigin=this.settings.origin;
  this.settings.boundSpace??=Object.keys(this.settings.baselines).find(k=>Object.keys(this.settings.baselines[k]||{}).length)||'';
  // Fixed once: a vault that already holds one space keeps it at its root; a new vault holds several spaces.
  this.settings.layout=layoutMode(this.settings);
  await this.saveSettings();
  this.registerView('rssd-works',leaf=>new WorksView(leaf,this));
  this.registerView(REVIEW_VIEW,leaf=>new ReviewSidebar(leaf,this));
  this.registerObsidianProtocolHandler('rssd-review',async({path})=>{
   if(path){
    const file=this.app.vault.getAbstractFileByPath(path);
    if(!(file instanceof TFile)||!this.isWork(file)){new Notice('找不到指定的 RSSD 文章');return;}
    await this.openWorkFile(file);
   }
   await this.openReviewSidebar();
  });
  this.addCommand({id:'review-sidebar',name:'打开当前作品面板',callback:()=>this.openReviewSidebar()});
  this.addRibbonIcon('panel-right','当前作品',()=>this.openReviewSidebar());
  // One place to switch the left sidebar: the ribbon has Files, Search and Works (the sidebar's own tab icons are
  // hidden on desktop), then the reader; the sidebar's top row keeps only Update and Save.
  this.addRibbonIcon('folder-closed','Files',()=>this.revealCore('file-explorer','file-explorer:open'));
  this.addRibbonIcon('search','Search',()=>this.revealCore('search','global-search:open'));
  this.addRibbonIcon('library','Works',()=>this.openWorks());
  this.addCommand({id:'works',name:'Show the Works list',callback:()=>this.openWorks()});
  this.registerView('rssd-reader',leaf=>new ReaderView(leaf,this));
  this.addRibbonIcon('book-open','RSSD reader',()=>this.openReader());
  this.addCommand({id:'reader',name:'Read site articles online',callback:()=>this.openReader()});
  // The Center's work centre in a tab: topic pool, calendar, workspaces and settings, as in a browser.
  this.registerView(CENTER_VIEW,leaf=>new CenterView(leaf,this));
  this.addRibbonIcon('layout-dashboard','RSSD Center',()=>this.openCenter());
  for(const [screen,label] of CENTER_SCREENS)this.addCommand({id:'center-'+screen,name:'Open the Center: '+label,callback:()=>this.openCenter(screen)});
  // The front Article or Cards tab shows its styles, refresh and copy here, in the status bar, rather than across
  // its top (desktop; mobile has no status bar and keeps them at the top).
  this.status=this.addStatusBarItem();this.setStatus(this.idleStatus());
  // The status item is the quick way in: reading, works, sync and login in one menu.
  this.status.addClass('mod-clickable');this.status.setAttribute('aria-label','RSSD');
  this.registerDomEvent(this.status,'click',event=>this.statusMenu().showAtMouseEvent(event));
  this.settingTab=new RssdSettings(this.app,this);this.addSettingTab(this.settingTab);
  // The topic pool: a vault that shows the demand queue of every authorized space (see pool-plugin.mjs).
  this.topicPool=installTopicPool(this,{Notice,TFile,Platform,parseYaml,stringifyYaml});

  this.addCommand({id:'login',name:'Log in to the RSSD Center',callback:()=>this.login().catch(error=>new Notice('Login failed: '+error.message))});
  this.addCommand({id:'pull',name:'Update works from the Center',callback:()=>this.pull()});
  this.addCommand({id:'save',name:'Save this work to the Center as a private draft',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)this.save(file);return true;}});
  this.addCommand({id:'copy-card-style-brief',name:'Copy the AI card style brief for this column',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)void this.copyCardStyleBrief(file);return true;}});
  this.addCommand({id:'copy-article',name:'Copy this work as a formatted article',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)void this.copyForWechat(file);return true;}});
  this.addCommand({id:'tag-external-post',name:'External-post tags of this work (外发标记)…',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)this.tagWork(file);return true;}});
  for(const [type,id] of SIDEBAR_VIEWS)this.registerView(type,leaf=>new LayoutPreview(leaf,this,type,id));
  // Panels saved by earlier versions open as the article view until the sidebar is arranged.
  for(const type of ['rssd-preview','rssd-wechat',...LEGACY_PANEL_VIEWS])this.registerView(type,leaf=>new LayoutPreview(leaf,this,type,'article'));
  this.addCommand({id:'preview-layout',name:'Preview this work\'s layout',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)void this.openPreview();return true;}});
  this.addCommand({id:'export-cards',name:'Export this work\'s cards to a folder',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file)||!desktop())return false;if(!checking)void this.exportCards(file);return true;}});
  this.addCommand({id:'rewrite-as-note',name:'Rewrite this article as a note',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file)||this.workType(file)!=='article')return false;if(!checking)void this.rewriteAsNote(file);return true;}});
  this.addCommand({id:'status',name:'Check sync state of all works',callback:()=>this.refreshStates()});
  this.addCommand({id:'spaces',name:'Show which spaces accept saves',callback:()=>this.showSpaces()});
  this.addCommand({id:'check-plugin-update',name:'Check for an RSSD plugin update',callback:()=>this.checkPluginUpdate({manual:true})});
  this.addCommand({id:'rollback-plugin',name:'Roll back the RSSD plugin to the previous version',callback:()=>this.rollbackPlugin()});
  // obsidian://rssd?vault=<vault>&do=login|pull|save|status|spaces[&path=Works/x.md] lets scripts and agents drive
  // the plugin. Any app or page can open such a link, so it only works when the vault opts in.
  this.registerObsidianProtocolHandler('rssd',params=>this.automate(params));
  // Update and Save live in the Works view, so it is loaded even while Files or Search is the tab shown.
  this.app.workspace.onLayoutReady(()=>{for(const leaf of this.app.workspace.getLeavesOfType('rssd-works'))void leaf.loadIfDeferred?.();});
  this.titleStyle=document.head.createEl('style',{text:TITLE_STYLE});if(!Platform.isMobile)document.body.addClass('rssd-one-row');
  const relabel=()=>{window.clearTimeout(this.titleTimer);this.titleTimer=window.setTimeout(()=>this.refreshTitles(),150);};
  this.app.workspace.onLayoutReady(relabel);
  for(const event of ['changed','resolved'])this.registerEvent(this.app.metadataCache.on(event,relabel));
  for(const event of ['layout-change','file-open','active-leaf-change'])this.registerEvent(this.app.workspace.on(event,relabel));
  // A work note's header has the controls for its forms (work-tabs.mjs).
  this.app.workspace.onLayoutReady(()=>this.syncWorkTabs());
  for(const event of ['layout-change','active-leaf-change'])this.registerEvent(this.app.workspace.on(event,()=>this.syncWorkTabs()));
  this.register(()=>this.syncWorkTabs({restore:true}));
  for(const event of ['create','rename','delete'])this.registerEvent(this.app.vault.on(event,relabel));
  // First launch: one button logs in and opens the reader. Afterwards the reader opens from the ribbon.
  // Work details have a tab of their own; the properties block in the article is hidden once they are there.
  this.addCommand({id:'details',name:'Show work details',callback:()=>this.openDetails()});
  this.addCommand({id:'outline',name:'Show the work outline',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)void this.openOutline();return true;}});
  this.addCommand({id:'cards',name:'Preview this work as cards',checkCallback:checking=>{
   const file=this.app.workspace.getActiveFile();if(!file||!this.isWork(file))return false;if(!checking)void this.openView('rssd-cards');return true;}});
  // Reading mode of a work note: context line, captions, reference list and brand line (see the reading styles).
  this.registerMarkdownPostProcessor((el,ctx)=>this.decorateReading(el,ctx));
  // The work in front is the one RSSD tabs and the next card click follow.
  this.registerEvent(this.app.workspace.on('file-open',file=>{if(file&&this.isWork(file))this.shownWork=file;}));
  this.app.workspace.onLayoutReady(()=>{void this.tidySidebar().catch(error=>console.error('RSSD sidebar',error));});
  this.app.workspace.onLayoutReady(()=>{if(!this.token())new WelcomeModal(this.app,this).open();});
  // The Center's card sets change without the works changing, so their index is read once at start too.
  this.app.workspace.onLayoutReady(()=>{this.cardsTimer=window.setTimeout(()=>{if(this.token()&&!this.settings.keyRevoked){void this.refreshIdentity().then(()=>this.refreshCloudCards());void this.reportClient();}},5000);});
  this.autoSync=new AutoSync({
   ready:()=>this.settings.autoSync!==false&&!this.settings.keyRevoked&&!!this.settings.origin&&this.syncSpaces().length>0&&!!this.token()&&!this.operations.active,
   lease:run=>{let locks;try{locks=globalThis.navigator?.locks;}catch{}return syncLease(locks,this.settings.origin)(run);},
   pull:async()=>{const result=await this.operations.run('automatic-pull',async()=>{await this.refreshIdentity();return this.multiSpace()?this.pullSpaces():this.pullAll(this.settings.workspaceId);});void this.refreshPublications();void this.refreshCloudCards();void this.flushExternalPosts().then(()=>this.refreshExternalPosts());return result;},
   save:path=>this.operations.run('automatic-save',async()=>{const at=this.locate(path);if(!at)return {state:'unchanged'};const engine=this.engine(at.space);if(!await engine.hasLocalChanges(at.space,at.rel))return {state:'unchanged'};return this.saveWork(at.space,path,engine);}),
   report:({path,error})=>{console.error('RSSD automatic sync',path||'',error?.code||'',error?.message||error);new Notice('RSSD automatic sync needs attention'+(path?' for '+path:'')+': '+saveFailureMessage(error),10000);}
  });
  this.registerEvent(this.app.vault.on('modify',file=>{if(!(file instanceof TFile))return;if(this.isWork(file))this.autoSync.mark(file.path);else if(this.locate(file.path)?.rel.startsWith(MEDIA_FOLDER+'/'))void this.markMedia(file.path);}));
  this.registerEvent(this.app.vault.on('create',file=>{if(file instanceof TFile&&this.isWork(file)){if(canonicalPathIdentity(this.locate(file.path).rel))this.autoSync.mark(file.path);else new Notice('RSSD: this new note is not linked to a Center work and has not been synced.',10000);}}));
  this.registerEvent(this.app.vault.on('rename',(file,oldPath)=>{if(file instanceof TFile)void this.recordPathChange('rename',oldPath,file.path);}));
  this.registerEvent(this.app.vault.on('delete',file=>{if(file instanceof TFile)void this.recordPathChange('delete',file.path);}));
  // Stagger open vaults; each successful scan repeats hourly. The scan also
  // rediscovers changes made while Obsidian was closed.
  let nextScan=Date.now()+startupDelay(this.multiSpace()?this.syncSpaces()[0]||'':this.settings.workspaceId,Object.keys(WECHAT_SITES));
  this.registerInterval(window.setInterval(()=>{
   // Fold journaled baselines into the settings file once saving has been quiet for half a minute.
   if(this.log().pending&&!this.operations.active&&Date.now()-this.log().lastRecord>30000)void this.saveSettings().catch(()=>{});
   if(this.autoSync.running||!this.autoSync.ready())return;const scan=Date.now()>=nextScan;if(scan){nextScan=Date.now()+300000;void this.queuePrivateAdditions();}void this.autoSync.tick({scan}).then(ok=>{if(scan&&ok)nextScan=Date.now()+3600000;});},10000));
  // Signed plugin updates: a few minutes after start, so opening the vault stays fast, then every three hours.
  this.app.workspace.onLayoutReady(()=>{this.updateCheckTimer=window.setTimeout(()=>void this.checkPluginUpdate(),60000+Math.floor(Math.random()*120000));});
  this.registerInterval(window.setInterval(()=>void this.checkPluginUpdate(),3*3600000));
 }
 pluginDir(){return this.manifest.dir||this.app.vault.configDir+'/plugins/'+this.manifest.id;}
 runningVersion(){return BUILD_VERSION||this.manifest.version;}
 /** Install a newer signed release from the Center, then reload into it once nothing is running. Only release
  * builds check by themselves; a manual check also installs a release the user rolled back from. */
 async checkPluginUpdate({manual=false}={}){
  if(this.unloaded||this.updating)return;
  if(this.updatePending){if(manual)new Notice('RSSD '+this.updatePending+' is installed and starts when the plugin reloads (or restart Obsidian).',10000);return;}
  if(!manual&&(this.settings.pluginUpdates===false||!BUILD_VERSION))return;
  if(!RELEASE_KEY){if(manual)new Notice('This RSSD build cannot check signed updates. Install a released version first.',10000);return;}
  this.updating=true;
  try{
   const result=await updateFromCenter({origin:this.settings.origin||DEFAULT_ORIGIN,http,adapter:this.app.vault.adapter,dir:this.pluginDir(),
    running:this.runningVersion(),appVersion:apiVersion,skipped:manual?null:this.settings.skippedPluginRelease,publicKey:RELEASE_KEY,stillWanted:()=>!this.unloaded});
   if(result.state==='cancelled')return;
   if(result.state==='installed'){
    this.updatePending=result.version;
    if(this.unloaded)return;
    if(this.settings.skippedPluginRelease&&manual){this.settings.skippedPluginRelease=null;await this.saveSettings();}
    new Notice('RSSD '+result.version+' is installed. The plugin reloads into it once no sync is running.',10000);this.reloadWhenIdle();
   }else if(manual)new Notice({none:'No RSSD release is published yet.',current:'RSSD '+this.runningVersion()+' is the latest version.',
    app_too_old:'RSSD '+result.version+' needs a newer Obsidian. Update Obsidian first.'}[result.state]||'RSSD '+this.runningVersion()+' is up to date.',8000);
  }catch(error){
   console.error('RSSD plugin update',error?.code||'',error?.message||error);
   // A refused release is worth one notice per version even when nobody asked; an unreachable Center is not.
   const refused=['update_unsigned','update_mismatch','update_invalid'].includes(error?.code);
   if(manual||(refused&&this.refusedNotice!==error.message)){this.refusedNotice=error.message;new Notice('RSSD update failed: '+error.message,10000);}
  }finally{this.updating=false;}
 }
 /** Reload into the installed files when no operation or sync is running; while one runs, wait, and after ten
  * minutes ask for a restart instead of interrupting it. */
 reloadWhenIdle(tries=0){
  if(this.unloaded)return;
  window.clearTimeout(this.reloadTimer);
  if(this.operations.active||this.autoSync?.running){
   if(tries<40)this.reloadTimer=window.setTimeout(()=>this.reloadWhenIdle(tries+1),15000);
   else new Notice('Restart Obsidian to start the updated RSSD plugin.',0);
   return;
  }
  const plugins=this.app.plugins,id=this.manifest.id;
  if(typeof plugins?.disablePlugin!=='function'||typeof plugins?.enablePlugin!=='function'){new Notice('Restart Obsidian to start the updated RSSD plugin.',0);return;}
  void this.operations.run('plugin-reload',async()=>{
   // Everything this instance journaled reaches the settings file before the next instance reads it.
   await this.saveSettings();
   const version=this.updatePending,running=this.runningVersion();
   await plugins.loadManifests?.();
   this.autoSync?.stop();
   await plugins.disablePlugin(id);
   // Obsidian registers a plugin before its onload runs and reports a failed start as false.
   if(await plugins.enablePlugin(id)!==false&&plugins.plugins?.[id])return;
   // The new version did not start: unload what is left of it, put the previous one back, skip the failed
   // release and start the previous one.
   console.error('RSSD did not start after updating to',version);
   try{
    await plugins.disablePlugin(id);
    const back=await rollback({adapter:this.app.vault.adapter,dir:this.pluginDir(),running});
    this.settings.skippedPluginRelease=newerVersion(this.settings.skippedPluginRelease,back.replaced||version);await this.saveSettings();
    await plugins.loadManifests?.();await plugins.enablePlugin(id);
    new Notice('RSSD '+version+' did not start, so RSSD '+back.version+' was put back.',0);
   }catch(error){console.error('RSSD rollback after a failed start',error);new Notice('RSSD '+version+' did not start. Reinstall the plugin.',0);}
  }).catch(error=>{console.error('RSSD reload',error);new Notice('Restart Obsidian to start the updated RSSD plugin.',0);});
 }
 async rollbackPlugin(){
  if(this.operations.active||this.updating){new Notice('Wait for the current RSSD operation or update check to finish, then roll back.');return;}
  try{
   const result=await rollback({adapter:this.app.vault.adapter,dir:this.pluginDir(),running:this.runningVersion()});
   // Not installed again automatically: a newer release still is, and so is this one after a manual check.
   const skipped=newerVersion(this.settings.skippedPluginRelease,newerVersion(result.replaced,this.runningVersion()));
   this.settings.skippedPluginRelease=skipped;await this.saveSettings();
   this.updatePending=result.version;
   new Notice('RSSD rolled back to '+result.version+'. Releases up to '+skipped+' will not be installed again automatically.',10000);this.reloadWhenIdle();
  }catch(error){new Notice('Rollback failed: '+error.message,10000);}
 }
 /** Queue every work whose private record is waiting in .rssd/private-additions, so it is saved even if its note is
  * unchanged. This runs on every scan; a work whose save was refused stays blocked until its note is edited. */
 async queuePrivateAdditions(){
  try{
   const adapter=this.app.vault.adapter;
   for(const space of this.syncSpaces()){
    const dir=this.spacePath(space,'.rssd/private-additions');if(!await adapter.exists(dir))continue;
    for(const file of (await adapter.list(dir)).files){
     const match=/([^/]+)\.(zh-CN|en)\.json$/.exec(file);if(match)this.autoSync.queueWaiting(this.spacePath(space,notePath(match[1],match[2])));
    }
   }
  }catch(error){console.error('RSSD private additions',error);}
 }
 async writeRun(record){
  try{await this.app.vault.adapter.write(this.manifest.dir+'/last-run.json',JSON.stringify({...record,at:new Date().toISOString()},null,2));}catch{}
 }
 async automate(params){
  try {
   if(!this.settings.allowAutomation)throw Object.assign(Error('Command links are off for this vault'),{code:'automation_off'});
   const request={...automationRequest(params),origin:centerOrigin(this.settings.origin),workspaceId:this.multiSpace()?'':this.settings.workspaceId},directory=this.manifest.dir+'/runs';
   if(!await this.app.vault.adapter.exists(directory))await this.app.vault.adapter.mkdir(directory);
   const record=await this.operations.run(request.action,()=>recordedOperation({request,
    read:async id=>{const p=directory+'/'+id+'.json';return await this.app.vault.adapter.exists(p)?JSON.parse(await this.app.vault.adapter.read(p)):null;},
    write:async record=>{await this.app.vault.adapter.write(directory+'/'+record.id+'.json',JSON.stringify(record,null,2));await this.writeRun(record);},
    execute:async()=>{
     if(request.action==='login')return this.performLogin({openBrowser:true});
     if(request.action==='pull')return this.multiSpace()?this.pullSpaces():this.pullAll(this.settings.workspaceId);
     if(request.action==='status')return this.statesAll();
     if(request.action==='spaces')return (await this.client().registry()).workspaces?.map(w=>({id:w.id,writable:w.writable===true,migrationState:w.migrationState??null}));
     return this.saveWork(this.spaceOf(request.path),request.path);
    }}));
   new Notice('RSSD '+request.action+': '+(record.error||record.state));
  }catch(error){new Notice('RSSD: '+error.message);}
 }
 async assertWritable(space=this.settings.workspaceId){
  if(Platform.isMobile)throw Error('RSSD is read-only on mobile');
  const reason=readOnlyReason(spaceInfo(await this.client().registry(),space),space);
  if(reason)throw Object.assign(Error(reason),{code:'migration_staged'});
 }
 /** Save the work note at vault path `path` of `space`. */
 async saveWork(space,vaultPath,engine=this.engine(space)){
  if(Platform.isMobile)throw Error('RSSD is read-only on mobile');
  if(!space)throw Error('This note is not in a space of this vault');
  const path=this.multiSpace()?this.locate(vaultPath)?.rel:vaultPath;
  if(!path)throw Error('This note is not in a space of this vault');
  const info=spaceInfo(await this.client().registry(),space);
  if(!info.found)throw Object.assign(Error(readOnlyReason(info,space)),{code:'forbidden'});
  if(info.writable){
   const local=await engine.noteFingerprint(path);
   if(local){const base=await engine.store.get(space,local.work.data.id,local.work.data.locale);if(base?.staged||base?.pending?.kind==='staged')await new StagedSyncEngine({engine}).promote(space,local.work.data.id,local.work.data.locale);}
   return engine.save(space,path);
  }
  if(info.migrationState==='staged')return new StagedSyncEngine({engine}).save(space,path);
  throw Object.assign(Error(readOnlyReason(info,space)),{code:'migration_staged'});
 }
 assertBinding(){
  if(centerOrigin(this.settings.origin)!==centerOrigin(this.settings.boundOrigin||this.settings.origin))throw Error('This login belongs to a different Center. Use a separate vault.');
  if(!this.multiSpace()&&this.settings.boundSpace&&this.settings.workspaceId!==this.settings.boundSpace)throw Error('This vault is bound to '+this.settings.boundSpace+'. Open a separate vault for another space.');
 }
 /** The Center this vault logs in to, for its web pages. */
 centerAddress(){return centerOrigin(this.settings.origin||DEFAULT_ORIGIN);}
 /** Show one screen of the Center's work centre: in a tab on a computer, in the browser on a phone. */
 async openCenter(screen=''){
  let origin;try{origin=this.centerAddress();}catch(error){new Notice(error.message);return;}
  if(Platform.isMobile){window.open(centerPageUrl(origin,{screen,embed:false}));return;}
  const leaf=this.app.workspace.getLeavesOfType(CENTER_VIEW)[0]||this.app.workspace.getLeaf('tab');
  await leaf.setViewState({type:CENTER_VIEW,active:true,state:{screen}});this.app.workspace.revealLeaf(leaf);
 }
 async openReader(){
  if(!this.token()){new WelcomeModal(this.app,this).open();return;}
  const leaf=this.app.workspace.getLeavesOfType('rssd-reader')[0]||this.app.workspace.getLeaf('tab');
  await leaf.setViewState({type:'rssd-reader',active:true});this.app.workspace.revealLeaf(leaf);
 }
 /** Reading needs only the login's Center, not the vault's sync space. */
 readClient(){
  if(centerOrigin(this.settings.origin)!==centerOrigin(this.settings.boundOrigin||this.settings.origin))throw Error('This login belongs to a different Center. Use a separate vault.');
  const token=this.token();if(!token||!this.settings.origin)throw Error('Log in to RSSD first');
  if(this.settings.keyRevoked)throw Error('这把密钥已被撤销。请在 设置 → RSSD 填入新的密钥。');
  return createCenterClient({http:this.keyHttp(token),origin:this.settings.origin,token});
 }
 /** Show the Works list in the left sidebar (one left by an earlier version elsewhere is moved there). */
 /** A work's private Center record ({privateEditorial, firstMachine}), read once per version and kept for the
  * session. Null when the Center has none. Read only. */
 privateRecord(file){
  const front=this.app.metadataCache.getFileCache(file)?.frontmatter||{},version=Number(front['rssd-version']),space=this.spaceOf(file);
  const key=space+':'+String(front['rssd-locale']||'zh-CN')+':'+String(front['rssd-id']||'')+':'+version;
  this.privateRecords??=new Map();
  if(!this.privateRecords.has(key)){
   const read=(async()=>{
    if(!front['rssd-id']||!Number.isSafeInteger(version)||version<1)return null;
    try{return await this.client().privateNotes(space,String(front['rssd-id']),version);}
    catch(error){if(error?.status===404)return null;this.privateRecords.delete(key);throw error;}
   })();
   read.then(value=>{read.value=value;},()=>{});
   this.privateRecords.set(key,read);
  }
  return this.privateRecords.get(key);
 }
 /** Marks a work note's reading view as a proofreading view. Runs on each rendered block; never edits the note. */
 decorateReading(el,ctx){
  if(inOutput(el))return;
  const file=ctx?.sourcePath?this.app.vault.getAbstractFileByPath(ctx.sourcePath):null;
  if(!(file instanceof TFile)||!this.isWork(file))return;
  const space=this.spaceOf(file),front=this.app.metadataCache.getFileCache(file)?.frontmatter||{},origin=wechatSite(space)?.origin||'';
  // Under the title: section, date and who wrote it, as on the work's card.
  const title=el.querySelector('h1');
  if(title&&!el.querySelector('.rssd-context')){
   const line=createDiv({cls:'rssd-context'}),sectionId=String(front['rssd-section']||'');
   const site=wechatSite(space),section=(SITE_SECTIONS[site?.id]||[]).find(item=>item.id===sectionId);
   if(section){const tag=line.createSpan({cls:'rssd-context-section',text:section.name}),accent=this.sectionAccentOf(sectionId,space);if(accent)tag.style.setProperty('--rssd-section',accent);}
   const date=fieldText(front.date);if(date)line.createSpan({text:date});
   let writer=null;try{const kept=this.app.loadLocalStorage?.(WRITERS_KEY)||{};writer=kept[space+':'+String(front['rssd-locale']||'zh-CN')+':'+String(front['rssd-id']||'')+':'+front['rssd-version']]||null;}catch{}
   const label=writerLabel(writer);if(label)line.createSpan({text:label+(writer?.machine?' · '+writer.machine:'')});
   // What the proof is of: which version, and how much there is to read. Counted from the note as it is now.
   line.prepend(createSpan({cls:'rssd-proof-badge',text:'校对稿'}));
   const draft=Number(front['rssd-version'])||0,live=Number(front['rssd-published-version'])||0;
   if(draft)line.createSpan({text:'稿件 v'+draft+(live?live===draft?' · 已发布':' · 网站是 v'+live:' · 未发布')});
   const facts=line.createSpan();
   void this.app.vault.cachedRead(file).then(text=>{
    const counted=noteFacts(text,{origin}),pictures=(text.match(/!\[\[[^\]]*\]\]|!\[[^\]]*\]\([^)]*\)/g)||[]).length;
    facts.setText([lengthText(counted.length,String(front['rssd-locale']||'zh-CN')),pictures+' 图',counted.references+' 条参考'].join(' · '));
   },()=>facts.remove());
   title.after(line);
  }
  // A caption under each picture, from its alt text; a missing one is shown as missing.
  for(const img of el.querySelectorAll('img')){
   const holder=img.closest('.image-embed,.internal-embed')||img;if(holder.nextElementSibling?.classList.contains('rssd-figcaption'))continue;
   const alt=String(img.getAttribute('alt')||'').trim(),named=alt&&!/\.(png|jpe?g|webp|gif|svg)$/i.test(alt);
   holder.after(createDiv({cls:'rssd-figcaption'+(named?'':' is-missing'),text:named?alt:'No caption'}));
  }
  // The reference heading sets the list after it apart.
  const heading=el.querySelector('h1,h2,h3,h4,h5,h6');
  if(heading&&/^(参考文献|参考资料|References|Bibliography|Sources)$/i.test(heading.textContent.trim()))el.addClass('rssd-reference-block');
  // Notes pinned to a paragraph, heading or picture: a mark that opens them in place. The record is read in the
  // background; the view is drawn again once it arrives.
  const pending=this.privateRecord(file);
  if(!('value' in pending)){if(!pending.redrawing){pending.redrawing=true;pending.then(()=>this.redrawReading(file),()=>{});}}
  else for(const row of rowNotes(pending.value?.privateEditorial)){
   if(!row.anchor)continue;
   const candidates=row.anchor.type==='image'?[...el.querySelectorAll('img')]:[...el.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6')];
   for(const node of candidates){
    const text=row.anchor.type==='image'?node.getAttribute('alt'):node.textContent;
    if(!anchorMatches(row.anchor.text,text)||node.dataset.rssdRowNote)continue;node.dataset.rssdRowNote='1';
    const holder=node.tagName==='IMG'?(node.closest('.image-embed,.internal-embed')||node):node;
    const mark=(holder===node&&node.tagName!=='IMG'?node:holder.parentElement).createSpan({cls:'rssd-row-note-mark'});setIcon(mark,'message-square');
    if(holder!==node||node.tagName==='IMG')holder.after(mark);
    mark.setAttribute('aria-label',row.notes.map(n=>n.label+'：'+n.text).join('\n'));
    const box=createDiv({cls:'rssd-row-note-box'});box.hide();
    for(const note of row.notes){box.createDiv({cls:'rssd-row-note-label',text:note.label});box.createDiv({cls:'rssd-row-note-text',text:note.text});}
    (node.tagName==='IMG'?mark:holder).after(box);
    mark.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();box.toggle(!box.isShown());});
    break;
   }
  }
  // The site's brand line, wherever it is mounted.
  for(const node of el.querySelectorAll('li,p')){
   const link=node.querySelector(':scope > a, :scope > p:first-child > a');
   if(link&&isBrandLine('['+link.textContent+']('+link.getAttribute('href')+')',origin)&&node.textContent.trim().startsWith(link.textContent.trim()))node.addClass('rssd-brand-line');
  }
 }
 /** Draw a work's reading views again, for marks that need the private record. */
 redrawReading(file){
  for(const leaf of this.app.workspace.getLeavesOfType('markdown'))if(leaf.view?.file===file)leaf.view.previewMode?.rerender?.(true);
 }
 /** Show one of Obsidian's own sidebar tabs (Files, Search), or open it with its own command if it was closed. */
 revealCore(type,command){
  const leaf=this.app.workspace.getLeavesOfType(type)[0];
  if(leaf){this.app.workspace.revealLeaf(leaf);return;}
  this.app.commands?.executeCommandById?.(command);
 }
 async openWorks(){
  const workspace=this.app.workspace;let leaf=workspace.getLeavesOfType('rssd-works').find(l=>l.getRoot?.()===workspace.leftSplit);
  if(!leaf){for(const old of workspace.getLeavesOfType('rssd-works'))old.detach();leaf=workspace.getLeftLeaf(false);if(!leaf)return;await leaf.setViewState({type:'rssd-works',active:true});}
  workspace.revealLeaf(leaf);
 }
 isWork(file){return file?.extension==='md'&&!!this.locate(file.path)?.rel.startsWith(WORKS_FOLDER+'/');}
 /** Whether this vault holds several spaces, each in a folder of its own. */
 multiSpace(){return this.settings.layout===SPACES;}
 layout(){return new VaultLayout({mode:this.settings.layout,space:this.settings.workspaceId,folders:this.settings.spaceFolders});}
 /** {space, rel} for a vault path: its space and the path inside that space's folder. */
 locate(path){return this.layout().locate(path);}
 /** The space of a work note (or any file in a space folder); '' when it belongs to none. */
 spaceOf(file){return this.locate(typeof file==='string'?file:file?.path)?.space||'';}
 /** The vault path of `rel` inside `space`. */
 spacePath(space,rel){return this.layout().path(space,rel);}
 /** The spaces this vault keeps in step with the Center. */
 syncSpaces(){
  if(isPoolVault(this.settings))return [];
  if(!this.multiSpace())return this.settings.workspaceId?[this.settings.workspaceId]:[];
  return (this.settings.spaces||[]).filter(space=>this.settings.syncSpaces?.[space]!==false&&this.settings.spaceFolders?.[space]);
 }
 /** Give each approved space a folder (named after its site) the first time it is seen. Folders never move. */
 assignSpaceFolders(spaces=this.settings.spaces||[]){
  if(!this.multiSpace())return false;
  const folders=this.settings.spaceFolders??={};let changed=false;
  for(const space of spaces)if(!folders[space]){folders[space]=spaceFolderName(space,{origin:wechatSite(space)?.origin,taken:Object.values(folders)});changed=true;}
  return changed;
 }
 /** Path protection records of one space, with paths inside its folder. */
 pathRecords(space){return this.multiSpace()?this.settings.pathRecordsBySpace?.[space]||{}:this.settings.pathRecords||{};}
 setPathRecords(space,records){if(this.multiSpace())(this.settings.pathRecordsBySpace??={})[space]=records;else this.settings.pathRecords=records;}
 setStatus(text){this.status?.setText(text);}
 /** How the running update is going ({checked, space, index, count}), shown in the Works list; null when none runs. */
 setPullProgress(progress){
  this.pullProgress=progress;
  for(const leaf of this.app.workspace?.getLeavesOfType?.('rssd-works')||[])if(leaf.view instanceof WorksView)leaf.view.renderFoot();
 }
 idleStatus(){const spaces=this.syncSpaces();if(this.token()&&this.settings.keyRevoked)return 'RSSD · 密钥失效';return this.token()?'RSSD'+(isPoolVault(this.settings)?' · topic pool':this.multiSpace()?(spaces.length===1?' · '+spaces[0]:spaces.length?' · '+spaces.length+' spaces':''):this.settings.workspaceId?' · '+this.settings.workspaceId:''):'RSSD · log in';}
 statusMenu(){
  const menu=new Menu(),loggedIn=!!this.token(),space=this.syncSpaces().length>0,active=this.app.workspace.getActiveFile();
  const login=()=>this.login({openBrowser:true,selectSyncSpace:false}).then(()=>this.setStatus(this.idleStatus())).catch(error=>{if(error?.code!=='cancelled')new Notice('Login failed: '+error.message,10000);});
  if(!loggedIn)menu.addItem(item=>item.setTitle('Log in to RSSD').setIcon('log-in').onClick(login));
  menu.addItem(item=>item.setTitle('Read site articles online').setIcon('book-open').onClick(()=>this.openReader()));
  if(loggedIn&&space){
   menu.addItem(item=>item.setTitle('Works list').setIcon('library').onClick(()=>this.openWorks()));
   menu.addItem(item=>item.setTitle('Update works from the Center').setIcon('download').onClick(()=>this.pull()));
   if(active&&this.isWork(active))menu.addItem(item=>item.setTitle('Save this work as a private draft').setIcon('upload').onClick(()=>this.save(active)));
   menu.addItem(item=>item.setTitle('Check sync state').setIcon('refresh-cw').onClick(()=>this.refreshStates()));
  }
  if(active&&this.isWork(active)){
   menu.addItem(item=>item.setTitle('Work details').setIcon('info').onClick(()=>this.openDetails()));
   menu.addItem(item=>item.setTitle('Preview layout').setIcon('file-text').onClick(()=>this.openPreview()));
   menu.addItem(item=>item.setTitle('Copy as formatted article').setIcon('copy').onClick(()=>this.copyForWechat(active)));
   menu.addItem(item=>item.setTitle('External-post tags…').setIcon('tags').onClick(()=>this.tagWork(active)));
  }
  menu.addSeparator();
  if(loggedIn)menu.addItem(item=>item.setTitle('Log in again').setIcon('log-in').onClick(login));
  menu.addItem(item=>item.setTitle('RSSD settings').setIcon('settings').onClick(()=>{const setting=this.app.setting;setting?.open();setting?.openTabById(this.manifest.id);}));
  return menu;
 }
 /** The device token: the one a browser login stored, or the Keychain secret chosen in Settings. */
 token(){return this.app.secretStorage.getSecret(this.settings.tokenSecret||TOKEN_SECRET);}
 /**
  * Use a device token created in the Center (Settings → 设备连接) and added to Obsidian's Keychain, instead of
  * approving this device in the browser. The token is checked with the Center before the vault uses it, and the
  * vault keeps only the secret's name.
  */
 async useKeychainToken(name){
  const token=name?this.app.secretStorage.getSecret(name):null;
  if(!token)throw Error('The Keychain has no secret named '+name);
  return this.adoptToken(token,{secretName:name});
 }
 saveSettings(){
  // Vault events and sync receipts may update different parts of settings at
  // once. Serialize writes and take the snapshot only when its turn starts so
  // a slow earlier write cannot erase a later path guard or request key.
  return this.log().checkpoint();
 }
 /** Baseline changes go to a small journal; the whole settings file is rewritten only at checkpoints. */
 log(){
  if(!this.settingsLog){
   const adapter=()=>this.app.vault.adapter,path=()=>this.manifest.dir+'/baselines.journal';
   this.settingsLog=new SettingsLog({settings:()=>this.settings,saveData:snapshot=>this.saveData(snapshot),files:{
    read:async()=>await adapter().exists(path())?adapter().read(path()):null,
    append:text=>adapter().append(path(),text),
    remove:async()=>{if(await adapter().exists(path()))await adapter().remove(path());},
   }});
  }
  return this.settingsLog;
 }

 /** The sync engine of one space. It sees that space's folder as its whole vault, so its rules are the same
  * in a single-space vault and in a vault of several spaces. */
 engine(space=this.settings.workspaceId){
  this.assertBinding();
  const token=this.token();if(!token||!this.settings.origin)throw Error('Log in to the RSSD Center first');
  if(!space)throw Error(this.multiSpace()?'No space to sync; check the spaces in the RSSD settings':'Choose a space in the RSSD settings');
  if(this.multiSpace()&&!this.settings.spaceFolders?.[space])throw Error('Space '+space+' has no folder in this vault yet');
  if(this.settings.keyRevoked)throw Object.assign(Error('这把密钥已被撤销。请在 设置 → RSSD 填入新的密钥。'),{code:'key_revoked'});
  const adapter=this.app.vault.adapter,vault=this.app.vault;
  return new SyncEngine({
   client:createCenterClient({http:this.keyHttp(token),origin:this.settings.origin,token}),
   pathRecords:()=>this.pathRecords(space),
   sectionPolicy:sectionId=>this.sectionPolicy(sectionId,space),
   yaml:{parse:parseYaml,stringify:stringifyYaml},
   vault:prefixedVault({
    read:async path=>await adapter.exists(path)?adapter.read(path):null,
    readBinary:async path=>await adapter.exists(path)?new Uint8Array(await adapter.readBinary(path)):null,
    write:async(path,content,{expectedContent=null}={})=>{await this.ensureFolder(path);const file=vault.getAbstractFileByPath(path);if(file instanceof TFile)await vault.process(file,current=>{if(current!==expectedContent)throw Object.assign(Error('Local edits were kept'),{code:'local_edit_during_pull'});return content;});else{if(expectedContent!==null)throw Object.assign(Error('The local file was moved or removed'),{code:'local_edit_during_pull'});await vault.create(path,content);}},
    writeBinary:async(path,bytes)=>{await this.ensureFolder(path);if(!await adapter.exists(path))await vault.createBinary(path,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));},
    remove:async path=>{if(await adapter.exists(path))await adapter.remove(path);},
   },this.layout().root(space)),
   store:{
    get:async(space,id,locale='zh-CN')=>baselineBucket(this.settings,space,locale)?.[id]??null,
    set:(space,id,value,locale='zh-CN')=>this.log().record({op:'set',space,id,locale,value}),
    delete:(space,id,locale='zh-CN')=>this.log().record({op:'delete',space,id,locale}),
    list:async(space,locale='zh-CN')=>Object.values(baselineBucket(this.settings,space,locale)||{}),
   },
  });
 }
 async pullAll(space,{onProgress=()=>{}}={}){
  const summary={downloaded:[],updated:[],skipped:[],conflicts:[],pending:[],failed:[],metadataPending:[],unchanged:0,removedFromCenter:[],transportByLocale:{}},engine=this.engine(space);
  const info=spaceInfo(await this.client().registry(),space);
  if(!info.found)throw Object.assign(Error(readOnlyReason(info,space)),{code:'forbidden'});
  let finished=false;
  try{
  for(const locale of LOCALES){
   if(info.writable){
    for(const base of await engine.store.list(space,locale))if(base.staged||base.pending?.kind==='staged'){
     try{await new StagedSyncEngine({engine}).promote(space,base.articleId,locale);}
     catch(error){if(error?.code==='network_error'||error?.retained||error?.status>=500)throw error;const id=locale==='zh-CN'?base.articleId:locale+'/'+base.articleId;if(!summary.conflicts.includes(id))summary.conflicts.push(id);}
    }
   }
   const result=await engine.pull(space,{locale,onProgress:progress=>onProgress({...progress,locale})});
   for(const key of ['downloaded','updated','skipped','conflicts','pending','metadataPending','removedFromCenter'])summary[key].push(...(result[key]||[]).map(id=>locale==='zh-CN'?id:locale+'/'+id));
   summary.failed.push(...(result.failed||[]).map(item=>({...item,locale})));summary.unchanged+=result.unchanged||0;
   summary.transportByLocale[locale]=result.transport;
   // A complete catalog replaces this language's pairing record; kept for the Works list's edition marks.
   ((this.settings.documents??={})[space]??={})[locale]=result.documents||{};
   if(!info.writable&&info.migrationState==='staged'){
    const overlay=await new StagedSyncEngine({engine}).pull(space,{locale});
    for(const key of ['updated','conflicts','pending'])for(const id of overlay[key]||[]){const name=locale==='zh-CN'?id:locale+'/'+id;if(!summary[key].includes(name))summary[key].push(name);}
   }
  }
  this.settings.lastPullAt=Date.now();finished=true;
  return summary;
  // Fold this pull's journal into the settings file. If that fails the journal still holds every change.
  // A pull that changed nothing is written too, so the Works list still knows when the space was last pulled.
  }finally{if(this.log().pending||finished)await this.saveSettings().catch(()=>{});}
 }
 /** Every work's sync state, by vault path, in every space this vault syncs. */
 async statesAll(){
  const states={};
  for(const space of this.syncSpaces()){
   const engine=this.engine(space);
   for(const locale of LOCALES)for(const [id,state] of Object.entries(await engine.states(space,{locale})))states[this.spacePath(space,notePath(id,locale))]=state;
  }
  return states;
 }
 /**
  * In a vault whose key includes RSSD Center: each site's newest website publications, so the Works list can mark
  * a publication that is stuck or still going. One read of 200 rows per site; a failure only leaves the old marks.
  */
 async refreshPublications(){
  if(!isCenterVault(this.settings))return;
  const state=this.settings.publicationState??={};
  for(const space of this.syncSpaces()){
   try{state[space]=latestPublications(await this.client().publications({workspaceId:space,limit:200}));}
   catch(error){console.error('RSSD publications',space,error?.status,error?.code,error?.message);}
  }
  await this.saveSettings().catch(()=>{});
  for(const leaf of this.app.workspace?.getLeavesOfType?.('rssd-works')||[])leaf.view?.render?.();
 }
 /**
  * The shared external-post tag list and the tags each work of every synced space carries, from the Center
  * (external-posts.mjs). A space whose Center does not keep them, or a failed read, keeps the old state.
  */
 async refreshExternalPosts(spaces=this.syncSpaces()){
  let client;try{client=this.client();}catch{return;}
  const state=this.settings.externalPostState??={};
  for(const space of spaces){
   try{
    if(!await client.externalPostsSupported(space))continue;
    const rows=[];
    for(let offset=0;offset<5000;offset+=500){const page=await client.externalPosts({workspaceId:space,limit:500,offset});rows.push(...page);if(page.length<500)break;}
    state[space]=spacePostState(await client.externalPostTags(),rows);
   }catch(error){console.error('RSSD external posts',space,error?.status,error?.code,error?.message);}
  }
  await this.saveSettings().catch(()=>{});
  this.redrawWorks();
 }
 /**
  * Which published works this device has annotated, per synced space (annotation-model.mjs). A Center without
  * annotations, or a failed read, keeps the old state; a space never read has none, and its works are not sorted
  * into 待标注 and 已标注.
  */
 async refreshAnnotations(spaces=this.syncSpaces()){
  let client;try{client=this.client();}catch{return;}
  const state=this.settings.annotationState??={};
  try{
   const formVersion=(await client.annotationForm())?.version;if(formVersion==null)return;
   for(const space of spaces){
    try{
     const rows=[];
     for(let offset=0;offset<5000;offset+=200){const page=await client.annotations({workspaceId:space,limit:200,offset});rows.push(...page);if(page.length<200)break;}
     state[space]=spaceAnnotationState(formVersion,rows);
    }catch(error){console.error('RSSD annotations',space,error?.status,error?.code,error?.message);}
   }
  }catch(error){if(error?.status!==404)console.error('RSSD annotations',error?.status,error?.code,error?.message);return;}
  await this.saveSettings().catch(()=>{});
  this.redrawWorks();
 }
 /** 'todo', 'done' or '' for one note (annotationStatus). */
 annotationOf(file){
  const p=this.app.metadataCache.getFileCache(file)?.frontmatter;if(!p?.['rssd-id'])return '';
  const space=this.spaceOf(file),locale=String(p['rssd-locale']||'zh-CN');
  return annotationStatus(this.settings.annotationState?.[space],{workId:baselineBucket(this.settings,space,locale)?.[String(p['rssd-id'])]?.workId,locale,publishedVersion:p['rssd-published-version'],kind:p['rssd-kind']});
 }
 /** A sheet was just submitted: the work is annotated from now on, without waiting for the next read. */
 async noteAnnotation(space,saved){
  const state=this.settings.annotationState??={};if(!state[space])return;
  state[space]=withAnnotated(state[space],saved);
  await this.saveSettings().catch(()=>{});this.redrawWorks();
 }
 /** The works still to annotate, newest first, as {key, file, annotation}; the list the "next" button walks. */
 annotationQueue(){
  const works=this.app.vault.getMarkdownFiles().filter(file=>this.isWork(file)).map(file=>({key:file.path,file,annotation:this.annotationOf(file),date:fieldText(this.app.metadataCache.getFileCache(file)?.frontmatter?.date)}));
  return works.sort((a,b)=>b.date.localeCompare(a.date)||a.key.localeCompare(b.key));
 }
 /** Open the next work that waits for annotation after `file`; false when none does. */
 async openNextToAnnotate(file){
  const next=nextToAnnotate(this.annotationQueue(),file?.path);
  if(!next){new Notice('没有其他待标注的作品了。');return false;}
  await this.openWorkFile(next.file);return true;
 }
 redrawWorks(){for(const leaf of this.app.workspace?.getLeavesOfType?.('rssd-works')||[])leaf.view?.render?.();}
 /** Read one space's tag list again; true when it changed. */
 async refreshPostTags(space){
  try{
   const client=this.client();if(!await client.externalPostsSupported(space))return false;
   const tags=(await client.externalPostTags()).map(postTag).filter(Boolean),state=this.settings.externalPostState??={};
   const before=JSON.stringify(state[space]?.tags||[]);
   state[space]={current:{},...state[space],tags};
   if(JSON.stringify(tags)===before)return false;
   await this.saveSettings().catch(()=>{});this.redrawWorks();return true;
  }catch{return false;}
 }
 /** One space's tags by ID, retired ones included. */
 postTagsById(space){return tagsById(this.settings.externalPostState,space);}
 /** Every tag of every synced space by ID (one organization's list is the same in each), for the Works filter. */
 allPostTags(){return Object.assign({},...Object.keys(this.settings.externalPostState||{}).map(space=>this.postTagsById(space)));}
 /** The Center edition a note is, for an external-post record; null when the note is not linked to one. */
 postTarget(file){return postTarget(this.settings,{space:this.spaceOf(file),properties:this.app.metadataCache.getFileCache(file)?.frontmatter});}
 /** The tags this edition carries, with ones changed here and not sent yet (see editionTags). */
 tagsOfFile(file){const target=this.postTarget(file);return target?editionTags(this.settings.externalPostState,this.settings.externalPostQueue,{space:target.workspaceId,...target}):{};}
 /**
  * Queue one external-post record and try to send it. `value` holds kind and the kind's fields. With `wait`,
  * returns once the queue was sent (or found unreachable). Returns the request, or null when the note has no Center
  * edition yet (nothing to name).
  */
 async notePost(file,value,{wait=false}={}){
  const target=this.postTarget(file);if(!target)return null;
  const request=queuePost(this.settings,{...target,requestKey:crypto.randomUUID(),...value});
  await this.saveSettings().catch(()=>{});
  // A person changing tags sees it at the Center at once; a copy does not wait.
  if(wait)await this.flushExternalPosts();else void this.flushExternalPosts();
  return request;
 }
 /**
  * Make the edition carry exactly the `chosen` tags: put on the new ones (with an optional post link) and take off
  * the rest. Every change is checked by the contract before anything is queued. Returns how many changes were made.
  */
 async setPostTags(file,chosen,{url}={}){
  const target=this.postTarget(file);if(!target)return 0;
  const {add,remove}=tagChanges(this.tagsOfFile(file),chosen,this.postTagsById(target.workspaceId));
  const values=[...add.map(tagId=>({kind:'tagged',tagId,url})),...remove.map(tagId=>({kind:'untagged',tagId}))];
  if(!values.length)return 0;
  // Check all first, so a bad link refuses the whole change rather than half of it.
  const keys=values.map(()=>crypto.randomUUID()),probe={externalPostQueue:[]};
  values.forEach((value,i)=>queuePost(probe,{...target,requestKey:keys[i],...value}));
  values.forEach((value,i)=>queuePost(this.settings,{...target,requestKey:keys[i],...value}));
  await this.saveSettings().catch(()=>{});this.redrawWorks();
  await this.flushExternalPosts();
  return values.length;
 }
 /** What a change to several works would do, without doing it: {changed, untouched, skipped} works. */
 countTagChanges(files,plan){
  const out={changed:0,untouched:0,skipped:0};
  for(const file of files){
   const target=this.postTarget(file);if(!target){out.skipped++;continue;}
   const now=this.tagsOfFile(file),change=tagChanges(now,batchChosen(now,plan),this.postTagsById(target.workspaceId));
   out[change.add.length||change.remove.length?'changed':'untouched']++;
  }
  return out;
 }
 /**
  * Put tags on and take tags off several works: `add` and `remove` are tag IDs. Records go to the Center a few
  * works at a time, so the queue (which keeps a limited number) never holds more than one batch; when the Center
  * stops taking them the rest of the works are left alone. It does not start while older records still wait.
  * Returns {changed, untouched, skipped, left, waiting, stopped, refused}.
  */
 async setPostTagsOfMany(files,plan,progress=()=>{}){
  const out={changed:0,untouched:0,skipped:0,left:0,waiting:0,stopped:false,refused:false},queue=()=>this.settings.externalPostQueue?.length||0;
  const flush=async()=>{await this.saveSettings().catch(()=>{});await this.flushExternalPosts();return !queue();};
  if(queue()&&!await flush()){out.refused=true;out.waiting=queue();return out;}
  let pending=0;
  for(const [index,file] of files.entries()){
   progress(index,files.length);
   const target=this.postTarget(file);if(!target){out.skipped++;continue;}
   const now=this.tagsOfFile(file),change=tagChanges(now,batchChosen(now,plan),this.postTagsById(target.workspaceId));
   const values=[...change.add.map(tagId=>({kind:'tagged',tagId})),...change.remove.map(tagId=>({kind:'untagged',tagId}))];
   if(!values.length){out.untouched++;continue;}
   for(const value of values)queuePost(this.settings,{...target,requestKey:crypto.randomUUID(),...value});
   out.changed++;pending+=values.length;
   if(pending>=TAG_BATCH){pending=0;if(!await flush()){out.stopped=true;out.left=files.length-index-1;break;}}
  }
  if(pending)await flush();
  out.waiting=queue();this.redrawWorks();
  return out;
 }
 /** Add a tag to the shared list (needs the Center). Returns the tag, which may be one already in use with these words. */
 async createPostTag(space,{text,group,platform,icon,color}){
  const tag=postTag(await this.client().createExternalPostTag({text,group:group||undefined,platform:platform||undefined,icon:icon||undefined,color:color||undefined,requestKey:crypto.randomUUID()}));
  if(!tag)throw Error('The Center returned no tag');
  // An older Center makes the tag and drops what it does not know.
  if((icon&&tag.icon!==icon)||(color&&tag.color!==color))new Notice('标记已新建，但这个 Center 还不保存图标和颜色；Center 更新后可以再设。',8000);
  const state=this.settings.externalPostState??={},entry=state[space]??={tags:[],current:{}};
  entry.tags=[...(entry.tags||[]).filter(item=>item.id!==tag.id),tag];
  await this.saveSettings().catch(()=>{});
  return tag;
 }
 /** Change the icon or the colour of a tag in the shared list ({icon?, color?}, '' for none); needs the Center. */
 async stylePostTag(space,id,style){
  const client=this.client();
  if(!await client.postTagStyleSupported(space).catch(()=>false))throw Error('这个 Center 还不能改标记的图标和颜色，需要先更新 Center');
  const tag=postTag(await client.styleExternalPostTag(id,style));
  if(!tag)throw Error('The Center returned no tag');
  const state=this.settings.externalPostState??={},entry=state[space]??={tags:[],current:{}};
  entry.tags=(entry.tags||[]).map(item=>item.id===tag.id?tag:item);
  await this.saveSettings().catch(()=>{});this.redrawWorks();
  return tag;
 }
 /**
  * After a copy or an export: record that the work was taken out. A copy made on a phone is not recorded (the
  * plug-in is read-only there). A failure here never spoils the copy itself.
  */
 async recordOutput(file,{kind,destination,manifest}){
  if(Platform.isMobile)return;
  try{
   await this.notePost(file,{kind,destination,manifestHash:await manifestHash(manifest),style:String(manifest?.style||'').slice(0,80)||undefined,engineVersion:String(manifest?.engine?.version||this.manifest?.version||'').slice(0,40)||undefined});
  }catch(error){console.error('RSSD external post',kind,error?.code,error?.message);}
 }
 /** Before a copy or an export, repeat the tags of that platform the work already carries. Never blocks. */
 remindPosted(file,platform){
  const target=this.postTarget(file);if(!target)return;
  const text=tagReminder(this.tagsOfFile(file),this.postTagsById(target.workspaceId),platform);
  if(text)new Notice(text,10000);
 }
 /** A notice with a button that opens the tag picker. */
 offerTags(file,message,timeout=10000){
  if(Platform.isMobile||!this.postTarget(file)){new Notice(message,timeout);return;}
  const fragment=document.createDocumentFragment();fragment.append(message+' ');
  const button=fragment.createEl('button',{text:'挂外发标记…'});
  const notice=new Notice(fragment,timeout);
  button.addEventListener('click',event=>{event.stopPropagation();notice.hide();this.tagWork(file);});
 }
 /** Open the tag picker of a work. */
 tagWork(file){
  if(Platform.isMobile){new Notice('RSSD is read-only on mobile');return;}
  if(!this.postTarget(file)){new Notice('先把这篇保存到 Center：Center 里有的作品才能挂外发标记。',8000);return;}
  new TagPickerModal(this.app,this,file).open();
 }
 /**
  * Send queued external-post records. Records wait while the Center cannot be reached or does not keep them yet;
  * one the Center refuses is dropped and named in a notice. Spaces that took records are read again.
  */
 async flushExternalPosts(){
  if(this.flushingPosts)return this.flushingPosts.then(()=>this.settings.externalPostQueue?.length?this.flushExternalPosts():undefined);
  if(!this.settings.externalPostQueue?.length)return;
  let client;try{client=this.client();}catch{return;}
  let done;this.flushingPosts=new Promise(resolve=>{done=resolve;});
  try{
   const result=await sendQueued(this.settings,{send:body=>client.recordExternalPost(body),supported:space=>client.externalPostsSupported(space)});
   if(result.sent.length||result.dropped.length)await this.saveSettings().catch(()=>{});
   for(const item of result.dropped)new Notice('外发记录没有被 Center 接受：'+item.error,10000);
   if(result.sent.length)await this.refreshExternalPosts([...new Set(result.sent.map(record=>record.workspaceId))]);
  }finally{this.flushingPosts=null;done();}
 }
 /**
  * The Center's card sets (智能排版, 模型生图) of every space this vault syncs, as a small index; the pages are read
  * when a set is first opened. A Center without card sets, or a failed read, leaves the old index.
  */
 async refreshCloudCards(){
  if(this.cloudCardsRefreshing)return;this.cloudCardsRefreshing=true;
  try{
   const state=this.settings.cloudCards??={};let changed=false;
   for(const space of this.syncSpaces()){
    try{const client=this.client(),index=await readCardIndex(options=>client.renditions(space,options));if(JSON.stringify(state[space]||{})!==JSON.stringify(index)){state[space]=index;changed=true;}}
    catch(error){console.error('RSSD card sets',space,error?.status,error?.code,error?.message);}
   }
   if(!changed)return;
   await this.saveSettings().catch(()=>{});
   for(const leaf of this.app.workspace?.getLeavesOfType?.('rssd-works')||[])leaf.view?.render?.();
   // A card view still on the style it opened with moves to a better set that has just arrived.
   for(const leaf of this.app.workspace?.getLeavesOfType?.('rssd-cards')||[])leaf.view?.betterDefault?.();
  }finally{this.cloudCardsRefreshing=false;}
 }
 /**
  * Update every space this vault syncs, one after another. Works are reported by vault path. A space that fails
  * is reported and the others still update. `onProgress` hears {space, index, count} as each space starts and
  * each work's progress within it, so the Works list can show the notes written so far.
  */
 async pullSpaces({onProgress=()=>{}}={}){
  const spaces=this.syncSpaces(),summary={downloaded:[],updated:[],skipped:[],conflicts:[],pending:[],failed:[],metadataPending:[],unchanged:0,removedFromCenter:[],spaces:{}};
  for(const [index,space] of spaces.entries()){
   onProgress({space,index,count:spaces.length});
   try{
    const result=await this.pullAll(space,{onProgress:progress=>onProgress({...progress,space,index,count:spaces.length})});
    const path=id=>this.spacePath(space,id.startsWith('en/')?'Works/en/'+id.slice(3)+'.md':'Works/'+id+'.md');
    for(const key of ['downloaded','updated','skipped','conflicts','pending','metadataPending','removedFromCenter'])summary[key].push(...(result[key]||[]).map(path));
    summary.failed.push(...(result.failed||[]).map(item=>({...item,space})));summary.unchanged+=result.unchanged||0;summary.spaces[space]='done';
   }catch(error){
    if(error?.code==='operation_busy')throw error;
    summary.failed.push({space,code:error?.code||'',message:error?.message||String(error)});summary.spaces[space]='failed';
   }
  }
  return summary;
 }
 async ensureFolder(path){
  const folder=path.split('/').slice(0,-1).join('/');
  if(folder&&!await this.app.vault.adapter.exists(folder))await this.app.vault.createFolder(folder);
 }
 async recordPathChange(action,oldPath,newPath){
  try{
   // Path records are kept per space, with paths inside its folder. Moving a note out of its space folder is a
   // removal for that space.
   const from=this.locate(oldPath);if(!from)return;
   const space=from.space,inside=this.locate(newPath||''),to=inside?.space===space?inside.rel:null;
   if(action==='rename'&&to===null)action='delete';
   oldPath=from.rel;newPath=to;
   const records=this.pathRecords(space),identity=canonicalPathIdentity(oldPath);
   const tracked=Object.values(records).some(item=>item?.currentPath===oldPath);
   const bucket=identity&&(identity.locale==='zh-CN'?this.settings.baselines?.[space]:this.settings.baselinesByLocale?.[space]?.[identity.locale]);
   if(!tracked&&(!identity||!bucket?.[identity.articleId]))return;
   let next=action==='rename'?trackRename(records,oldPath,newPath):trackDelete(records,oldPath);
   this.setPathRecords(space,next);await this.saveSettings();
   if(action==='rename'){
    const entry=Object.values(next).find(item=>item?.currentPath===newPath&&item?.state==='verify_return'),vaultPath=this.spacePath(space,newPath);
    if(entry){const text=await this.app.vault.adapter.read(vaultPath),work=noteToWork(text,parseYaml);next=confirmReturn(next,{articleId:entry.articleId,locale:entry.locale,path:newPath,observedArticleId:work?.data.id,observedLocale:work?.data.locale});this.setPathRecords(space,next);await this.saveSettings();this.autoSync?.unblock(vaultPath);this.autoSync?.mark(vaultPath);return;}
   }
   new Notice('RSSD: a linked work was moved or removed locally. Its Center copy was not deleted; return it to its original path to resume sync.',10000);
  }catch(error){console.error('RSSD path protection',error);new Notice('RSSD could not verify a moved work; its local changes were kept.',10000);}
 }
 async markMedia(vaultPath){
  const at=this.locate(vaultPath);if(!at?.rel.startsWith(MEDIA_FOLDER+'/'))return;
  const name=at.rel.slice((MEDIA_FOLDER+'/').length);if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,254}$/.test(name))return;
  const space=at.space,adapter=this.app.vault.adapter;
  for(const locale of LOCALES){
   const bucket=locale==='zh-CN'?this.settings.baselines?.[space]:this.settings.baselinesByLocale?.[space]?.[locale];
   for(const base of Object.values(bucket||{})){
    const workPath=this.spacePath(space,notePath(base.articleId,locale));
    try{if(await adapter.exists(workPath)&&noteToWork(await adapter.read(workPath),parseYaml)?.media.includes(name))this.autoSync.mark(workPath);}catch(error){console.error('RSSD media scan failed',workPath,error);}
   }
  }
 }

 async login(options={}){return this.operations.run('login',async()=>{const id=crypto.randomUUID();await this.writeRun({id,action:'login',state:'running',ok:null});try{const result=await this.performLogin(options);await this.writeRun({id,action:'login',state:'completed',ok:true,result});return result;}catch(error){await this.writeRun({id,action:'login',state:'failed',ok:false,error:error.message,code:error.code||null,status:error.status||null});throw error;}});}
 async performLogin({openBrowser=false,selectSyncSpace=true}={}){
  this.assertBinding();
  const origin=centerOrigin(this.settings.origin),space=this.settings.workspaceId,controller=new AbortController();
  this.loginController=controller;let modal;
  try{
   const result=await deviceLogin({http,origin,name:this.settings.deviceName||('Obsidian on '+(Platform.isMobile?'mobile':'desktop')),signal:controller.signal,
    onCode:info=>{modal=new CodeModal(this.app,info);modal.onCancel=()=>controller.abort();modal.open();if(openBrowser)window.open(info.verificationUriComplete);}});
   const spaces=result.identity?.workspaceIds||[];
   // A login for editing is a key like any other: its sites decide what this vault is. A login for reading only
   // (the welcome window) decides nothing; the vault stays empty until a key is used for editing.
   const next=selectSyncSpace?adoptKey(this.settings,{spaces,center:centerAccess(result.identity),origin:id=>wechatSite(id)?.origin||''}):null;
   if(next?.error)throw Object.assign(Error(next.error),{code:'key_scope'});
   if(centerOrigin(this.settings.origin)!==origin||this.settings.workspaceId!==space)throw Error('Connection changed during login; start again');
   createCenterClient({http,origin,token:result.token});
   this.app.secretStorage.setSecret(TOKEN_SECRET,result.token);this.settings.tokenSecret='';
   this.settings.boundOrigin=origin;this.settings.keyRevoked=false;
   if(next)Object.assign(this.settings,next);else this.settings.spaces=spaces;
   await this.saveSettings();
   new Notice('Logged in to the RSSD Center');this.setStatus(this.idleStatus());
   if(next&&this.syncSpaces().length)setTimeout(()=>void this.pull(),0);
   return {loggedIn:true,spaces};
  }finally{if(modal){modal.onCancel=null;modal.close();}this.loginController=null;}
 }
 onunload(){this.unloaded=true;window.clearTimeout(this.updateCheckTimer);window.clearTimeout(this.cardsTimer);window.clearTimeout(this.reloadTimer);document.body.removeClass('rssd-one-row');this.autoSync?.stop();this.loginController?.abort();window.clearTimeout(this.titleTimer);this.refreshTitles({restore:true});this.titleStyle?.remove();this.drag?.clear();}
 workLabel(file){return file instanceof TFile&&this.isWork(file)?workLabel(this.app.metadataCache.getFileCache(file)?.frontmatter):null;}
 /**
  * A work's line in its tab's header: the date, then the title in a field. Typing there writes the note's title
  * property (the properties are not on the page), shortly after the last key and again on Enter or on leaving.
  * Painted again and again, so it keeps its elements and leaves a field alone while it is being typed in.
  */
 paintWorkHeader(container,file,label){
  let header=container.querySelector('.rssd-work-header'),input=header?.querySelector('input.rssd-work-title');
  if(!header)header=container.createDiv({cls:'rssd-work-header'});
  if(!input){
   header.empty();header.createSpan({cls:'rssd-date'});
   input=header.createEl('input',{cls:'rssd-work-title',type:'text',attr:{'aria-label':'标题',spellcheck:'false'}});
   const field=DETAIL_FIELDS.find(item=>item.key==='title');let timer=0;
   const save=async final=>{
    window.clearTimeout(timer);
    const target=this.app.vault.getAbstractFileByPath(input.dataset.path||''),shown=input.dataset.title||'',next=cleanValue(field,input.value);
    if(!(target instanceof TFile))return;
    if(!next){if(final){input.value=shown;new Notice('标题不能为空。');}return;}
    if(next===shown){if(final)input.value=shown;return;}
    input.dataset.title=next;if(final)input.value=next;
    try{await this.app.fileManager.processFrontMatter(target,properties=>{properties.title=next;});}
    catch(error){console.error('RSSD work title',error);input.dataset.title=shown;if(final)input.value=shown;new Notice('标题没有保存：'+(error?.message||error),10000);}
   };
   input.addEventListener('input',event=>{window.clearTimeout(timer);if(!event.isComposing)timer=window.setTimeout(()=>void save(false),500);});
   input.addEventListener('keydown',event=>{
    if(event.isComposing)return;
    if(event.key==='Enter'){event.preventDefault();input.blur();}
    else if(event.key==='Escape'){event.preventDefault();window.clearTimeout(timer);input.value=input.dataset.title||'';input.blur();}
   });
   input.addEventListener('blur',()=>void save(true));
   for(const type of ['mousedown','dblclick'])input.addEventListener(type,event=>event.stopPropagation());
  }
  const date=header.querySelector('.rssd-date');date.setText(label.date||'');date.toggle(!!label.date);
  if(input.dataset.path!==file.path){input.dataset.path=file.path;input.dataset.title=label.title;input.value=label.title;}
  else if(document.activeElement!==input){input.dataset.title=label.title;input.value=label.title;}
  input.title=label.title;
 }
 /** Paint titles and dates over ID file names in the explorer, tabs and note headers. Never renames a file. */
 refreshTitles({restore=false}={}){
  try{
   for(const leaf of this.app.workspace.getLeavesOfType('file-explorer')){
    for(const [path,item] of Object.entries(leaf.view?.fileItems||{})){
     const el=item?.innerEl;if(!el||!this.locate(path)?.rel.startsWith(WORKS_FOLDER+'/'))continue;
     const label=restore?null:this.workLabel(item.file),key=label?label.title+'\n'+label.date:'';
     if(label){
      if(el.dataset.rssdLabel===key&&el.querySelector('.rssd-title'))continue;
      el.empty();if(label.date)el.createSpan({cls:'rssd-date',text:label.date});el.createSpan({cls:'rssd-title',text:label.title});
      el.dataset.rssdLabel=key;item.selfEl?.setAttribute('aria-label',path);
     }else if(el.dataset.rssdLabel!==undefined){delete el.dataset.rssdLabel;el.setText(item.file?.basename||path.split('/').at(-1).replace(/\.md$/,''));item.selfEl?.removeAttribute('aria-label');}
    }
   }
   for(const leaf of this.app.workspace.getLeavesOfType('markdown')){
    const view=leaf.view,file=this.leafFile(leaf),label=restore?null:this.workLabel(file);
    view?.containerEl?.toggleClass('rssd-work-note',!!label);
    const container=view?.titleContainerEl||view?.containerEl?.querySelector('.view-header-title-container');
    let header=container?.querySelector('.rssd-work-header');
    if(label&&container){
     this.paintWorkHeader(container,file,label);
    }else header?.remove();
    const tab=leaf.tabHeaderInnerTitleEl;
    if(tab&&label)tab.setText(labelText(label));else if(tab&&restore&&file)tab.setText(file.basename);
   }
   // A loaded RSSD tab names itself after the work it shows; one not loaded yet will show the open work.
   const work=restore?null:this.workLabel(this.currentWork());
   for(const [type,id] of SIDEBAR_VIEWS)for(const leaf of this.app.workspace.getLeavesOfType(type)){
    if(leaf.view instanceof LayoutPreview)continue;
    const title=Platform.isMobile?tabTitle(PREVIEW_TARGETS.find(target=>target.id===id).label,work):labelText(work);
    if(title)leaf.tabHeaderInnerTitleEl?.setText(title);
   }
  }catch(error){console.error('RSSD titles',error);}
 }
 async pull(){
  try{
   const summary=await this.operations.run('pull',async()=>{
    await this.refreshIdentity();
    let checked=0,lastProgress;const id=crypto.randomUUID(),multi=this.multiSpace(),workspaceId=multi?'':this.settings.workspaceId;
    this.setStatus('RSSD: updating…');this.setPullProgress({checked:0});
    await this.writeRun({id,action:'pull',workspaceId,state:'running',ok:null,checked});
    try{
     // Progress is visible as it goes: the status bar and the Works list say which space and how many works,
     // and the Works list shows each note as soon as it is written.
     const progress=async({articleId,summary,locale,space,index,count})=>{
      if(articleId!==undefined)checked++;
      const where=multi&&space?space+(count>1?' ('+(index+1)+'/'+count+')':'')+' · ':'';
      this.setStatus('RSSD: updating '+where+checked+' works');this.setPullProgress({checked,space,index,count});
      if(articleId===undefined)return;
      lastProgress={articleId,locale,space,partial:summary};
      await this.writeRun({id,action:'pull',workspaceId,state:'running',ok:null,checked,articleId,locale,space,partial:summary});
     };
     const result=multi?await this.pullSpaces({onProgress:progress}):await this.pullAll(workspaceId,{onProgress:progress});
     const incomplete=['failed','conflicts','pending','metadataPending'].some(key=>result[key]?.length);
     await this.writeRun({id,action:'pull',workspaceId,state:incomplete?'partial':'completed',ok:!incomplete,checked,result});
     return result;
    }catch(error){
     await this.writeRun({id,action:'pull',workspaceId,state:'failed',ok:false,checked,...lastProgress,...(error.pullSummary?{partial:error.pullSummary}:{}),...diagnosticError(error)});
     throw error;
    }
    finally{this.setStatus(this.idleStatus());this.setPullProgress(null);}
   });
   const parts=[summary.downloaded.length+' new',summary.updated.length+' updated',summary.unchanged+' unchanged'];
   if(summary.skipped.length)parts.push(summary.skipped.length+' kept (local changes)');
   if(summary.conflicts.length)parts.push(summary.conflicts.length+' in conflict');
   if(summary.pending?.length)parts.push(summary.pending.length+' waiting for save recovery');
   if(summary.metadataPending?.length)parts.push(summary.metadataPending.length+' local version labels need refresh');
   if(summary.failed?.length)parts.push(summary.failed.length+' failed; update again to retry');
   const failedSpaces=Object.entries(summary.spaces||{}).filter(([,state])=>state==='failed').map(([space])=>space);
   if(failedSpaces.length)parts.push('spaces not updated: '+failedSpaces.join(', '));
   const incomplete=['failed','conflicts','pending','metadataPending'].some(key=>summary[key]?.length);
   new Notice((incomplete?'Update incomplete: ':'Update finished: ')+parts.join(', '));
   if(summary.conflicts.length)new Notice('Conflicts were not changed: '+summary.conflicts.join(', '),10000);
   // A vault whose key includes RSSD Center also brings its topics and publication states up to date.
   if(isCenterVault(this.settings)){await this.refreshPublications();void this.topicPool?.update({quiet:true});}
   void this.flushExternalPosts().then(()=>this.refreshExternalPosts());
   void this.refreshAnnotations();
   void this.refreshCloudCards();
   // The footer shows how it went: 'done', 'incomplete' or 'failed'.
   return incomplete?'incomplete':'done';
  }catch(error){new Notice('Update failed: '+error.message);return 'failed';}
 }

 client(){
  this.assertBinding();
  const token=this.token();if(!token||!this.settings.origin)throw Error('Log in to the RSSD Center first');
  if(this.settings.keyRevoked)throw Object.assign(Error('这把密钥已被撤销。请在 设置 → RSSD 填入新的密钥。'),{code:'key_revoked'});
  return createCenterClient({http:this.keyHttp(token),origin:this.settings.origin,token});
 }
 /** Requests made with the vault's key. The first 401 marks the key revoked: one notice, and syncing stops. */
 keyHttp(token){
  return async request=>{
   const response=await http(request);
   if(response?.status===401&&this.token()===token)void this.keyRevoked();
   return response;
  };
 }
 /**
  * Follow what the Center now says about this device (refreshKey): the owner can widen or narrow its spaces and
  * its Center access after the key was handed out. Read at start and before every update; a failed read changes
  * nothing, and a revoked key is caught by keyHttp as usual.
  */
 /** Once a start: tell the Center this device runs the RSSD plugin, which version, and on which Obsidian. A Center
  * from before the report answers 404, which is fine; nothing else is retried. */
 async reportClient(){
  try{await this.readClient().reportClient({kind:'obsidian',version:this.runningVersion(),app:apiVersion,platform:Platform.isMobile?'mobile':'desktop'});}
  catch(error){if(error?.status!==404)console.error('RSSD client report',error?.status||'',error?.message||error);}
 }
 async refreshIdentity(){
  if(!this.token()||this.settings.keyRevoked||!this.settings.origin||isPoolVault(this.settings)||!layoutMode(this.settings))return null;
  let identity;
  try{identity=await this.client().identity();}catch(error){console.error('RSSD identity',error?.status||'',error?.code||'',error?.message||error);return null;}
  const result=refreshKey(this.settings,identity,{origin:space=>wechatSite(space)?.origin||''});
  if(!result)return null;
  Object.assign(this.settings,result.next);await this.saveSettings();
  this.setStatus(this.idleStatus());this.settingTab?.display?.();
  const name=space=>wechatSite(space)?.name||space,parts=[];
  if(result.added.length)parts.push('新增：'+result.added.map(name).join('、'));
  if(result.removed.length)parts.push('不再同步：'+result.removed.map(name).join('、')+'（本地文件保留）');
  if('center' in result.next)parts.push(result.center?'现在可以使用 RSSD Center':'不再包括 RSSD Center');
  if(parts.length)new Notice('RSSD：这台设备的权限已在 Center 更新。'+parts.join('；')+'。',10000);
  return result;
 }
 async keyRevoked(){
  if(this.settings.keyRevoked)return;
  this.settings.keyRevoked=true;await this.saveSettings().catch(()=>{});
  this.setStatus(this.idleStatus());this.settingTab?.display?.();
  new Notice('RSSD：这把密钥已被撤销，同步已停止。本地的作品和没保存的编辑都还在；在 设置 → RSSD 填入新的密钥后会继续同步、保存。',0);
 }
 /**
  * Use a device key: check it with the Center, let it decide what this vault is (key-vault.mjs), keep it in
  * Obsidian's Keychain, and start the first update. `secretName` is a Keychain secret the person chose; a pasted
  * key is stored under the plugin's own secret. Nothing changes when the key is refused.
  */
 async adoptToken(token,{secretName='',update=true}={}){
  const result=await this.operations.run('login',async()=>{
   this.assertBinding();
   token=String(token||'').trim();if(!/^rssd_device_[A-Za-z0-9_-]{48}$/.test(token))throw Error('这不是 RSSD 的设备密钥。密钥以 rssd_device_ 开头，请从 RSSD Center 复制完整的一串。');
   const origin=centerOrigin(this.settings.origin);
   let identity;
   try{identity=await createCenterClient({http,origin,token}).identity();}
   catch(error){if(error?.status===401)throw Object.assign(Error('Center 不认这把密钥：它可能已被撤销，或者复制得不完整。'),{code:'unauthorized'});throw error;}
   const spaces=Array.isArray(identity?.workspaceIds)?identity.workspaceIds:[];
   const next=adoptKey(this.settings,{spaces,center:centerAccess(identity),origin:space=>wechatSite(space)?.origin||''});
   if(next.error)throw Object.assign(Error(next.error),{code:'key_scope'});
   if(centerOrigin(this.settings.origin)!==origin)throw Error('Connection changed while checking the key; try again');
   if(secretName)this.settings.tokenSecret=secretName;
   else{this.app.secretStorage.setSecret(TOKEN_SECRET,token);this.settings.tokenSecret='';}
   Object.assign(this.settings,next,{boundOrigin:origin,keyRevoked:false});
   await this.saveSettings();this.setStatus(this.idleStatus());
   return {loggedIn:true,spaces,center:next.center,layout:next.layout};
  });
  new Notice('已连接 RSSD Center：'+result.spaces.map(space=>wechatSite(space)?.name||space).join('、')+(result.center?'，以及 Center':'')+'。',8000);
  if(update&&this.syncSpaces().length)void this.pull();
  return result;
 }
 /** What a section of this space's site takes (sectionWorkPolicy over the bundled section catalog), or null when unknown. */
 sectionPolicy(sectionId,space=this.settings.workspaceId){
  const site=wechatSite(space),section=(SITE_SECTIONS[site?.id]||[]).find(item=>item.id===sectionId);
  return section?sectionWorkPolicy(section):null;
 }
 /** A work's type: what its note states, else its section's default. `content` is the note text when at hand. */
 workType(file,content){
  let front=this.app.metadataCache.getFileCache(file)?.frontmatter||{},stated;
  if(content!=null){try{const work=noteToWork(content,parseYaml);if(work){stated=work.data.workType;front={'rssd-kind':work.kind,'rssd-section':work.data.sectionId};}}catch{}}
  else stated=typeof front[WORK_FIELDS.workType]==='string'&&front[WORK_FIELDS.workType].trim()?front[WORK_FIELDS.workType].trim():undefined;
  if(String(front['rssd-kind']||'news')!=='news')return 'article';
  return stated||this.sectionPolicy(String(front['rssd-section']||''),this.spaceOf(file))?.defaultType||'article';
 }
 /** Whether this space's Center keeps work types, tags and note sources. Asked again after ten minutes or a failure. */
 async workTypesSupported(space=this.settings.workspaceId){
  const key=this.settings.origin+' '+space,cache=this.workTypesCache??=new Map(),cached=cache.get(key);
  if(cached&&Date.now()-cached.at<600000)return cached.value;
  try{const value=await this.client().workTypes(space);cache.set(key,{at:Date.now(),value});return value;}
  catch{return false;}
 }
 /** Rewrite the open long article as a note: a new private note draft, linked to the article, opened for writing. */
 async rewriteAsNote(file){
  try{
   const result=await this.operations.run('rewrite-as-note',async()=>{
    if(Platform.isMobile)throw Error('RSSD is read-only on mobile');
    const at=this.locate(file.path);if(!at)throw Error('This note is not in a space of this vault');
    const space=at.space,info=spaceInfo(await this.client().registry(),space);
    if(!info.writable)throw Object.assign(Error(info.migrationState==='staged'?'New works cannot be made while this space is migrating.':readOnlyReason(info,space)),{code:'migration_staged'});
    const made=await this.engine(space).rewriteAsNote(space,at.rel);
    return {...made,path:made.path&&this.spacePath(space,made.path)};
   });
   new Notice('Created the note draft '+result.articleId+' from this article. It is a private draft, not published; finish it and save as usual.',10000);
   const created=this.app.vault.getAbstractFileByPath(result.path);if(created instanceof TFile)await this.openWorkFile(created);
  }catch(error){
   console.error('RSSD rewrite as note',error?.code,error?.message);
   new Notice((error?.retained?'The note draft may already be saved; run Save on '+(error.path||'the new note')+' to recover it. ':'Could not rewrite as a note: ')+(error?.message||error)+(error?.code?' ['+error.code+']':''),12000);
  }
 }
 async showSpaces(){
  const id=crypto.randomUUID(),workspaceId=this.settings.workspaceId;
  try{
   const registry=await this.operations.run('spaces',async()=>{
    const origin=centerOrigin(this.settings.origin),record={id,action:'spaces',path:'',origin,workspaceId};
    await this.writeRun({...record,state:'running',ok:null});
    try{
     const value=await this.client().registry();
     const result=value.workspaces?.map(w=>({id:w.id,writable:w.writable===true,migrationState:w.migrationState??null}));
     await this.writeRun({...record,state:'completed',ok:true,result});return value;
    }catch(error){await this.writeRun({...record,state:'failed',ok:false,...diagnosticError(error)});throw error;}
   });
   let stagedDraftsAvailable=false;
   const staged=registry.workspaces?.find(w=>w.writable===false&&w.migrationState==='staged');
   if(staged){try{stagedDraftsAvailable=(await this.client().stagedSite(staged.id)).capabilities?.includes('staged-drafts-v1')===true;}catch{}}
   new Notice(spacesSummary(registry,{stagedDraftsAvailable}),15000);
  }catch(error){new Notice('Could not read spaces: '+error.message);}
 }
 async save(file){
  try{
   const result=await this.operations.run('save',async()=>this.saveWork(this.spaceOf(file),file.path));
   this.autoSync?.unblock(file.path);
   new Notice(result.state==='unchanged'?'Nothing to save':result.stagedRevision?'Saved as a private migration draft (revision '+result.stagedRevision+'). It is not published.':'Saved as a private draft (revision '+result.revision+'). It is not published.');
   if(result.metadataWarning)new Notice('The draft was saved, but its local version label could not be refreshed: '+result.metadataWarning,10000);
  }catch(error){
   console.error('RSSD save failed',error.status,error.code,error.message);
   new Notice(saveFailureMessage(error),10000);
  }
 }
 /** Save several works one after another as private drafts, as one operation. A refused work does not stop
  * the rest, but a space that refuses every save or a lost connection does. Never publishes. */
 async saveEdited(files,{onProgress=()=>{}}={}){
  const outcome={saved:[],unchanged:[],failed:[]};
  try{
   await this.operations.run('save',async()=>{
    const stopped=new Set();
    for(const [index,file] of files.entries()){
     onProgress(index+1,files.length);
     if(stopped.has(this.spaceOf(file)))continue;
     try{
      const result=await this.saveWork(this.spaceOf(file),file.path);this.autoSync?.unblock(file.path);
      (result?.state==='unchanged'?outcome.unchanged:outcome.saved).push(file);
     }catch(error){
      console.error('RSSD save failed',file.path,error?.status,error?.code,error?.message);outcome.failed.push({file,error});
      // Show it the way automatic sync does, so the list marks it as needing attention.
      if(error?.conflict||error?.status===409)this.autoSync?.blocked?.add(file.path);
      // A lost connection stops the batch; a space that refuses saves stops only that space's works.
      if(error?.code==='network_error')break;
      if(['forbidden','migration_staged'].includes(error?.code))stopped.add(this.spaceOf(file));
     }
    }
   });
  }catch(error){new Notice(error?.code==='operation_busy'?error.message:saveFailureMessage(error),10000);return null;}
  new Notice(saveManySummary(outcome),outcome.failed.length?15000:6000);
  // A receipt beside the plugin, so a refused save can be diagnosed without the developer console.
  await this.writeRun({action:'save',workspaceId:this.multiSpace()?'':this.settings.workspaceId,state:outcome.failed.length?'partial':'completed',ok:!outcome.failed.length,
   saved:outcome.saved.length,unchanged:outcome.unchanged.length,failed:outcome.failed.map(({file,error})=>({path:file.path,...diagnosticError(error)}))});
  return outcome;
 }

 /** A work as a styled article for pasting into a rich-text editor (the WeChat official-account editor is
  * the one it is tuned for). Reads the note; changes nothing. */
 async wechatResult(file,content,{style}={}){
  style??=this.defaultStyle('article',file);
  const component=new Component();component.load();
  try{
   const adapter=this.app.vault.adapter;content??=await this.app.vault.read(file);
   // The site's own style is its section's theme signed with the site's name marks; a numbered general theme
   // carries no site marks, only the section's colours and fonts.
   const space=this.spaceOf(file),own=style==='site',theme=own?this.sectionTheme(file):Object.prototype.hasOwnProperty.call(ARTICLE_THEMES,style)?style:null,site=own?wechatSite(space):null;
   return await wechatHtml({doc:document,content,parseYaml,template:source=>wechatTemplate(space,source.sectionId),
    decorate:(html,{look,source})=>decorateWechat(document,html,{site,look,category:source.category,theme,locale:source.work.data.locale,section:source.sectionId,title:source.title,icons:name=>getIcon(name)?.outerHTML||null}),
    pack:{site:wechatSite(space)||{id:space||'unknown',name:''},style:own?'site:'+theme:style,engineVersion:this.manifest?.version||'0',...this.noteVersions(file)},
    render:(markdown,el)=>this.renderOutput(markdown,el,file,component),
    readMedia:async name=>{const path=this.spacePath(space,MEDIA_FOLDER+'/'+name);return await adapter.exists(path)?new Uint8Array(await adapter.readBinary(path)):null;}});
  }finally{component.unload();}
 }
 /**
  * Renders a work for an output (Article preview, WeChat copy, picture cards). The reading view's proofreading marks
  * never reach an output: the host is marked so they are not added, and any that were are taken out afterwards.
  */
 async renderOutput(markdown,el,file,component){
  el.setAttribute(OUTPUT_ATTRIBUTE,'');
  try{await MarkdownRenderer.render(this.app,markdown,el,file.path,component);}
  finally{stripReadingMarks(el);}
 }
 /** The Center versions a note records in its properties, for an output's manifest. */
 /**
  * The note as it is on screen. An open editor holds what was typed before Obsidian writes it to disk (about two
  * seconds after typing stops), so the previews read the editor first and the file only when no editor has it.
  */
 async liveContent(file){
  for(const leaf of this.app.workspace.getLeavesOfType('markdown')){
   const view=leaf.view;if(view?.file!==file||typeof view.getViewData!=='function')continue;
   const data=view.getViewData();if(typeof data==='string'&&data)return data;
  }
  return this.app.vault.read(file);
 }
 /** Whether `content`, the note as it is now, differs from the version last exchanged with the Center (the Works list's "edited"). */
 async editedLocally(file,content){
  const at=file&&this.locate(file.path),p=file&&this.app.metadataCache.getFileCache(file)?.frontmatter;if(!at||!p?.['rssd-id'])return false;
  const base=baselineBucket(this.settings,at.space,String(p['rssd-locale']||'zh-CN'))?.[String(p['rssd-id'])];if(!base?.fingerprint||base.pending)return false;
  try{const note=noteToWork(content,parseYaml);return !!note&&await syncFingerprint(note.data,localMediaPaths(note.media))!==base.fingerprint;}catch{return false;}
 }
 noteVersions(file){
  const properties=this.app.metadataCache?.getFileCache(file)?.frontmatter||{},integer=value=>Number.isSafeInteger(value)?value:null;
  return {version:integer(properties['rssd-version']),publishedVersion:integer(properties['rssd-published-version'])};
 }
 /** The article starts with the site's own style; cards with the best set the work has (see CARD_STYLE_ORDER). */
 defaultStyle(target,file){return target==='cards'&&file?preferredCardStyle(id=>this.hasCardVariant(file,id)):'site';}
 /** Day, night, or follow Obsidian. Remembered on this device. */
 previewAppearance(){const saved=this.app.loadLocalStorage?.('rssd-preview-appearance');return saved==='light'||saved==='dark'?saved:'system';}
 setPreviewAppearance(value){this.app.saveLocalStorage?.('rssd-preview-appearance',value==='light'||value==='dark'?value:'system');}
 /** Whether Article and Cards should be shown on black with white text. */
 nightPreview(){const choice=this.previewAppearance();return choice==='dark'||choice!=='light'&&document.body.classList.contains('theme-dark');}
 /** The accent colour of a work's section, from its website template. */
 sectionAccent(file){return this.sectionAccentOf(file?this.app.metadataCache.getFileCache(file)?.frontmatter?.['rssd-section']:'',this.spaceOf(file));}
 sectionAccentOf(section,space=this.settings.workspaceId){
  const accent=wechatTemplate(space,String(section||''))?.accent;
  return /^#[0-9a-fA-F]{6}$/.test(accent||'')?accent:null;
 }
 /** The site's name for its own style tab. */
 siteName(space=this.settings.workspaceId){return wechatSite(space)?.name||'Site';}
 /**
  * The structure the site's own article style uses for a work: the theme that matches the layout the website
  * gives the work's section.
  */
 sectionTheme(file){
  const section=file?this.app.metadataCache.getFileCache(file)?.frontmatter?.['rssd-section']:'';
  return defaultArticleTheme(cardTemplate(this.spaceOf(file),String(section||''))?.layout);
 }
 /**
  * Puts the styled article on the clipboard. Nothing goes to any platform; the Center gets a small external-post
  * record that the work was copied (which edition, which style), so the team can see what went out.
  */
 async copyForWechat(file,options={}){
  try{
   this.remindPosted(file,OUTPUT_DESTINATION.article);
   const result=await this.wechatResult(file,undefined,options);
   await copyRich(result);
   void this.recordOutput(file,{kind:'copied',destination:OUTPUT_DESTINATION.article,manifest:result.manifest});
   this.offerTags(file,'Copied as a formatted article'+(result.images?' with '+result.images+(result.images===1?' image':' images'):'')+'. Paste it into your editor and put the title in the editor\'s own title field; the small title plate in the header is meant to stay.',10000);
   if(result.missing.length)new Notice('Left out '+result.missing.length+' image'+(result.missing.length===1?'':'s')+' not found in '+MEDIA_FOLDER+'/: '+result.missing.join(', '),10000);
   return result;
  }catch(error){console.error('RSSD article copy',error);new Notice('Could not copy the article: '+error.message,10000);}
 }
 // Optional local samples are paired to the source note by its vault-relative path.
 sampleCard(file,style){
  const at=file&&this.locate(file.path);
  if(!at||!Object.hasOwn(CARD_VARIANTS,style)||!at.rel.startsWith(WORKS_FOLDER+'/'))return null;
  const path=this.spacePath(at.space,'Card Samples/'+at.rel.slice(WORKS_FOLDER.length+1,-3)+'/'+style+'.png');
  const found=this.app.vault.getAbstractFileByPath(path);return found instanceof TFile?found:null;
 }
 /** The Center's card set of `style` made for exactly this edition of the work, as {space, set}, or null. */
 cloudCard(file,style){
  const at=file&&this.locate(file.path);if(!at||!at.rel.startsWith(WORKS_FOLDER+'/'))return null;
  const p=this.app.metadataCache.getFileCache(file)?.frontmatter;if(!p?.['rssd-id'])return null;
  const locale=String(p['rssd-locale']||'zh-CN'),workId=baselineBucket(this.settings,at.space,locale)?.[String(p['rssd-id'])]?.workId;
  const set=cloudCardOf(this.settings.cloudCards?.[at.space],{workId,locale,version:p['rssd-version'],variant:style});
  return set?{space:at.space,set}:null;
 }
 /** Whether the card tab of `style` has a set for this work: a local sample, or one kept in the Center. */
 hasCardVariant(file,style){return !!this.sampleCard(file,style)||!!this.cloudCard(file,style);}
 /** The pages of a Center card set as PNG blobs, read once and then kept under .rssd/cloud-cards/. */
 async cloudCardBlobs({space,set},{signal,onProgress}={}){
  const adapter=this.app.vault.adapter,page=n=>this.spacePath(space,cloudCardPagePath(set.id,n,set.representation));
  const kept=[];
  for(let n=1;n<=set.pages;n++){if(!await adapter.exists(page(n)))break;kept.push(page(n));}
  if(kept.length===set.pages){
   const blobs=[];for(const [i,path] of kept.entries()){signal?.throwIfAborted();onProgress?.({stage:'read',count:i+1,total:kept.length});blobs.push(new Blob([await adapter.readBinary(path)],{type:'image/png'}));}
   return blobs;
  }
  const client=this.client(),recipe=await client.rendition(space,set.id);signal?.throwIfAborted();
  let blobs;
  if(recipe.representation==='raster'){
   blobs=[];
   for(const [i,item] of (recipe.pages||[]).entries()){signal?.throwIfAborted();onProgress?.({stage:'read',count:i+1,total:recipe.pages.length});const {bytes,type}=await client.mediaBytes(item.mediaId);blobs.push(await pictureToPng(bytes,type));}
  }else{
   const urls={},made=[];
   try{
    for(const id of layoutMediaIds(recipe)){signal?.throwIfAborted();const {bytes,type}=await client.mediaBytes(id);const url=URL.createObjectURL(new Blob([bytes],{type}));urls[id]=url;made.push(url);}
    blobs=await rasterLayout({css:recipe.css||'',pages:recipe.pages||[],media:urls,width:Number(recipe.width)||set.width,height:Number(recipe.height)||set.height,signal,
     onPage:index=>onProgress?.({stage:'draw',count:index+1,total:recipe.pages.length})});
   }finally{made.forEach(url=>URL.revokeObjectURL(url));}
  }
  if(!blobs.length)throw Error('This card set has no pages.');
  const folder=this.spacePath(space,cloudCardPagePath(set.id,1)).replace(/\/[^/]+$/,'');
  try{
   for(const part of folder.split('/').map((_,i,all)=>all.slice(0,i+1).join('/')))if(!await adapter.exists(part))await adapter.mkdir(part);
   // Pages kept by an earlier drawing are replaced, not left beside the new ones.
   const keep=new Set(blobs.map((_,i)=>page(i+1)));
   for(const path of (await adapter.list(folder)).files)if(/\.png$/.test(path)&&!keep.has(path))await adapter.remove(path);
   for(const [i,blob] of blobs.entries())await adapter.writeBinary(page(i+1),await blob.arrayBuffer());
  }catch(error){console.error('RSSD card set cache',set.id,error?.message||error);}
  return blobs;
 }
 /** A work as picture cards (1080×1440 PNG). Reads the note and its images; changes nothing. */
 async cardsResult(file,content,{style,signal,onProgress,night}={}){
  style??=this.defaultStyle('cards',file);
  night=night===undefined?this.nightPreview():night;
  const component=new Component();component.load();
  try{
   const adapter=this.app.vault.adapter;content??=await this.app.vault.read(file);
   const refusal=cardSetRefusal(this.workType(file,content));if(refusal)throw refusal;
   const space=this.spaceOf(file),site=wechatSite(space);
   if(style==='ai-code'||style==='ai-image'){
    const sample=this.sampleCard(file,style),cloud=sample?null:this.cloudCard(file,style);
    if(cloud){
     // The Center's set was made from the saved version: once the note differs from it, the set is not this work's cards.
     if(await this.editedLocally(file,content))throw Object.assign(Error('原文在这套卡片生成之后改过，这里不显示旧卡片。“算法排版”是改后的样子；保存后会按新版本重新生成。'),{code:'cards_outdated'});
     const blobs=await this.cloudCardBlobs(cloud,{signal,onProgress});
     return packageCardPages({source:wechatSource(content,parseYaml),site,style,blobs,engineVersion:this.manifest.version,...this.noteVersions(file)});
    }
    if(!sample)throw Error('This work has no '+CARD_VARIANTS[style]+' set for its current version.');
    const info=JSON.parse(await adapter.read(sample.parent.path+'/source.json'));
    const work=noteToWork(content,parseYaml);
    if(info.sourceHash!==await workFingerprint(work.data,localMediaPaths(work.media)))throw Error('The article has changed since these samples were made.');
    const count=info.pageCounts?.[style]??1;
    if(!Number.isSafeInteger(count)||count<1||count>999)throw Error('Invalid local card page count.');
    const blobs=[];
    for(let index=1;index<=count;index++){
     signal?.throwIfAborted();
     const path=index===1?sample.path:sample.parent.path+'/'+style+'/'+String(index).padStart(2,'0')+'.png';
     onProgress?.({stage:'read',count:index,total:count});
     blobs.push(new Blob([await adapter.readBinary(path)],{type:'image/png'}));
    }
    return packageCardPages({source:wechatSource(content,parseYaml),site,style,blobs,engineVersion:this.manifest.version,...this.noteVersions(file)});
   }
   const dark=night;
   return await buildCards({doc:document,content,parseYaml,signal,onProgress,style,cardTheme:'text',site,cover:TITLE_COVER_SITES.includes(site?.id)?{mark:SCHOLAY_MARK,ink:dark?'#ffffff':'#000000'}:null,url:site?.origin||centerOrigin(this.settings.origin),
    template:source=>{const look=cardTemplate(space,source.sectionId);return dark?{...(look||{}),paper:'#000000',ink:'#ffffff',muted:'#ffffff',accent:'#ffffff'}:look;},engineVersion:this.manifest?.version||'0',...this.noteVersions(file),
    render:(markdown,el)=>this.renderOutput(markdown,el,file,component),
    readMedia:async name=>{const path=this.spacePath(space,MEDIA_FOLDER+'/'+name);return await adapter.exists(path)?new Uint8Array(await adapter.readBinary(path)):null;},
    // The page engine measures in a document of its own, kept off screen.
    frame:()=>{const frame=document.createElement('iframe');frame.setAttribute('aria-hidden','true');frame.tabIndex=-1;frame.style.cssText='position:fixed;left:-10000px;top:0;width:720px;height:960px;border:0;visibility:hidden';document.body.append(frame);return frame;}});
  }finally{component.unload();}
 }
 /** Copies, as plain text, what an agent needs to write this column's AI card stylesheet. */
 async copyCardStyleBrief(file){
  const space=this.spaceOf(file),site=wechatSite(space),sectionId=String(this.app.metadataCache.getFileCache(file)?.frontmatter?.['rssd-section']||'');
  if(!sectionId){new Notice('This work has no column (rssd-section), so it has no card style.');return;}
  const section=(SITE_SECTIONS[site?.id]||[]).find(item=>item.id===sectionId);
  const brief=cardStyleBrief({siteName:site?.name||'',sectionId,sectionName:section?.name||'',look:cardTemplate(space,sectionId)||{}});
  try{await navigator.clipboard.writeText(brief);new Notice('Copied the AI card style brief for '+(section?.name||sectionId)+'. Give it to the agent; it writes '+this.spacePath(space,cardStylePath(sectionId))+'.',8000);}
  catch(error){new Notice('Could not copy the brief: '+error.message,8000);}
 }
 /** The column's AI card stylesheet file (card-styles/<section>.css), or null when the column has none. */
 cardStyleFile(file){
  const section=file?String(this.app.metadataCache.getFileCache(file)?.frontmatter?.['rssd-section']||''):'';
  if(!/^[a-z0-9][a-z0-9-]{0,63}$/.test(section))return null;
  const space=this.spaceOf(file);if(!space)return null;
  const found=this.app.vault.getAbstractFileByPath(this.spacePath(space,cardStylePath(section)));return found instanceof TFile?found:null;
 }
 /** Reads and checks a column's AI card stylesheet. Throws, naming the file, when it is missing or not allowed. */
 async cardStylesheet(sectionId,space=this.settings.workspaceId){
  const path=this.spacePath(space,cardStylePath(sectionId)),found=this.app.vault.getAbstractFileByPath(path);
  if(!(found instanceof TFile))throw Error('This column has no AI card style yet: add '+path);
  try{return checkCardStylesheet(await this.app.vault.read(found)).css;}
  catch(error){throw Error(path+' cannot be used: '+error.message);}
 }
 /**
  * The cards as they leave the vault. A site-style set drawn for night viewing is drawn again by day: black
  * pages are for looking at in a dark room, not for posting. Other sets are the same by day and night.
  */
 async exportableCards(file,result){
  const refusal=cardSetRefusal(this.workType(file));if(refusal)throw refusal;
  if(result&&!(result.manifest.style==='site'&&this.nightPreview()))return result;
  return await this.cardsResult(file,undefined,{style:result?.manifest.style,night:false});
 }
 /**
  * Export a set to a folder the writer picks outside the vault: a new folder named after the work, with the
  * numbered cards and the post text. The vault keeps no copy: the card view draws or reads the set again.
  */
 async exportCards(file,result){
  const d=desktop();if(!d){new Notice('Exporting to a folder needs Obsidian on a computer. Copy the cards instead.',8000);return null;}
  try{
   this.remindPosted(file,OUTPUT_DESTINATION.cards);
   const cards=await this.exportableCards(file,result);
   let last=null;try{last=this.app.loadLocalStorage?.(CARD_EXPORT_KEY)||null;}catch{}
   const parent=await chooseFolder(d,{title:'导出卡片',buttonLabel:'导出到这里',defaultPath:last||d.remote.app.getPath('downloads')});if(!parent)return null;
   const locale=cards.manifest.locale==='en'?'en':'zh-CN';
   const name=exportFolderName(cardName(file,cards),taken=>d.fs.existsSync(d.path.join(parent,taken)),locale);
   const folder=await writeFolder(d,parent,name,exportFiles({pages:cards.pages,post:cards.post,locale}));
   try{this.app.saveLocalStorage?.(CARD_EXPORT_KEY,parent);}catch{}
   reveal(d,folder);
   void this.recordOutput(file,{kind:'exported',destination:OUTPUT_DESTINATION.cards,manifest:cards.manifest});
   this.offerTags(file,'已导出 '+cards.pages.length+' 张卡片'+(cards.post?.all?'和文案':'')+'：'+folder,10000);
   return folder;
  }catch(error){console.error('RSSD cards export',error);new Notice('Could not export the cards: '+error.message,10000);return null;}
 }
 /** Save one card where the writer picks. */
 async saveCardAs(file,result,index){
  const d=desktop();if(!d)return;
  try{
   const cards=await this.exportableCards(file,result),page=cards.pages[index];if(!page)return;
   let last=null;try{last=this.app.loadLocalStorage?.(CARD_EXPORT_KEY)||null;}catch{}
   const path=await chooseFile(d,{title:'另存卡片',defaultPath:d.path.join(last||d.remote.app.getPath('downloads'),cardFileName(cardName(file,cards),page))});if(!path)return;
   await writeFile(d,path,page);reveal(d,path);
  }catch(error){console.error('RSSD card save',error);new Notice('Could not save the card: '+error.message,10000);}
 }
 /** Put one card on the clipboard as a picture. */
 async copyCardImage(blob){
  try{
   if(globalThis.ClipboardItem&&navigator.clipboard?.write)await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);
   else{const d=desktop();if(!d)throw Error('this device cannot copy pictures');const {clipboard,nativeImage}=window.require('electron');clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer())));}
   new Notice('已复制卡片图片');
  }catch(error){console.error('RSSD card copy',error);new Notice('Could not copy the card: '+error.message,8000);}
 }
 /** Put text on the clipboard. */
 async copyText(text,what){
  try{await navigator.clipboard.writeText(text);new Notice('已复制'+what);}catch(error){new Notice('Could not copy: '+error.message,8000);}
 }
 /** Cards dragged out as files, on a computer; null elsewhere. */
 cardDrag(){if(this.drag===undefined){const d=desktop();this.drag=d?new CardDrag(d):null;}return this.drag;}
 /**
  * Once per vault that edits works, arrange the layout: the Works list in the left sidebar, and Preview, Cards,
  * Outline and Details as tabs in the center. Tabs that earlier versions kept in the right sidebar, or in a pane
  * of their own beside the note, are closed once. On the first arrangement, now that the properties have a place
  * of their own, the properties block at the top of each note is hidden; the vault's earlier choice is kept so it
  * can be restored. Panels left by earlier versions are removed.
  */
 async tidySidebar(){
  const version=this.settings.layoutVersion||0;
  if(version>=10||!this.syncSpaces().length||Platform.isMobile)return false;
  const workspace=this.app.workspace,notes=workspace.getLeavesOfType('markdown');
  // Whoever had Outline or Details open gets the work panel shown in their place.
  const hadPanel=LEGACY_PANEL_VIEWS.some(type=>workspace.getLeavesOfType(type).length>0);
  for(const type of ['rssd-preview','rssd-wechat',...LEGACY_PANEL_VIEWS])for(const leaf of workspace.getLeavesOfType(type))leaf.detach();
  for(const type of EDITOR_VIEWS)for(const leaf of workspace.getLeavesOfType(type)){
   const root=leaf.getRoot?.();
   // A tab that already shares a tab bar with a note is in place. The right sidebar is not where the outputs live.
   if(root===workspace.rightSplit||root===workspace.rootSplit&&leaf.parent&&!notes.some(note=>note.parent===leaf.parent))leaf.detach();
  }
  // The Works list sits in the left sidebar, in front of the file tree.
  await this.openWorks();
  // The work panel (details, sources, outline, review, annotation) sits in the right sidebar.
  await this.openReviewSidebar(hadPanel?'详情':undefined,{reveal:hadPanel});
  const vault=this.app.vault,before=vault.getConfig?.('propertiesInDocument');
  // Only on the first arrangement, so a vault that brought the properties back keeps them.
  if(version<2&&typeof vault.setConfig==='function'&&before!=='hidden'){this.settings.propertiesBefore=before||'visible';vault.setConfig('propertiesInDocument','hidden');}
  this.settings.layoutVersion=10;await this.saveSettings();
  return true;
 }
 /**
  * One tab per work, with the same header in each of its forms (work-tabs.mjs): the tab bar lists the work once,
  * and the header has the switch between 编辑, 文章 and 卡片, then the work's date and title, then what that form
  * alone needs. 文章 stands in for the note's reading mode, so the note's
  * own reading-mode button is put away. Desktop only; `restore` undoes it, for unloading.
  */
 syncWorkTabs({restore=false}={}){
  if(Platform.isMobile)return;
  try{
   const workspace=this.app.workspace,groups=new Set();
   const typeOf=leaf=>leaf.view?.getViewType?.()||leaf.getViewState?.()?.type||'';
   const workOf=leaf=>{const type=typeOf(leaf);if(type==='markdown'){const file=this.leafFile(leaf);return file&&this.isWork(file)?file:null;}return EDITOR_VIEWS.includes(type)?leaf.view?.titleFile||leaf.view?.file||null:null;};
   // The tab bar lists a work once (tabPlan): fold the output tabs behind, and the note behind an output in front.
   for(const type of ['markdown',...EDITOR_VIEWS])for(const leaf of workspace.getLeavesOfType?.(type)||[])if(leaf.parent?.type==='tabs')groups.add(leaf.parent);
   for(const group of groups){
    const members=(group.children||[]).filter(leaf=>leaf?.tabHeaderEl);
    const front=typeof group.currentTab==='number'?group.children?.[group.currentTab]:group.currentTab;
    const plan=restore?{folded:[],order:null}:tabPlan(members.map(leaf=>({type:typeOf(leaf),work:workOf(leaf)?.path||'',current:front?leaf===front:!!leaf.tabHeaderEl.hasClass?.('is-active')})));
    members.forEach((leaf,index)=>{const el=leaf.tabHeaderEl;el.toggleClass?.('rssd-tab-folded',plan.folded.includes(index));if(el.style)el.style.order=plan.order?String(plan.order[index]):'';});
   }
   for(const type of ['markdown',...EDITOR_VIEWS])for(const leaf of workspace.getLeavesOfType?.(type)||[]){
    const view=leaf.view,header=view?.containerEl?.querySelector?.('.view-header');if(!header)continue;
    const note=type==='markdown',file=note?this.leafFile(leaf):view.titleFile||view.file,work=!restore&&file&&this.isWork(file)?file:null;
    const form=work||!note&&!restore?formOf({type}):'';
    if(note)view.modeButtonEl?.toggle?.(!form);
    else{
     // An output tab is headed by its work, as the note is, not by "Article view".
     const label=work?this.workLabel(work):null,container=header.querySelector('.view-header-title-container');
     view.containerEl.toggleClass?.('rssd-work-output',!!label);
     let name=container?.querySelector('.rssd-work-header');
     if(label&&container)this.paintWorkHeader(container,work,label);
     else name?.remove();
    }
    let bar=header.querySelector('.rssd-form-switch');
    if(!form){bar?.remove();continue;}
    if(!bar){
     bar=createDiv({cls:'rssd-form-switch',attr:{role:'radiogroup','aria-label':'作品的形态'}});
     for(const item of WORK_FORMS){
      const button=bar.createEl('button',{attr:{type:'button',role:'radio','data-form':item.id,'aria-label':item.hint}});
      setIcon(button.createSpan(),item.icon);button.createSpan({text:item.label});
      button.addEventListener('click',()=>void this.showForm(leaf,item.id));
     }
     // Before the title, so the switch is in the same place in all three tabs.
     const title=header.querySelector('.view-header-title-container');if(title)header.insertBefore(bar,title);else header.appendChild(bar);
    }
    for(const button of bar.querySelectorAll('button'))button.setAttribute('aria-checked',String(button.dataset.form===form));
   }
  }catch(error){console.error('RSSD work tabs',error);}
 }
 /** Go from one of a work's tabs to another of its forms: the note, the article or the cards. */
 async showForm(leaf,form){
  const workspace=this.app.workspace,type=leaf?.view?.getViewType?.();
  const held=type==='markdown'?this.leafFile(leaf):leaf?.view?.titleFile||leaf?.view?.file,file=held&&this.isWork(held)?held:this.currentWork();
  if(!file||formOf({type})===form)return;
  const target=formTarget(form);
  if(target.type!=='markdown'){this.shownWork=file;await this.openView(target.type,file);}
  else{const note=await this.openWorkNote(file);if(!note)return;workspace.revealLeaf(note);workspace.setActiveLeaf?.(note,{focus:true});}
  this.syncWorkTabs();
 }
 /** Show one of the output tabs where it is, or open it beside the note; `given` is the work to show in it. */
 async openView(type,given){
  const workspace=this.app.workspace;let leaf=workspace.getLeavesOfType(type).find(item=>!workspace.rootSplit||item.getRoot?.()===workspace.rootSplit);
  if(!leaf){leaf=this.previewTab(type);if(!leaf)return;await leaf.setViewState({type,active:true});}
  workspace.revealLeaf(leaf);
  const file=given||this.currentWork();if(file&&typeof leaf.view?.show==='function')void leaf.view.show(file);
 }
 /**
  * The one tab bar in the editor. A leaf inserted into the root split is a new region, so this never
  * returns the split itself. An empty editor still has a tab bar; the Works list, which has the focus
  * after a click, does not.
  */
 editorTabGroup(){
  const workspace=this.app.workspace,root=workspace.rootSplit;
  const inEditor=leaf=>!root||leaf.getRoot?.()===root;
  const groupOf=leaf=>leaf?.parent?.type==='tabs'&&inEditor(leaf)?leaf.parent:null;
  const from=types=>types.flatMap(type=>workspace.getLeavesOfType?.(type)||[]).map(groupOf).find(Boolean);
  const known=from(EDITOR_VIEWS)||from(['markdown']);
  if(known)return known;
  const recent=groupOf(workspace.getMostRecentLeaf?.(root));
  if(recent)return recent;
  const skip=new Set([workspace.leftSplit,workspace.rightSplit]);
  const walk=node=>{
   if(!node||skip.has(node))return null;
   if(node.type==='tabs')return node;
   for(const child of node.children||[]){const found=walk(child);if(found)return found;}
   return null;
  };
  return walk(root);
 }
 /**
  * Preview, Cards, Outline and Details are four tabs of one center section, not four sections. A copy that
  * landed in another section is closed. The tab already in front stays in front.
  */
 async ensureCenterTabs(){
  const workspace=this.app.workspace;
  const inEditor=leaf=>!workspace.rootSplit||leaf.getRoot?.()===workspace.rootSplit;
  const frontType=workspace.getMostRecentLeaf?.()?.view?.getViewType?.();
  let group=this.editorTabGroup();
  // One new tab, and only when the editor has no tab bar yet. Never a child of the root split:
  // that child is a region, and the next three would be three more regions.
  let slot=null;
  if(!group){
   const anchor=workspace.getMostRecentLeaf?.(workspace.rootSplit);
   if(anchor&&inEditor(anchor))workspace.setActiveLeaf?.(anchor,{focus:false});
   slot=workspace.getLeaf?.('tab')||null;
   if(slot?.parent?.type==='tabs'&&inEditor(slot))group=slot.parent;
  }
  for(const type of EDITOR_VIEWS){
   let keep=workspace.getLeavesOfType(type).find(leaf=>group?leaf.parent===group:inEditor(leaf));
   if(!keep){
    let leaf=slot;slot=null;
    if(!leaf&&group?.type==='tabs'&&typeof workspace.createLeafInParent==='function')leaf=workspace.createLeafInParent(group,group.children?.length||0);
    if(!leaf)return;
    await leaf.setViewState({type,active:false});
    if(!group&&leaf.parent?.type==='tabs'&&inEditor(leaf))group=leaf.parent;
    keep=leaf;
   }
   for(const leaf of workspace.getLeavesOfType(type))if(leaf!==keep)leaf.detach();
  }
  const prefer=EDITOR_VIEWS.includes(frontType)?frontType:'rssd-article';
  const shown=workspace.getLeavesOfType(prefer).find(leaf=>!group||leaf.parent===group);
  if(shown)workspace.revealLeaf(shown);
 }
 /** A new tab in the same section as the open work, never a new section. */
 previewTab(){
  const workspace=this.app.workspace,group=this.editorTabGroup();
  if(group?.type==='tabs'&&typeof workspace.createLeafInParent==='function')return workspace.createLeafInParent(group,group.children?.length||0);
  const anchor=workspace.getMostRecentLeaf?.(workspace.rootSplit);
  if(anchor&&(!workspace.rootSplit||anchor.getRoot?.()===workspace.rootSplit))workspace.setActiveLeaf?.(anchor,{focus:false});
  return workspace.getLeaf('tab');
 }
 openDetails(){return this.openReviewSidebar('详情');}
 /** The work panel in the right sidebar, on one of its pages when one is named. */
 async openReviewSidebar(page,{reveal=true}={}){
  const ws=this.app.workspace;
  let leaf=ws.getLeavesOfType(REVIEW_VIEW)[0];
  if(!leaf){
   leaf=ws.getRightLeaf(false);
   if(!leaf)return;
   await leaf.setViewState({type:REVIEW_VIEW,active:reveal});
  }
  if(reveal)await ws.revealLeaf(leaf);
  if(page){await leaf.loadIfDeferred?.();leaf.view?.showPage?.(page);}
 }
 openOutline(){return this.openReviewSidebar('大纲');}
 /** The details form or the outline of a work, drawn into `el`; the work panel hosts both. */
 workPanel(kind,el){return kind==='details'?new WorkDetails(this,el):new WorkOutline(this,el);}
 /** The work open in the editor, even while a sidebar tab has the focus. */
 /**
  * The editable note, in the same tab bar as the outputs. A work that is already open keeps its tab and an
  * empty editor tab is used up; otherwise the work gets a new tab at the end, so the works already open stay.
  */
 async openWorkNote(file){
  const workspace=this.app.workspace,group=this.editorTabGroup();
  const inEditor=leaf=>!workspace.rootSplit||leaf.getRoot?.()===workspace.rootSplit;
  const inGroup=leaf=>group?leaf.parent===group:inEditor(leaf);
  const works=workspace.getLeavesOfType('markdown').filter(leaf=>{const held=this.leafFile(leaf);return inGroup(leaf)&&held&&this.isWork(held);});
  let leaf=works.find(item=>this.leafFile(item)?.path===file.path)||workspace.getLeavesOfType('empty').find(inGroup);
  if(!leaf){
   if(group?.type==='tabs'&&typeof workspace.createLeafInParent==='function')leaf=workspace.createLeafInParent(group,group.children?.length||0);
   else leaf=this.previewTab();
  }
  if(!leaf)return null;
  if(typeof leaf.openFile==='function')await leaf.openFile(file,{active:false});
  else await leaf.setViewState?.({type:'markdown',state:{file:file.path},active:false});
  return leaf;
 }
 /**
  * Open a work from the Works list. Each work has its own tab; the outputs share that tab bar and show the
  * work chosen last. The note comes forward until one of the outputs is already in front.
  */
 async openWorkFile(file){
  const workspace=this.app.workspace,front=workspace.getMostRecentLeaf?.();
  const keepFront=EDITOR_VIEWS.includes(front?.view?.getViewType?.());
  const group=this.editorTabGroup();
  const hadNote=workspace.getLeavesOfType('markdown').some(leaf=>{const held=this.leafFile(leaf);return held&&this.isWork(held)&&(!group||leaf.parent===group);});
  this.shownWork=file;
  const note=await this.openWorkNote(file);
  await this.ensureCenterTabs();
  this.followWork(file);
  if(keepFront&&hadNote&&front)workspace.revealLeaf(front);
  else if(note)workspace.revealLeaf(note);
 }
 /** Point every open RSSD tab at a work; ones not loaded yet take it when shown. */
 followWork(file){
  this.shownWork=file;
  for(const leaf of this.app.workspace.getLeavesOfType(REVIEW_VIEW))leaf.view?.schedule?.();
  for(const type of EDITOR_VIEWS)for(const leaf of this.app.workspace.getLeavesOfType(type))if(typeof leaf.view?.show==='function')void leaf.view.show(file);
  this.refreshTitles?.();
 }
 currentWork(){
  const workspace=this.app.workspace,active=workspace.getActiveFile();
  if(active&&this.isWork(active))return active;
  // The work last opened from the list or brought to the front, while a note tab still holds it.
  const last=this.shownWork;if(last&&workspace.getLeavesOfType('markdown').some(leaf=>this.leafFile(leaf)===last))return last;
  const recent=workspace.getMostRecentLeaf?.()?.view?.file;if(recent&&this.isWork(recent))return recent;
  return workspace.getLeavesOfType('markdown').map(leaf=>this.leafFile(leaf)).find(file=>file&&this.isWork(file))||null;
 }
 /** The note a tab holds. A tab Obsidian has not loaded yet (behind others after a restart) has no file on its
  * view, but its saved state still says which note it is. */
 leafFile(leaf){
  if(leaf?.view?.file)return leaf.view.file;
  const path=leaf?.getViewState?.()?.state?.file,file=typeof path==='string'?this.app.vault.getAbstractFileByPath?.(path):null;
  return file instanceof TFile?file:null;
 }
 /** Show the properties block at the top of notes again, as the vault had it before the details panel. */
 restoreProperties(){
  this.app.vault.setConfig?.('propertiesInDocument',this.settings.propertiesBefore||'visible');
  this.settings.propertiesBefore=null;return this.saveSettings();
 }
 openPreview(){return this.openView('rssd-article');}

 async refreshStates(){
  try{
   const states=await this.operations.run('status',()=>this.statesAll()),counts={};
   for(const state of Object.values(states))counts[state]=(counts[state]||0)+1;
   new Notice(Object.entries(counts).map(([state,n])=>n+' '+(STATE_LABELS[state]||state)).join(' · ')||'No works');
  }catch(error){new Notice('Check failed: '+error.message);}
 }
}

class RssdSettings extends PluginSettingTab{
 constructor(app,plugin){super(app,plugin);this.plugin=plugin;}
 /** A vault of several spaces: every space this device is approved for, each with its folder and whether it syncs. */
 spaceRows(containerEl){
  const plugin=this.plugin,s=plugin.settings,spaces=s.spaces||[];
  new Setting(containerEl).setName('Spaces').setHeading().setDesc(spaces.length?'This vault keeps each space in a folder of its own. Untick a space to stop updating and saving it; its folder stays. Which spaces are listed is decided by the Center: they are the ones this device or token is approved for.':'Log in to see the spaces this device is approved for.');
  for(const space of spaces){
   const folder=s.spaceFolders?.[space]||'',site=wechatSite(space);
   new Setting(containerEl).setName((site?.name||space)+' · '+space).setDesc(folder?'Folder: '+folder+'/':'Not in this vault yet')
    .addToggle(t=>t.setValue(!!folder&&s.syncSpaces?.[space]!==false).onChange(async on=>{
     if(plugin.operations.active){t.setValue(!on);new Notice('RSSD is busy; try again when it finishes.');return;}
     (s.syncSpaces??={})[space]=on;plugin.assignSpaceFolders([space]);await plugin.saveSettings();plugin.setStatus(plugin.idleStatus());
     for(const leaf of plugin.app.workspace.getLeavesOfType('rssd-works'))leaf.view?.render?.();
     this.display();
    }));
  }
 }
 /** The key, first and on its own: what it covers, or where to paste one and where to get one. */
 keyRows(containerEl){
  const plugin=this.plugin,s=plugin.settings,token=plugin.token(),revoked=token&&s.keyRevoked;
  new Setting(containerEl).setName('RSSD 密钥').setHeading();
  if(token&&!revoked&&!this.changingKey){
   const sites=(s.spaces||[]).map(space=>wechatSite(space)?.name||space).join('、');
   new Setting(containerEl).setName('已连接').setDesc((sites?'站点：'+sites:'')+(s.center?'；包括 RSSD Center':'')+'。')
    .addButton(b=>b.setButtonText('换一把密钥').onClick(()=>{this.changingKey=true;this.display();}));
   return;
  }
  let value='';
  const paste=new Setting(containerEl).setName(revoked?'这把密钥已被撤销，请填入新的密钥':'填入密钥')
   .setDesc('密钥决定这个 vault 里有哪些站点：只有一个站点时，作品直接放在 vault 里；有几个站点，或者勾了 RSSD Center，每个站点各占一个文件夹。')
   .addText(t=>{t.inputEl.type='password';t.setPlaceholder('rssd_device_…').onChange(v=>{value=v;});t.inputEl.style.width='16em';})
   .addButton(b=>b.setButtonText('连接').setCta().onClick(async()=>{
    b.setDisabled(true);
    try{await plugin.adoptToken(value);this.changingKey=false;}catch(error){new Notice('没有连接：'+error.message,12000);}
    finally{b.setDisabled(false);this.display();}
   }));
  const origin=(()=>{try{return centerOrigin(s.origin);}catch{return '';}})();
  const help=paste.descEl.createDiv();
  if(origin){help.appendText('还没有密钥？');const a=help.createEl('a',{text:'在 RSSD Center 生成密钥',href:origin+CENTER_KEYS_PATH});a.target='_blank';help.appendText('，或者 ');}
  const browser=help.createEl('a',{text:'用浏览器登录',href:'#'});
  browser.addEventListener('click',event=>{event.preventDefault();plugin.login().then(()=>{this.changingKey=false;this.display();}).catch(error=>{if(error?.code!=='cancelled')new Notice('Login failed: '+error.message,10000);});});
  help.appendText('。');
  if(this.changingKey)paste.addButton(b=>b.setButtonText('取消').onClick(()=>{this.changingKey=false;this.display();}));
 }
 display(){
  const {containerEl:root}=this,s=this.plugin.settings;root.empty();
  this.keyRows(root);
  // Everything else is rarely needed: kept, folded away under 高级设置.
  const details=root.createEl('details',{cls:'rssd-settings-advanced'});details.createEl('summary',{text:'高级设置'});
  if(this.advancedOpen)details.open=true;details.addEventListener('toggle',()=>{this.advancedOpen=details.open;});
  const containerEl=details.createDiv();
  new Setting(containerEl).setName('Center address').setDesc('The HTTPS address of your RSSD Center.')
   .addText(t=>t.setPlaceholder('https://center.example.org').setValue(s.origin).setDisabled(!!this.plugin.token()||!!s.boundSpace).onChange(async v=>{if(this.plugin.operations.active||this.plugin.token()||s.boundSpace)return;t.inputEl.value=v;s.origin=v.trim();s.boundOrigin=s.origin;await this.plugin.saveSettings();}));
  new Setting(containerEl).setName('Read articles online').setDesc('Browse the site\'s articles without downloading them into this vault.')
   .addButton(b=>b.setButtonText('Open reader').onClick(()=>this.plugin.openReader()));
  new Setting(containerEl).setName('Device name').setDesc('Shown in the Center when you approve this device.')
   .addText(t=>t.setValue(s.deviceName).onChange(async v=>{s.deviceName=v.trim();await this.plugin.saveSettings();}));
  // A pool vault has no sync space: choosing one here would turn it into a works vault with topics in it.
  if(poolSettingRows(containerEl,this.plugin,Setting)){/* a topic pool has no works */}
  else if(this.plugin.multiSpace())this.spaceRows(containerEl);
  else new Setting(containerEl).setName('Sync space').setDesc(s.boundSpace?'This vault is bound to '+s.boundSpace+'. Use a separate vault for another space.':'Only for editing: choosing a space downloads its works into this vault and syncs edits as private drafts. Reading online needs no space here.')
   .addDropdown(t=>{t.addOption('','Choose a space');for(const id of new Set([s.workspaceId,...(s.spaces||[])].filter(Boolean)))t.addOption(id,id);t.setValue(s.workspaceId).setDisabled(!!s.boundSpace).onChange(async v=>{if(this.plugin.operations.active||s.boundSpace)return;s.workspaceId=v;await this.plugin.saveSettings();});});
  // A device token made in the Center's settings (设备连接) and added under Settings → Keychain: no browser here.
  if(typeof SecretComponent==='function')new Setting(containerEl).setName('Device token from the Keychain')
   .setDesc('Or create a device connection in the Center (设置 → 设备连接, choosing its spaces), copy its credential, add it under Settings → Keychain, and choose it here.')
   .addComponent(el=>new SecretComponent(this.app,el).setValue(s.tokenSecret||'').onChange(async name=>{
    if(!name)return;
    try{await this.plugin.useKeychainToken(name);}catch(error){new Notice('Could not use that token: '+error.message,10000);}
    this.display();
   }));
  new Setting(containerEl).setName('Command links').setDesc('Allow local commands to drive this vault. Each request has its own receipt.').addToggle(t=>t.setValue(!!s.allowAutomation).onChange(async v=>{s.allowAutomation=v;await this.plugin.saveSettings();}));
  new Setting(containerEl).setName('Automatic sync').setDesc('Periodically update from the Center and save changed works as private drafts. Conflicts and read-only spaces need attention; this never publishes.').addToggle(t=>t.setValue(s.autoSync!==false).onChange(async v=>{s.autoSync=v;await this.plugin.saveSettings();}));
  new Setting(containerEl).setName('Properties in the article').setDesc('Work details are edited in the Details tab next to the note, so the properties block at the top of each note is hidden. Show it again here.')
   .addButton(b=>b.setButtonText('Show in article').onClick(async()=>{await this.plugin.restoreProperties();new Notice('The properties block is shown in notes again.');}));
  new Setting(containerEl).setName('Plugin updates').setDesc(BUILD_VERSION?'Install new signed RSSD releases from the Center automatically. This vault runs RSSD '+BUILD_VERSION+'.':'This is a development build ('+this.plugin.manifest.version+'). It installs a signed release only when you check.')
   .addToggle(t=>t.setValue(s.pluginUpdates!==false).onChange(async v=>{s.pluginUpdates=v;await this.plugin.saveSettings();}))
   .addButton(b=>b.setButtonText('Check now').onClick(()=>this.plugin.checkPluginUpdate({manual:true})));
  new Setting(containerEl).setName('Update works').setDesc(this.plugin.multiSpace()?'Download new and changed works of every space ticked above into its folder. Notes with local changes are never overwritten.':'Download new and changed works into '+WORKS_FOLDER+'/ (images go to '+MEDIA_FOLDER+'/). Notes with local changes are never overwritten.')
   .addButton(b=>b.setButtonText('Update').onClick(()=>this.plugin.pull()));
 }
}

// The Works list: every work of the space in the left sidebar, newest first, as cards or one line per work, with
// its section as a label, one language at a time. The filter panel narrows it by stage, status, section, date,
// type and writer, and chooses the order. Read from the vault (writers from the Center, kept on this device), so it is instant and works offline;
// "edited" means changed since the last sync with the Center.
/**
 * The Works list's filter panel, opened in place under the search box so the list it narrows stays in view below.
 * Every change applies at once and is kept on this device; the count beside each option is how many works it would
 * list with the other choices kept, and an option that would list nothing is left out unless it is chosen. The head
 * stays in view with the number of works listed. Groups fold, and which are open is kept on this device. Closes
 * with the filter button, the head's close button, or Escape.
 */
const FILTER_GROUPS_OPEN={stages:true,status:true,spaces:true,sections:true,dates:true};
const onPress=(el,run)=>{el.addEventListener('click',run);el.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();run();}});};
class WorksFilterPanel{
 constructor(view,anchor,host){
  this.view=view;this.anchor=anchor;
  this.el=host.createDiv({cls:'rssd-filter-panel',attr:{role:'region','aria-label':'筛选作品'}});
  this.el.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.close();this.anchor.focus();}});
 }
 close(){this.el.remove();if(this.view.panel===this)this.view.panel=null;this.anchor.setAttribute('aria-expanded','false');}
 draw(){
  const el=this.el,focused=el.contains(document.activeElement)?document.activeElement:null;
  // A date or a name being typed is not interrupted by the list redrawing underneath.
  if(focused&&['date','text'].includes(focused.type))return;
  const view=this.view,f=view.filterState,dated=withDates(f),c=view.counts,names=view.names||new Map(),scroll=el.scrollTop,set=next=>view.setFilter(next);
  el.empty();
  const head=el.createDiv({cls:'rssd-filter-head'});
  head.createSpan({cls:'rssd-filter-head-count',text:'列出 '+c.dates+' 篇'});
  const reset=head.createEl('button',{text:'重置'});reset.dataset.key='reset';reset.disabled=!narrowedWithin(f);reset.addEventListener('click',()=>set(clearedWithin(view.filterState)));
  const shut=head.createDiv({cls:'clickable-icon',attr:{role:'button',tabindex:'0','aria-label':'收起筛选'}});setIcon(shut,'x');onPress(shut,()=>{this.close();this.anchor.focus();});
  // A folded group still says how many of its values are chosen. Returns the group to fill, or null when folded.
  const group=(id,title,chosen=0,fallback=FILTER_GROUPS_OPEN[id]===true)=>{
   const open=view.groupOpen(id,fallback),g=el.createDiv({cls:'rssd-filter-group'+(open?' is-open':'')}),t=g.createEl('button',{cls:'rssd-filter-title'});
   setIcon(t.createSpan({cls:'rssd-filter-chevron'}),open?'chevron-down':'chevron-right');t.createSpan({text:title});
   if(chosen)t.createSpan({cls:'rssd-filter-title-chosen',text:String(chosen)});
   t.dataset.key='group:'+id;t.setAttribute('aria-expanded',String(open));t.addEventListener('click',()=>{view.setGroupOpen(id,!open);this.draw();});
   return open?g:null;
  };
  const note=(parent,text)=>{if(parent&&text)parent.createDiv({cls:'rssd-filter-note',text});};
  const segments=(parent,key,items,current,pick)=>{
   if(!parent)return;
   const row=parent.createDiv({cls:'rssd-filter-segments'});
   for(const [id,label,count,hint] of items){const b=row.createEl('button',{cls:'rssd-filter-segment'+(current===id?' is-active':''),text:count===undefined?label:label+' '+count});b.dataset.key=key+':'+id;b.setAttribute('aria-pressed',String(current===id));if(hint)b.setAttribute('aria-label',label+'：'+hint);b.addEventListener('click',()=>pick(id));}
  };
  const toggles=(parent,key,items,pick)=>{
   if(!parent)return;
   const row=parent.createDiv({cls:'rssd-filter-toggles'});
   for(const {id,label,on,locked} of items){const b=row.createEl('button',{cls:'rssd-filter-toggle'+(on?' is-active':''),text:label});b.dataset.key=key+':'+id;b.setAttribute('aria-pressed',String(on));if(locked){b.disabled=true;b.setAttribute('aria-label',label+'（至少保留一项）');}b.addEventListener('click',()=>pick(id,on));}
  };
  const options=(parent,facet,entries,every=false)=>{
   if(!parent)return;
   const listed=entries.filter(({value,count})=>every||count||f[facet].includes(value));
   if(!listed.length)note(parent,'现在的筛选下没有可选的项。');
   for(const {value,name,count,without} of listed){
    const row=parent.createEl('label',{cls:'rssd-filter-option'+(count?'':' is-empty')}),box=row.createEl('input',{type:'checkbox'});
    box.checked=f[facet].includes(value);box.dataset.key=facet+':'+value;box.addEventListener('change',()=>set(toggled(view.filterState,facet,value)));
    row.createSpan({cls:'rssd-filter-option-name',text:name});
    // A facet with an opposite (tags): a second control leaves out the works that carry this value.
    if(without){const off=f[without].includes(value),b=row.createEl('button',{cls:'rssd-filter-without'+(off?' is-active':''),text:'不含'});b.dataset.key=without+':'+value;b.setAttribute('aria-pressed',String(off));b.setAttribute('aria-label',off?'现在不列出挂着“'+name+'”的作品，点一下取消':'不列出挂着“'+name+'”的作品');b.addEventListener('click',event=>{event.preventDefault();set(toggled(view.filterState,without,value));});}
    row.createSpan({cls:'rssd-filter-option-count',text:String(count)});
   }
  };
  // Filters kept by name, to use again; the language on screen stays as it is.
  const saved=view.savedFilters,keep=group('saved','常用筛选',0,saved.length>0);
  if(keep){
   for(const [index,item] of saved.entries()){
    const row=keep.createDiv({cls:'rssd-filter-saved'}),use=row.createEl('button',{cls:'rssd-filter-saved-name',text:item.name});
    use.dataset.key='saved:'+index;use.addEventListener('click',()=>set({...item.filter,locale:view.filterState.locale}));
    const drop=row.createDiv({cls:'clickable-icon',attr:{role:'button',tabindex:'0','aria-label':'删除“'+item.name+'”'}});setIcon(drop,'x');onPress(drop,()=>{view.saveFilters(saved.filter((_,at)=>at!==index));this.draw();});
   }
   if(narrowedBy(f)){
    const row=keep.createDiv({cls:'rssd-filter-save'}),name=row.createEl('input',{type:'text',attr:{placeholder:'给现在的筛选起个名字',maxlength:'24'}}),save=row.createEl('button',{text:'保存'});
    const store=()=>{const text=name.value.trim();if(!text)return;name.blur();view.saveFilters([...saved.filter(item=>item.name!==text),{name:text,filter:view.filterState}]);this.draw();};
    save.addEventListener('click',store);name.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();store();}});
   }else if(!saved.length)note(keep,'先选好筛选条件，再在这里存成常用筛选。');
  }
  // From idea to website: topics (the demand pool) only where the vault has them. One stage always stays on.
  const topics=!!view.plugin.topicPool?.enabled();
  toggles(group('stages','阶段'),'stages',(topics?['topic','draft','published']:['draft','published']).map(id=>({id,label:STAGE_LABELS[id]+' '+(c.stages[id]||0),on:f.stages.includes(id),locked:f.stages.length===1&&f.stages[0]===id})),id=>set(toggled(view.filterState,'stages',id)));
  const status=group('status','状态',f.status!=='all'?1:0);
  segments(status,'status',[['all',STATUS_LABELS.all,c.status.all],['edited',STATUS_LABELS.edited,c.status.edited],['check',STATUS_LABELS.check,c.status.check,CHECK_HINT]],f.status,id=>set({...view.filterState,status:id}));
  if(view.filling)note(status,'正在核对哪些作品有改动，数字还会变。');
  // Which space the list is in is chosen above the list (see drawSpaces), not here.
  const spaceIds=[...new Set([...view.plugin.syncSpaces(),...c.spaces.keys(),...f.spaces])].filter(Boolean);
  // Sections in the site's order, then any the site does not name.
  // A vault of several spaces has dozens of sections between them: they are offered for the chosen spaces only.
  const several=spaceIds.length>1,spaceOf=id=>names.get(id)?.space||(several?String(id).split('/')[0]:'');
  const sectionIds=[...new Set([...names.keys(),...c.sections.keys(),...f.sections])].filter(id=>!several||f.sections.includes(id)||f.spaces.includes(spaceOf(id)));
  // With several spaces chosen, each section says whose it is, since two sites may use the same name.
  const ofSpace=id=>several&&f.spaces.length!==1?' · '+view.spaceName(spaceOf(id)):'';
  const sections=group('sections','栏目',f.sections.length);
  if(several&&!f.spaces.length&&sections){if(f.sections.length)options(sections,'sections',sectionIds.map(id=>({value:id,name:(view.sectionName(id)||'没有栏目')+ofSpace(id),count:c.sections.get(id)||0})));note(sections,'这个仓库有 '+spaceIds.length+' 个空间。先在列表上方选一个站点，这里再列出它的栏目。');}
  else options(sections,'sections',sectionIds.map(id=>({value:id,name:(view.sectionName(id)||'没有栏目')+ofSpace(id),count:c.sections.get(id)||0})));
  const dates=group('dates','日期',f.range||f.from||f.to?1:0);
  if(dates){
   toggles(dates,'range',Object.entries(DATE_RANGES).map(([id,label])=>({id,label,on:f.range===id})),(id,on)=>set(withDateChoice(view.filterState,on?{}:{range:id})));
   const grid=dates.createDiv({cls:'rssd-filter-dates'});
   for(const [key,label] of [['from','从'],['to','到']]){
    grid.createSpan({text:label});const input=grid.createEl('input',{type:'date'});input.value=dated[key];input.dataset.key='date:'+key;
    // Typing a date replaces a named range with the dates it stood for, changed by this one.
    input.addEventListener('change',()=>{const now=withDates(view.filterState);set(withDateChoice(view.filterState,{from:now.from,to:now.to,[key]:input.value}));});
    input.addEventListener('blur',()=>window.setTimeout(()=>{if(view.panel===this)this.draw();},0));
   }
  }
  options(group('types','类型',f.types.length),'types',Object.entries(WORK_TYPE_LABELS).map(([value,name])=>({value,name,count:c.types.get(value)||0})));
  // Topic states narrow the topics only, so they are offered while topics are listed.
  if(topics&&f.stages.includes('topic')||f.topicStates.length)options(group('topicStates','选题状态',f.topicStates.length),'topicStates',Object.entries(TOPIC_STATE_LABELS).map(([value,name])=>({value,name,count:c.topicStates.get(value)||0})));
  // External-post tags under their groups, as the picker shows them, then "none". A tag is named by its own words;
  // the platform is added when the group does not already say it. A tag chosen before but no longer listed stays.
  const tags=view.plugin.allPostTags(),tagBox=group('postTags','外发标记',f.postTags.length+f.withoutTags.length);
  if(tagBox){
   const count=id=>c.postTags.get(id)||0;let any=false;
   for(const g of postTagGroups(Object.values(tags),{all:true})){
    const entries=g.tags.filter(tag=>count(tag.id)||f.postTags.includes(tag.id)||f.withoutTags.includes(tag.id)).map(tag=>{const platform=POST_PLATFORMS[tag.platform]?.label;return {value:tag.id,name:tag.text+(platform&&platform!==g.group?' · '+platform:''),count:count(tag.id),without:'withoutTags'};});
    if(!entries.length)continue;any=true;
    tagBox.createDiv({cls:'rssd-filter-subtitle',text:g.retired?'已停用':g.group||'未分组'});options(tagBox,'postTags',entries,true);
   }
   const gone=[...f.postTags,...f.withoutTags].filter(id=>id!==NOT_TAGGED&&!tags[id]);
   if(gone.length){any=true;options(tagBox,'postTags',gone.map(value=>({value,name:'已删除的标记',count:count(value),without:'withoutTags'})),true);}
   if(any)tagBox.createDiv({cls:'rssd-filter-subtitle',text:'其他'});
   options(tagBox,'postTags',[{value:NOT_TAGGED,name:'没有外发标记',count:count(NOT_TAGGED)}],true);
   // Where tags come from, for someone who has not put one on yet.
   // Tags go on several works at once from here: the works listed now, in the language on screen.
   if(!Platform.isMobile&&Object.keys(tags).length){const many=tagBox.createEl('button',{cls:'rssd-filter-batch',text:'给列出的 '+view.listedWorks().length+' 篇批量挂标记…'});many.dataset.key='batch';many.disabled=!view.listedWorks().length;many.addEventListener('click',()=>view.tagListed());}
   if(!any)note(tagBox,(Object.keys(tags).length?'现在列出的作品都还没挂标记。':'标记清单还是空的。')+'在作品上点右键，选“外发标记…”，可以挂上已有的标记，也可以新建。挂上以后，点卡片上的标记就能按它筛选。');
  }
  options(group('cardVariants','卡片版本',f.cardVariants.length),'cardVariants',Object.entries(CARD_VARIANTS).map(([value,name])=>({value,name,count:c.cardVariants.get(value)||0})));
  // 待标注 and 已标注, where the Center's annotations were read: a published work this device has or has not answered.
  if(c.annotation.size||f.annotation.length)options(group('annotation','数据标注',f.annotation.length),'annotation',Object.entries(ANNOTATION_LABELS).map(([value,name])=>({value,name,count:c.annotation.get(value)||0})),true);
  // Agents, models and machines by name, so an option keeps its place as the counts change; "not recorded" last.
  const writerNote=view.writerNote();
  for(const [facet,title] of [['agents','Agent'],['models','模型'],['machines','机器']]){
   const box=group(facet,title,f[facet].length),count=c[facet],values=[...new Set([...count.keys(),...f[facet]])].filter(v=>v!==NO_WRITER).sort((a,b)=>a.localeCompare(b));
   options(box,facet,[...values.map(v=>({value:v,name:v,count:count.get(v)||0})),{value:NO_WRITER,name:'没有记录',count:count.get(NO_WRITER)||0}]);
   note(box,writerNote);
  }
  segments(group('sort','排序',view.sort!=='newest'?1:0),'sort',Object.entries(SORTS).map(([id,label])=>[id,label]),view.sort,id=>view.setSort(id));
  el.scrollTop=scroll;
  // Keyboard focus stays on the control that was used.
  const key=focused?.dataset?.key;if(key)el.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus();
 }
}

const WORK_STATES={synced:'Synced',edited:'Edited since the last sync',saving:'Saving to the Center',conflict:'Conflict: needs attention',unlinked:'Not updated from the Center yet'};
const WORKS_PAGE=60;
// Where writers ({agent, model, machine}) are kept on this device. A new name makes every writer be read again after a fix.
const WRITERS_KEY='rssd-writers-6';
const FILTER_KEY='rssd-works-filter',FILTER_GROUPS_KEY='rssd-works-filter-groups',FILTER_SAVED_KEY='rssd-works-filter-saved',SORT_KEY='rssd-works-sort';
class WorksView extends ItemView{
 constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.query='';this.limit=WORKS_PAGE;this.panel=null;this.states=new Map();this.topicEdits=new Map();
  // What is listed, kept on this device (see works-filter.mjs).
  this.filterState=(()=>{try{return normalizeFilter(this.app.loadLocalStorage?.(FILTER_KEY));}catch{return emptyFilter();}})();
  // Which filter groups are unfolded, the filters kept by name, and the list's order: all on this device.
  const kept=key=>{try{return this.app.loadLocalStorage?.(key);}catch{return null;}};
  this.groups=(value=>value&&typeof value==='object'?value:{})(kept(FILTER_GROUPS_KEY));
  this.savedFilters=(value=>Array.isArray(value)?value.filter(item=>item&&typeof item.name==='string'&&item.name).map(item=>({name:item.name,filter:normalizeFilter(item.filter)})):[])(kept(FILTER_SAVED_KEY));
  this.sort=(value=>Object.hasOwn(SORTS,value)?value:'newest')(kept(SORT_KEY));
  this.facts=new Map();this.shown=new Map();this.timer=null;this.filling=false;this.fetchingWriters=false;this.writersStopped=false;this.unreadWriters=0;this.machineAsked=new Set();
  // Who wrote each edition, read from the Center once per version and kept on this device.
  this.writers=(()=>{try{const kept=this.app.loadLocalStorage?.(WRITERS_KEY);return kept&&typeof kept==='object'?kept:{};}catch{return {};}})();
  this.layout=this.app.loadLocalStorage?.('rssd-works-layout')==='list'?'list':'cards';}
 getViewType(){return 'rssd-works';}
 getDisplayText(){return 'Works';}
 getIcon(){return 'library';}
 async onOpen(){
  try{this.build();}catch(error){console.error('RSSD works',error);this.contentEl.empty();this.contentEl.createDiv({cls:'rssd-works-empty',text:'Could not show the works: '+(error?.message||error)});}
 }
 build(){
  const el=this.contentEl;el.empty();el.addClass('rssd-works');
  const top=el.createDiv({cls:'rssd-works-top'});
  // Which site's works are listed: a switcher above everything else, in a vault of several spaces.
  this.spaceHost=top.createDiv({cls:'rssd-space-nav'});this.spaceHost.hide();
  const bar=top.createDiv({cls:'rssd-works-bar'});
  const search=bar.createEl('input',{type:'search',cls:'rssd-works-search',attr:{placeholder:'搜索标题、摘要、作者、分类'}});
  search.addEventListener('input',()=>{this.query=search.value;this.render();});
  // The filter button opens the filter panel; it turns the accent colour and shows how many facets narrow the list.
  this.filterButton=bar.createDiv({cls:'clickable-icon rssd-works-filter',attr:{role:'button',tabindex:'0','aria-expanded':'false'}});setIcon(this.filterButton,'list-filter');
  this.filterBadge=this.filterButton.createSpan({cls:'rssd-works-filter-count'});
  onPress(this.filterButton,()=>this.togglePanel());
  // Which language's works are listed is a choice of list, not a filter: its own button, in a vault with English works.
  this.localeButton=bar.createDiv({cls:'clickable-icon rssd-works-locale',attr:{role:'button',tabindex:'0'}});
  onPress(this.localeButton,()=>this.setFilter({...this.filterState,locale:this.filterState.locale==='en'?'zh-CN':'en'}));
  // Cards or one line per work; remembered on this device only.
  const layout=bar.createDiv({cls:'clickable-icon rssd-works-layout',attr:{role:'button',tabindex:'0'}});
  const showLayout=()=>{layout.empty();setIcon(layout,this.layout==='cards'?'list':'layout-list');layout.setAttribute('aria-label',this.layout==='cards'?'Show as a list':'Show as cards');};
  const switchLayout=()=>{this.layout=this.layout==='cards'?'list':'cards';this.app.saveLocalStorage?.('rssd-works-layout',this.layout);showLayout();this.render();};
  layout.addEventListener('click',switchLayout);
  layout.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();switchLayout();}});
  showLayout();
  this.active=top.createDiv({cls:'rssd-works-active'});this.panelHost=top.createDiv();
  this.list=el.createDiv({cls:'rssd-works-list'});
  this.foot=el.createDiv({cls:'rssd-works-foot'});this.progress=this.foot.createDiv({cls:'rssd-works-progress'});this.footBody=this.foot.createDiv({cls:'rssd-works-foot-body'});
  const later=()=>{window.clearTimeout(this.timer);this.timer=window.setTimeout(()=>this.render(),300);};
  this.registerEvent(this.app.metadataCache.on('changed',file=>{this.states.delete(file.path);later();}));
  this.registerEvent(this.app.vault.on('modify',file=>{this.states.delete(file.path);this.topicEdits.delete(file.path);later();}));
  for(const event of ['create','delete','rename'])this.registerEvent(this.app.vault.on(event,later));
  this.registerEvent(this.app.workspace.on('file-open',()=>this.mark()));
  // The tab buttons on the open work's card follow the tab in front.
  this.registerEvent(this.app.workspace.on('active-leaf-change',()=>this.mark()));
  this.registerInterval(window.setInterval(()=>this.renderFoot(),60000));
  // Placed again when the layout changes, as the sidebar's top row may be rebuilt.
  for(const event of ['active-leaf-change','layout-change'])this.registerEvent(this.app.workspace.on(event,()=>this.placeHeadbar()));
  this.app.workspace.onLayoutReady(()=>this.render());
 }
 async onClose(){window.clearTimeout(this.timer);this.spaceDismiss?.();this.spaceDismiss=null;this.panel?.close();this.headbar?.remove();}
 /** Every work in the vault, each edition on its own. */
 works(){
  const items=[];
  for(const file of this.app.vault.getMarkdownFiles()){
   if(!this.plugin.isWork(file))continue;
   const p=this.app.metadataCache.getFileCache(file)?.frontmatter;if(!p?.['rssd-id'])continue;
   // In a vault of several spaces a section is named with its space, since two sites can use the same section ID.
   const space=this.plugin.spaceOf(file),sectionId=String(p['rssd-section']||'');
   items.push({file,space,sectionId,id:String(p['rssd-id']),locale:String(p['rssd-locale']||'zh-CN'),title:String(p.title||file.basename),summary:String(p.summary||''),date:fieldText(p.date),
    cardVariants:Object.keys(CARD_VARIANTS).filter(id=>this.plugin.hasCardVariant(file,id)),
    section:this.plugin.multiSpace()?space+'/'+sectionId:sectionId,type:this.plugin.workType(file),
    publication:publicationOf(this.plugin.settings.publicationState?.[space],{workId:baselineBucket(this.plugin.settings,space,String(p['rssd-locale']||'zh-CN'))?.[String(p['rssd-id'])]?.workId,locale:String(p['rssd-locale']||'zh-CN'),title:String(p.title||'')}),author:String(p.author??''),category:String(p.category??''),
    version:p['rssd-version'],publishedVersion:p['rssd-published-version'],annotation:this.plugin.annotationOf(file),
    postTags:editionTags(this.plugin.settings.externalPostState,this.plugin.settings.externalPostQueue,{space,workId:baselineBucket(this.plugin.settings,space,String(p['rssd-locale']||'zh-CN'))?.[String(p['rssd-id'])]?.workId,locale:String(p['rssd-locale']||'zh-CN')}),
    media:(this.app.metadataCache.getFileCache(file)?.embeds||[]).map(embed=>mediaName(embed.link)).filter(Boolean)});
  }
  // Topics share the list, so one filter (the 阶段 facet) shows ideas, drafts and published works together.
  if(this.plugin.topicPool?.enabled())for(const {file,space,path} of this.plugin.topicPool.files()){
   const p=this.app.metadataCache.getFileCache(file)?.frontmatter||{},topicSpace=space||String(p['rssd-space']||''),sectionId=String(p['rssd-section']||'');
   const state=String(p['rssd-state']||(p['rssd-demand']?'':'new'));
   if(['completed','cancelled'].includes(state))continue;
   items.push({kind:'topic',file,path,space:topicSpace,sectionId,section:this.plugin.multiSpace()?topicSpace+'/'+sectionId:sectionId,sectionName:file.parent?.name||'',
    id:String(p['rssd-demand']||file.path),locale:'zh-CN',title:String(p.title||file.basename),summary:'',date:String(p.due||p['rssd-updated']||'').slice(0,10),
    topicState:state,priority:Number(p.priority)||0,topicType:String(p.type||''),due:String(p.due||''),updated:String(p['rssd-updated']||''),claimedBy:String(p['rssd-claimed-by']||''),
    media:[],cardVariants:[],author:'x',category:'x'});
  }
  return items;
 }
 /** Whether a note matches its last sync, from the note and its stored baseline; nothing is sent anywhere. */
 async stateOf(work){
  const file=work.file,key=file.path+':'+file.stat.mtime,cached=this.states.get(file.path);
  if(cached?.key===key)return cached.state;
  let state='synced';
  try{
   const base=baselineBucket(this.plugin.settings,work.space,work.locale)?.[work.id];
   if(this.plugin.autoSync?.blocked?.has(file.path))state='conflict';
   else if(!base)state='unlinked';
   else if(base.pending)state='saving';
   else{
    const note=noteToWork(await this.app.vault.cachedRead(file),parseYaml);
    if(note&&await syncFingerprint(note.data,localMediaPaths(note.media))!==base.fingerprint)state='edited';
   }
  }catch{state='synced';}
  this.states.set(file.path,{key,state});return state;
 }
 /** What the body holds (length, references, the site's brand line), read once per version of the note.
  * Returns whether it changed. */
 async measure(work){
  const file=work.file,key=file.path+':'+file.stat.mtime;
  if(this.facts.get(file.path)?.key===key)return false;
  let facts=null;try{facts=noteFacts(await this.app.vault.cachedRead(file),{origin:wechatSite(work.space)?.origin});}catch{}
  this.facts.set(file.path,{key,...facts});return true;
 }
 /** For each edition, whether the Center has the same work in the other language; known after an Update. */
 editionIndex(){
  const all=this.plugin.settings.documents||{},present=new Map();
  if(!Object.keys(all).length)return null;
  const of=space=>{if(!present.has(space)){const documents=all[space]||{};present.set(space,Object.fromEntries(Object.entries(documents).map(([locale,ids])=>[locale,new Set(Object.values(ids||{}))])));}return present.get(space);};
  return {document:work=>all[work.space]?.[work.locale]?.[work.id],has:(locale,document,work)=>!!document&&!!of(work.space)[locale]?.has(document)};
 }
 writerKey(work){return work.space+':'+work.locale+':'+work.id+':'+work.version;}
 /** The writer as {agent, model, machine}, null when the Center has no record, undefined while not yet read. */
 writerFor(work){const key=this.writerKey(work);return Object.hasOwn(this.writers,key)?this.writers[key]:undefined;}
 /** Read who wrote each work from the Center's private writing record, one work at a time, the ones on screen
  * first. Read only; a lost connection stops the pass and the next drawing resumes it. */
 async fillWriters(works){
  if(this.fetchingWriters||!this.wantsWriters()||!this.plugin.syncSpaces().length)return;
  let client;try{client=this.plugin.client();}catch{return;}
  if(typeof client.privateNotes!=='function')return;
  this.fetchingWriters=true;this.writersStopped=false;let added=0,stopped=false;
  // Four reads at a time: each is a separate request, and one at a time takes minutes for a whole space.
  // A writer kept without a machine is asked again once per session: the Center may have learnt to name it since.
  const queue=[...new Set(works)].filter(work=>{const version=Number(work.version),known=this.writerFor(work);return Number.isSafeInteger(version)&&version>=1&&(known===undefined||known&&!known.machine&&!this.machineAsked.has(this.writerKey(work)));});
  const read=async work=>{
   let writer=null;
   this.machineAsked.add(this.writerKey(work));
   try{const notes=await client.privateNotes(work.space,work.id,Number(work.version)),found=writerOf(notes?.privateEditorial),machine=typeof notes?.firstMachine?.name==='string'?notes.firstMachine.name:'';
    // The open checks themselves, so the card can show them on hover.
    const checks=hasOpenChecks(notes?.privateEditorial)?String(notes.privateEditorial.internalNotes.verification).trim().slice(0,600):'';
    writer=found||machine||checks?{agent:found?.agent||'',model:found?.model||'',machine,checks}:null;}
   catch(error){if(error?.status!==404){stopped=true;return;}}
   this.writers[this.writerKey(work)]=writer;added++;this.refreshItem(work.file.path);
   if(added%25===0)this.saveWriters();
  };
  try{
   const lane=async()=>{while(queue.length&&!stopped&&this.wantsWriters())await read(queue.shift());};
   await Promise.all([lane(),lane(),lane(),lane()]);
  }finally{this.fetchingWriters=false;this.writersStopped=stopped;if(added)this.saveWriters();}
  // Writer filters and the panel's counts depend on the writers read in this pass.
  if(added&&(this.filtersByWriter()||this.panel))this.render();else this.panel?.draw();
 }
 filtersByWriter(){const f=this.filterState;return f.agents.length+f.models.length+f.machines.length>0;}
 /** Writers show on cards and count in the filter panel; a plain list with no writer filter has no use for them. */
 wantsWriters(){return this.layout==='cards'||!!this.panel||this.filtersByWriter();}
 /** What the panel says under the writer groups while their counts are incomplete, or nothing. */
 writerNote(){
  const n=this.unreadWriters;
  if(this.fetchingWriters)return '正在从 Center 读取写作者'+(n?'，还差 '+n+' 篇':'')+'，数字还会变。';
  if(!n)return '';
  return this.writersStopped?'连不上 Center，还有 '+n+' 篇没读到写作者；下次刷新列表时接着读。':'还有 '+n+' 篇没读到写作者。';
 }
 groupOpen(id,fallback=false){return typeof this.groups[id]==='boolean'?this.groups[id]:fallback;}
 setGroupOpen(id,open){this.groups[id]=!!open;try{this.app.saveLocalStorage?.(FILTER_GROUPS_KEY,this.groups);}catch{}}
 saveFilters(list){this.savedFilters=list.map(item=>({name:item.name,filter:normalizeFilter(item.filter)}));try{this.app.saveLocalStorage?.(FILTER_SAVED_KEY,this.savedFilters);}catch{}}
 setSort(id){this.sort=Object.hasOwn(SORTS,id)?id:'newest';this.limit=WORKS_PAGE;try{this.app.saveLocalStorage?.(SORT_KEY,this.sort);}catch{}this.render();}
 saveWriters(){try{this.app.saveLocalStorage?.(WRITERS_KEY,this.writers);}catch{}}
 /** Section names by the key works carry: the section ID, or space/section in a vault of several spaces. */
 sectionNames(){
  const plugin=this.plugin,multi=plugin.multiSpace(),names=new Map();
  for(const space of multi?plugin.syncSpaces():[plugin.settings.workspaceId]){
   const site=wechatSite(space);
   for(const [index,section] of (SITE_SECTIONS[site?.id]||[]).entries())names.set(multi?space+'/'+section.id:section.id,{name:section.name,order:index,space,id:section.id});
  }
  return names;
 }
 spaceName(space){return wechatSite(space)?.name||space||'';}
 render(){
  if(!this.list)return;
  try{this.draw();}catch(error){console.error('RSSD works',error);this.list.empty();this.list.createDiv({cls:'rssd-works-empty',text:'Could not list the works: '+(error?.message||error)});}
 }
 draw(){
  const every=this.works(),english=every.some(work=>work.locale==='en');let f=this.filterState;
  if(f.locale==='en'&&!english)f.locale='zh-CN';
  // A stage kept from a vault with topics lists nothing in one without.
  if(f.stages.includes('topic')&&!this.plugin.topicPool?.enabled())f=this.filterState=normalizeFilter({...f,stages:f.stages.filter(id=>id!=='topic')});
  this.localeButton.toggle(english);this.localeButton.setText(f.locale==='en'?'EN':'中');this.localeButton.setAttribute('aria-label',f.locale==='en'?'正在列出英文作品，点一下换成中文':'正在列出中文作品，点一下换成英文');
  const context=work=>({state:this.states.get(work.file.path)?.state,writer:this.writerFor(work)});
  // A named date range means its dates as of now.
  const dated=withDates(f);
  this.names=this.sectionNames();this.counts=facetCounts(every,dated,context,this.query);
  const inLanguage=every.filter(work=>(work.locale==='en'?'en':'zh-CN')===f.locale);
  this.unreadWriters=inLanguage.filter(work=>work.kind!=='topic'&&Number.isSafeInteger(Number(work.version))&&Number(work.version)>=1&&this.writerFor(work)===undefined).length;
  // One list in the chosen order (newest first by the work's own date unless changed); the section is a label on each work.
  const shown=this.matched=sorted(inLanguage.filter(work=>matches(work,dated,{...context(work),query:this.query})),this.sort);
  this.contentEl.toggleClass('is-english',f.locale==='en');this.pairs=this.editionIndex();
  this.markFilter();this.drawSpaces();this.panel?.draw();
  this.list.empty();this.list.toggleClass('is-cards',this.layout==='cards');this.shown.clear();
  const none=this.plugin.multiSpace()&&!this.plugin.syncSpaces().length?'No spaces in this vault yet. Tick the spaces to keep under Settings → RSSD.':'No works yet. Use Update to get them from the Center.';
  if(!shown.length)this.list.createDiv({cls:'rssd-works-empty',text:inLanguage.length?'No works match.':none});
  for(const work of shown.slice(0,this.limit))this.item(this.list,work);
  if(shown.length>this.limit){const rest=shown.length-this.limit,more=this.list.createDiv({cls:'rssd-works-more',text:'Show '+Math.min(WORKS_PAGE,rest)+' more of '+rest});more.addEventListener('click',()=>{this.limit+=WORKS_PAGE;this.render();});}
  // Save takes the edited works of the language on screen, whatever else is filtered.
  this.edited=inLanguage.filter(work=>work.kind!=='topic'&&this.states.get(work.file.path)?.state==='edited').map(work=>work.file);
  const works=list=>list.filter(work=>work.kind!=='topic');
  this.mark();this.renderFoot();void this.fillStates(works(every));void this.fillWriters(works([...this.shown.values(),...inLanguage]));void this.fillTopicEdits([...this.shown.values()].filter(work=>work.kind==='topic'));
 }
 /**
  * The space switcher: a button naming the space the list is in, with the site's icon, which opens the other
  * spaces in place, each with its icon and how many works it would list, and "all sites" last. One space or all
  * of them: the list is in a space the way a page is in a site, so this is not a facet of the filter panel.
  */
 drawSpaces(){
  const host=this.spaceHost;if(!host)return;
  const f=this.filterState,counts=this.counts?.spaces||new Map(),ids=[...new Set([...this.plugin.syncSpaces(),...counts.keys(),...f.spaces])].filter(Boolean);
  this.spaceDismiss?.();this.spaceDismiss=null;
  host.empty();host.toggle(ids.length>1||f.spaces.length>0);if(ids.length<2&&!f.spaces.length)return;
  const choice=spaceChoice(f),total=ids.reduce((sum,id)=>sum+(counts.get(id)||0),0),open=!!this.spacesOpen;
  const icon=(el,id)=>{
   const holder=el.createSpan({cls:'rssd-space-icon'}),src=id&&(SITE_ICONS[id]||(wechatSite(id)?.id==='scholay-today'?SCHOLAY_MARK:''));
   if(!id){holder.addClass('is-all');setIcon(holder,'layout-grid');}
   else if(src){const img=holder.createEl('img');img.src=src;img.alt='';}
   else{holder.addClass('is-letter');holder.setText([...this.spaceName(id)][0]||'?');}
  };
  const host_=id=>{try{return new URL(wechatSite(id)?.origin||'').host;}catch{return '';}};
  const pick=space=>{this.spacesOpen=false;this.setFilter(withSpace(this.filterState,space));};
  const head=host.createEl('button',{cls:'rssd-space-head'+(open?' is-open':''),attr:{'aria-expanded':String(open),'aria-label':'切换站点'}});
  icon(head,choice||'');
  const names=head.createSpan({cls:'rssd-space-names'});
  names.createSpan({cls:'rssd-space-name',text:choice?this.spaceName(choice):choice===''?'全部站点':f.spaces.length+' 个站点'});
  names.createSpan({cls:'rssd-space-sub',text:choice?[host_(choice),(counts.get(choice)||0)+' 篇'].filter(Boolean).join(' · '):choice===''?ids.length+' 个站点 · '+total+' 篇':f.spaces.map(id=>this.spaceName(id)).join('、')});
  setIcon(head.createSpan({cls:'rssd-space-switch'}),open?'chevron-up':'chevrons-up-down');
  head.addEventListener('click',()=>{this.spacesOpen=!open;this.drawSpaces();if(!open)this.spaceHost.querySelector('.rssd-space-row')?.focus();else this.spaceHost.querySelector('.rssd-space-head')?.focus();});
  if(!open)return;
  // The list floats over the search bar and the works, as a menu does: opening it moves nothing below it.
  const list=host.createDiv({cls:'rssd-space-list',attr:{role:'listbox','aria-label':'站点'}});
  const room=this.contentEl.getBoundingClientRect().bottom-head.getBoundingClientRect().bottom-12;
  if(room>0)list.style.maxHeight=Math.max(120,Math.min(420,room))+'px';
  const doc=host.ownerDocument,away=event=>{if(host.contains(event.target))return;this.spacesOpen=false;this.drawSpaces();};
  doc.addEventListener('pointerdown',away,true);this.spaceDismiss=()=>doc.removeEventListener('pointerdown',away,true);
  list.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();this.spacesOpen=false;this.drawSpaces();this.spaceHost.querySelector('.rssd-space-head')?.focus();}});
  const row=(id,name,count)=>{
   const b=list.createEl('button',{cls:'rssd-space-row'+(id?'':' is-all'),attr:{role:'option'}});icon(b,id);
   b.createSpan({cls:'rssd-space-row-name',text:name});b.createSpan({cls:'rssd-space-row-count',text:String(count)});
   b.addEventListener('click',()=>pick(id));
  };
  for(const id of ids)if(id!==choice)row(id,this.spaceName(id),counts.get(id)||0);
  if(choice!=='')row('','全部站点',total);
 }
 /** A section's name; a section the site catalog does not name shows its own ID, never the space prefix. */
 sectionName(id){return this.names?.get(id)?.name||String(id||'').split('/').pop()||'';}
 /** Apply a new filter, keep it on this device, and list from the top again. */
 setFilter(next){
  this.filterState=withinSpaces(normalizeFilter(next),id=>this.names?.get(id)?.space||(this.plugin.multiSpace()?String(id).split('/')[0]:''),this.filterState);this.limit=WORKS_PAGE;
  try{this.app.saveLocalStorage?.(FILTER_KEY,this.filterState);}catch{}
  this.render();
 }
 togglePanel(){
  if(this.panel){this.panel.close();return;}
  this.panel=new WorksFilterPanel(this,this.filterButton,this.panelHost);this.filterButton.setAttribute('aria-expanded','true');
  // Drawing fills the panel, and starts reading the writers its counts need.
  this.render();
 }
 /** The filter button's badge and tooltip, and one removable chip per filter in force under the search box. */
 markFilter(){
  if(!this.filterButton)return;
  const f=this.filterState,n=narrowedWithin(f);
  this.filterButton.toggleClass('is-active',n>0);this.filterBadge.setText(n?String(n):'');this.filterBadge.toggle(n>0);
  this.filterButton.setAttribute('aria-label',n?'筛选：列出 '+(this.counts?.dates??'')+' 篇':'筛选作品');
  this.active.empty();
  const postTags=this.plugin.allPostTags(),chips=activeChips(f,{sectionName:id=>this.sectionName(id),spaceName:id=>this.spaceName(id),tagName:id=>tagName(postTags[id])}).filter(chip=>chip.facet!=='spaces');
  for(const chip of chips){
   const tag=this.active.createEl('button',{cls:'rssd-works-tag'});tag.createSpan({text:chip.text});setIcon(tag.createSpan({cls:'rssd-works-tag-x'}),'x');
   tag.setAttribute('aria-label','去掉这项筛选');tag.addEventListener('click',()=>this.setFilter(withoutChip(this.filterState,chip)));
  }
  if(chips.length>1){const clear=this.active.createEl('button',{cls:'rssd-works-clear',text:'全部清除'});clear.addEventListener('click',()=>this.setFilter(clearedWithin(this.filterState)));}
  this.drawTagStrip();
 }
 item(group,work){this.shown.set(work.file.path,work);if(work.kind==='topic')return this.topicCard(group,work);return this.layout==='cards'?this.card(group,work):this.row(group,work);}
 /** A topic still to be written: a dashed card, a light bulb in the topic's state colour, priority, type, due or update. */
 topicCard(group,topic){
  const compact=this.layout!=='cards',card=group.createDiv({cls:(compact?'rssd-works-row':'rssd-works-card')+' rssd-works-topic'});card.dataset.path=topic.file.path;
  const [tone,label]={queued:['site','选题 · 待认领'],claimed:['success','选题 · 写作中'],blocked:['danger','选题 · 受阻'],new:['warning','新选题，还没存到 Center']}[topic.topicState]||['plain','选题'];
  const title=(compact?card:card.createDiv({cls:'rssd-works-card-body'}).createDiv({cls:'rssd-works-card-title'}));
  const sectionName=this.sectionName(topic.section)||topic.sectionName;
  if(sectionName){const tag=title.createSpan({cls:'rssd-works-section',text:sectionName}),accent=this.plugin.sectionAccentOf(topic.sectionId,topic.space);if(accent)tag.style.setProperty('--rssd-section',accent);tag.setAttribute('aria-label',(this.plugin.multiSpace()?this.spaceName(topic.space)+' · ':'')+sectionName);}
  if(compact){const bulb=title.createSpan({cls:'rssd-works-fact rssd-works-status is-'+tone});setIcon(bulb,'lightbulb');bulb.setAttribute('aria-label',label);title.createSpan({cls:'rssd-works-title',text:topic.title});card.addEventListener('click',()=>void this.app.workspace.getLeaf(false).openFile(topic.file));return card;}
  title.appendText(topic.title);
  const row=card.createDiv({cls:'rssd-works-facts'});
  const mark=(icon,text,aria,markTone='')=>{const el=row.createSpan({cls:'rssd-works-fact'+(markTone?' rssd-works-status is-'+markTone:'')});setIcon(el.createSpan({cls:'rssd-works-fact-icon'}),icon);if(text)el.createSpan({text});el.setAttribute('aria-label',aria);};
  mark('lightbulb','',label,tone);
  mark('flag',String(topic.priority),'优先级 '+topic.priority);
  if(topic.topicType)mark(topic.topicType==='note'?'notebook-pen':'file-text','',topic.topicType==='note'?'写成笔记':'写成文章');
  if(topic.due){const days=(Date.parse(topic.due)-Date.now())/86400000;mark('calendar-clock',topic.due.slice(5,10),'截止 '+topic.due.slice(0,10),days<3?'warning':'');}
  else if(topic.updated)mark('clock',topic.updated.slice(5,10),'更新于 '+topic.updated.slice(0,10));
  if(this.topicEdits.get(topic.file.path))mark('pencil','','本地改过，还没存到 Center','warning');
  if(topic.topicState==='claimed'){const line=card.createDiv({cls:'rssd-works-writer'});setIcon(line.createSpan({cls:'rssd-works-fact-icon'}),'laptop');line.createSpan({text:'已被设备认领，正在写'});}
  card.addEventListener('click',()=>void this.app.workspace.getLeaf(false).openFile(topic.file));
  return card;
 }
 /** Which topic notes have edits the Center does not have, a few at a time; a card is redrawn when it is known. */
 async fillTopicEdits(topics){
  if(this.fillingTopics||!topics.length)return;this.fillingTopics=true;
  try{for(const topic of topics){if(this.topicEdits.has(topic.file.path))continue;const value=await this.plugin.topicPool.edited(topic);this.topicEdits.set(topic.file.path,value);if(value)this.refreshItem(topic.file.path);}}
  finally{this.fillingTopics=false;}
 }
 /** Draw one work again in place, after its state or length became known. */
 refreshItem(path){
  const old=this.list?.querySelector(`[data-path="${CSS.escape(path)}"]`),work=this.shown.get(path);
  if(!old||!work)return;
  const fresh=this.item(old.parentElement,work);old.replaceWith(fresh);
  if(old.classList.contains('is-active'))this.mark();
 }
 card(group,work){
  const card=group.createDiv({cls:'rssd-works-card'});card.dataset.path=work.file.path;
  const state=this.states.get(work.file.path)?.state,facts=this.facts.get(work.file.path),writer=this.writerFor(work);
  const body=card.createDiv({cls:'rssd-works-card-body'});
  // The section's label leads the title, in the section's colour; in a vault of several sites, hover names the site.
  const title=body.createDiv({cls:'rssd-works-card-title'}),sectionName=this.sectionName(work.section);
  if(sectionName){const tag=title.createSpan({cls:'rssd-works-section',text:sectionName}),accent=this.plugin.sectionAccentOf(work.sectionId,work.space);if(accent)tag.style.setProperty('--rssd-section',accent);tag.setAttribute('aria-label',this.plugin.multiSpace()?this.spaceName(work.space)+' · '+sectionName:'栏目');}
  if(work.type==='note'){const note=title.createSpan({cls:'rssd-works-type'});setIcon(note,'notebook-pen');note.setAttribute('aria-label','笔记');}
  title.appendText(work.title);
  // One row of icons: where the work stands, what it is made of, then what still needs doing. Nothing is shown
  // for a count of zero; hovering any icon says what it means.
  const row=card.createDiv({cls:'rssd-works-facts'});
  const mark=(icon,text,label,tone='')=>{const el=row.createSpan({cls:'rssd-works-fact'+(tone?' rssd-works-status is-'+tone:'')});setIcon(el.createSpan({cls:'rssd-works-fact-icon'}),icon);if(text)el.createSpan({text});el.setAttribute('aria-label',label);return el;};
  const status=cardStatus({state,publication:work.publication,version:work.version,publishedVersion:work.publishedVersion});
  mark(status.icon,'',status.title,status.tone);
  if(work.date)mark('calendar',shortDate(work.date),work.date);
  if(facts?.length)mark('type',lengthText(facts.length,work.locale).replace(/\s*(字|words)$/,''),lengthText(facts.length,work.locale));
  if(work.media.length)mark('image',String(work.media.length),work.media.length+' 张图片');
  if(facts?.references)mark('quote',String(facts.references),facts.references+' 条参考文献');
  const other=work.locale==='en'?'zh-CN':'en',doc=this.pairs?.document(work);
  if(doc&&this.pairs.has(other,doc,work))mark('languages',other==='en'?'EN':'中',other==='en'?'有英文版':'有中文版');
  for(const item of cardAttention({...work,checks:writer?.checks}))mark(item.icon,'',item.title,item.tone);
  // External-post tags in a row of their own, where they are read, put on and taken off without leaving the list.
  // A tag is also the way to list the works that carry it: a click turns that filter on or off.
  const chips=tagChips(work.postTags,this.plugin.postTagsById(work.space),Number(work.version)||0),canTag=!Platform.isMobile&&!!this.plugin.postTarget(work.file);
  if(chips.length||canTag){
   // A work with no tag has no row for them: the way to add one sits at the end of the facts row.
   const editing=this.tagging===work.file.path,tags=chips.length?card.createDiv({cls:'rssd-works-tags'}):row;
   for(const item of chips){
    const on=this.filterState.postTags.includes(item.tagId),chip=tags.createEl('button',{cls:'rssd-works-tagged'+(item.tone?' is-'+item.tone:'')+(work.postTags[item.tagId]?.pending?' is-pending':'')+(on?' is-filtering':''),attr:{type:'button','aria-label':item.title+(on?'。点一下取消按它筛选':'。点一下只看挂着它的作品')}});
    drawTagIcon(chip.createSpan({cls:'rssd-works-fact-icon'}),item.icon);chip.createSpan({text:item.text});paintTag(chip,item.color);
    chip.addEventListener('click',event=>{event.stopPropagation();this.setFilter(toggled(this.filterState,'postTags',item.tagId));});
   }
   if(canTag){
    const add=tags.createEl('button',{cls:'rssd-works-tag-add'+(chips.length?'':' is-lone')+(editing?' is-active':''),attr:{type:'button','aria-label':chips.length?'改外发标记':'挂外发标记','aria-expanded':String(editing)}});
    setIcon(add.createSpan({cls:'rssd-works-fact-icon'}),chips.length?'plus':'tag');
    add.addEventListener('click',event=>{event.stopPropagation();this.tagging=editing?null:work.file.path;this.tagStyling=null;this.render();});
    if(editing)this.tagEditor(card,work);
   }
  }
  // Who wrote it, on which machine: always shown, so a missing record is visible too.
  const label=writerLabel(writer),line=card.createDiv({cls:'rssd-works-writer'+(label?'':' is-missing')});
  setIcon(line.createSpan({cls:'rssd-works-fact-icon'}),'bot');line.createSpan({text:writer===undefined?'…':label||'未记录'});
  line.setAttribute('aria-label',writer===undefined?'正在读取写作记录':label?'智能体与模型：'+label:'Center 没有这篇的写作记录');
  if(writer?.machine){const machine=line.createSpan({cls:'rssd-works-machine'});setIcon(machine.createSpan({cls:'rssd-works-fact-icon'}),'laptop');machine.createSpan({text:writer.machine});machine.setAttribute('aria-label','第一次保存它的设备：'+writer.machine);}
  card.addEventListener('click',()=>void this.openWork(work.file));
  card.addEventListener('contextmenu',event=>this.workMenu(event,work));
  return card;
 }
 /**
  * On the open work's card: one icon per RSSD tab (article, cards, outline, details) to switch the editor to it,
  * the one in front highlighted, and Save when the work has edits.
  */
 actions(card,work){
  // Small icons at the right end of the writer line: no row of their own.
  const line=card.querySelector('.rssd-works-writer')||card,bar=line.createSpan({cls:'rssd-works-actions'}),front=this.app.workspace.getMostRecentLeaf?.(this.app.workspace.rootSplit)?.view?.getViewType?.();
  for(const [type,id] of SIDEBAR_VIEWS){
   const target=PREVIEW_TARGETS.find(item=>item.id===id),button=bar.createEl('button',{cls:'rssd-works-action clickable-icon'+(front===type?' is-active':'')});
   setIcon(button,target.icon);button.setAttribute('aria-label',{article:'文章',cards:'卡片',outline:'大纲',details:'详情'}[id]||target.label);
   button.addEventListener('click',event=>{event.stopPropagation();void this.plugin.openView(type).then(()=>this.mark());});
  }
  if(this.states.get(work.file.path)?.state==='edited'&&!Platform.isMobile){
   const save=bar.createEl('button',{cls:'rssd-works-action clickable-icon mod-cta'});setIcon(save,'upload');
   save.setAttribute('aria-label','保存到 Center（私有草稿，不会发布）');
   save.addEventListener('click',async event=>{event.stopPropagation();await this.plugin.save(work.file);this.states.delete(work.file.path);this.render();});
  }
 }
 row(group,work){
  const row=group.createDiv({cls:'rssd-works-row'});row.dataset.path=work.file.path;
  const state=this.states.get(work.file.path)?.state;
  const dot=row.createSpan({cls:'rssd-works-dot'+(state?' is-'+state:'')});if(state)dot.setAttribute('aria-label',WORK_STATES[state]);
  row.createSpan({cls:'rssd-works-date',text:work.date.slice(5)});
  const sectionName=this.sectionName(work.section);
  if(sectionName){const tag=row.createSpan({cls:'rssd-works-section',text:sectionName}),accent=this.plugin.sectionAccentOf(work.sectionId,work.space);if(accent)tag.style.setProperty('--rssd-section',accent);}
  if(work.type==='note')row.createSpan({cls:'rssd-works-type',text:'笔记',attr:{'aria-label':'Note'}});
  row.createSpan({cls:'rssd-works-title',text:work.title});
  row.setAttribute('aria-label',[work.title,work.date,WORK_STATES[state]].filter(Boolean).join(' · '));
  row.addEventListener('click',()=>void this.openWork(work.file));
  row.addEventListener('contextmenu',event=>this.workMenu(event,work));
  return row;
 }
 // Not named open(): that is Obsidian's own method for starting a view, and replacing it stops the view from ever opening.
 async openWork(file){await this.plugin.openWorkFile(file);this.mark();}
 /**
  * The menu of a work in the list, for its external-post tags without opening the work: swap a tag it carries for
  * another of the same group, tick or untick any tag, open the picker (for a link or a new tag), or tag every work
  * listed. Not on mobile, where the plug-in is read-only.
  */
 workMenu(event,work){
  if(Platform.isMobile)return;
  event.preventDefault();
  const plugin=this.plugin,file=work.file,menu=new Menu(),target=plugin.postTarget(file);
  if(target){
   const now=plugin.tagsOfFile(file),byId=plugin.postTagsById(target.workspaceId),carried=Object.keys(now);
   const apply=async chosen=>{try{if(await plugin.setPostTags(file,chosen))new Notice('外发标记已更新：'+work.title,4000);}catch(error){new Notice('没有保存：'+(error?.message||error),8000);}};
   const swaps=tagSwaps(now,byId);
   // Few enough to read at a glance; otherwise ticking below does the same in two steps.
   if(swaps.length&&swaps.length<=6){
    menu.addItem(item=>item.setTitle('换标记').setIsLabel(true));
    for(const {from,to} of swaps)menu.addItem(item=>item.setTitle('“'+from.text+'”换成“'+to.text+'”').setIcon(tagMenuIcon(to)).onClick(()=>void apply([...carried.filter(id=>id!==from.id),to.id])));
    menu.addSeparator();
   }
   for(const group of postTagGroups(Object.values(byId).filter(tag=>!tag.retiredAt||now[tag.id]),{all:true})){
    menu.addItem(item=>item.setTitle(group.retired?'已停用':group.group||'未分组').setIsLabel(true));
    for(const tag of group.tags)menu.addItem(item=>item.setTitle(tag.text).setChecked(!!now[tag.id]).onClick(()=>void apply(now[tag.id]?carried.filter(id=>id!==tag.id):[...carried,tag.id])));
   }
   menu.addSeparator();
  }
  menu.addItem(item=>item.setTitle('外发标记（加链接、新建标记）…').setIcon('tags').onClick(()=>plugin.tagWork(file)));
  const listed=this.listedWorks().length;
  if(listed>1)menu.addItem(item=>item.setTitle('给列出的 '+listed+' 篇批量挂标记…').setIcon('list-checks').onClick(()=>this.tagListed()));
  menu.showAtMouseEvent(event);
 }
 /** The works the list shows now (every page of it), without the topics: what a change to several works applies to. */
 /**
  * The tags of one work, edited on its card: every tag in use as a toggle that takes effect at once, and a field
  * that makes a new tag and puts it on. A post link or a platform for a new tag is in the full picker.
  */
 tagEditor(card,work){
  const plugin=this.plugin,file=work.file,target=plugin.postTarget(file);if(!target)return;
  const box=card.createDiv({cls:'rssd-works-tag-editor'});
  for(const type of ['click','contextmenu','keydown'])box.addEventListener(type,event=>event.stopPropagation());
  const now=plugin.tagsOfFile(file),byId=plugin.postTagsById(target.workspaceId),carried=Object.keys(now);
  const apply=async chosen=>{try{await plugin.setPostTags(file,chosen);}catch(error){new Notice('没有保存：'+(error?.message||error),8000);}this.render();};
  const groups=postTagGroups(Object.values(byId).filter(tag=>!tag.retiredAt||now[tag.id]),{all:true});
  if(!groups.length)box.createDiv({cls:'rssd-works-tag-note',text:'标记清单还是空的，在下面新建第一个。'});
  // Styling: `this.tagStyling` is 'new' (the tag being made), 'pick' (waiting for a tag to be chosen) or a tag's ID.
  const styling=this.tagStyling||'',draft=this.tagDraft??={text:'',group:'',icon:'',color:''};
  const restyle=id=>{this.tagStyling=id;this.render();};
  for(const group of groups){
   const line=box.createDiv({cls:'rssd-works-tag-group'});
   line.createSpan({cls:'rssd-works-tag-group-name',text:group.retired?'已停用':group.group||'未分组'});
   for(const tag of group.tags){
    const on=!!now[tag.id],picked=styling===tag.id,button=line.createEl('button',{cls:'rssd-works-tag-toggle'+(on?' is-on':'')+(picked?' is-styling':''),attr:{type:'button','aria-pressed':String(on),'aria-label':tagName(tag)+(styling?'：点一下改它的图标和颜色':on?'：已挂上，点一下去掉':'：点一下挂上')}});
    drawTagIcon(button.createSpan({cls:'rssd-works-fact-icon'}),tagIcon(tag));button.createSpan({text:tag.text});if(on)setIcon(button.createSpan({cls:'rssd-works-fact-icon rssd-works-tag-check'}),'check');
    paintTag(button,tagColor(tag));
    button.addEventListener('click',()=>{if(styling&&styling!=='new')restyle(tag.id);else void apply(on?carried.filter(id=>id!==tag.id):[...carried,tag.id]);});
   }
  }
  if(styling==='pick')box.createDiv({cls:'rssd-works-tag-note',text:'点上面的一个标记，改它的图标和颜色。'});
  const form=box.createEl('form',{cls:'rssd-works-tag-new'});
  const look=form.createEl('button',{cls:'rssd-works-tag-look'+(styling==='new'?' is-active':''),attr:{type:'button','aria-label':'新标记的图标和颜色','aria-expanded':String(styling==='new')}});
  paintTag(drawTagIcon(look,draft.icon||'tag'),POST_TAG_COLORS[draft.color]?.hex||'');
  look.addEventListener('click',()=>restyle(styling==='new'?null:'new'));
  const text=form.createEl('input',{type:'text',attr:{placeholder:'新建标记，回车挂上',maxlength:'20','aria-label':'新标记的文字，最多 20 个字'}});
  const group=form.createEl('input',{type:'text',cls:'rssd-works-tag-new-group',attr:{placeholder:'组（选填）',maxlength:'20','aria-label':'新标记放进哪个组，选填',list:'rssd-works-tag-groups'}});
  // Kept while the editor is redrawn (choosing an icon redraws it).
  text.value=draft.text;group.value=draft.group;
  text.addEventListener('input',()=>{draft.text=text.value;});group.addEventListener('input',()=>{draft.group=group.value;});
  const known=form.createEl('datalist',{attr:{id:'rssd-works-tag-groups'}});for(const name of new Set(Object.values(byId).map(tag=>tag.group).filter(Boolean)))known.createEl('option',{value:name});
  const create=form.createEl('button',{text:'新建',attr:{type:'submit'}});
  form.addEventListener('submit',async event=>{
   event.preventDefault();const words=text.value.trim();if(!words)return;
   create.disabled=true;
   try{
    const tag=await plugin.createPostTag(target.workspaceId,{text:words,group:group.value.trim(),platform:'',icon:draft.icon,color:draft.color});
    this.tagDraft=null;if(styling==='new')this.tagStyling=null;
    await apply([...carried,tag.id]);
   }catch(error){new Notice('没有新建：'+(error?.message||error),8000);create.disabled=false;}
  });
  // The palette, for the new tag or for the tag picked above. A choice for a tag in the list is saved at once.
  const styled=styling==='new'?null:byId[styling];
  if(styling==='new'||styled){
   const own=styled?{icon:styled.icon,color:styled.color}:draft;
   const choose=async change=>{
    if(!styled){Object.assign(draft,change);this.render();return;}
    try{await plugin.stylePostTag(target.workspaceId,styled.id,change);}catch(error){new Notice('没有保存：'+(error?.message||error),8000);}
    this.render();
   };
   const palette=box.createDiv({cls:'rssd-tag-palette'});
   palette.createDiv({cls:'rssd-works-tag-note',text:(styled?'“'+styled.text+'”':'新标记')+'的图标和颜色'});
   const colors=palette.createDiv({cls:'rssd-tag-palette-colors',attr:{role:'radiogroup','aria-label':'颜色'}});
   const dot=(id,label,hex)=>{const b=colors.createEl('button',{cls:'rssd-tag-color'+(hex?'':' is-none')+((own.color||'')===id?' is-on':''),attr:{type:'button',role:'radio','aria-checked':String((own.color||'')===id),'aria-label':label}});if(hex)b.style.setProperty('--rssd-tag',hex);b.addEventListener('click',()=>void choose({color:id}));};
   dot('','不用颜色','');for(const [id,color] of Object.entries(POST_TAG_COLORS))dot(id,color.label,color.hex);
   const hex=POST_TAG_COLORS[own.color]?.hex||'';
   for(const run of iconChoices()){
    palette.createDiv({cls:'rssd-works-tag-group-name',text:run.title});
    const grid=palette.createDiv({cls:'rssd-tag-palette-icons',attr:{role:'radiogroup','aria-label':run.title}});
    for(const icon of run.icons){
     const b=grid.createEl('button',{cls:'rssd-tag-icon-choice'+(own.icon===icon.id?' is-on':''),attr:{type:'button',role:'radio','aria-checked':String(own.icon===icon.id),'aria-label':icon.label}});
     paintTag(drawTagIcon(b,icon.id),own.icon===icon.id?hex:'');
     // A second click on the chosen icon goes back to none (the platform's mark, or a plain tag).
     b.addEventListener('click',()=>void choose({icon:own.icon===icon.id?'':icon.id}));
    }
   }
  }
  const foot=box.createDiv({cls:'rssd-works-tag-foot'});
  foot.createSpan({text:'第 '+target.revision+' 版'});
  if(groups.length){const style=foot.createEl('button',{cls:'rssd-works-tag-link'+(styling&&styling!=='new'?' is-active':''),text:styling&&styling!=='new'?'改好了':'改图标、颜色',attr:{type:'button'}});style.addEventListener('click',()=>restyle(styling&&styling!=='new'?null:'pick'));}
  const more=foot.createEl('button',{cls:'rssd-works-tag-link',text:'加链接…',attr:{type:'button','aria-label':'加帖子链接、选平台：打开完整的标记窗口'}});more.addEventListener('click',()=>plugin.tagWork(file));
  const done=foot.createEl('button',{cls:'rssd-works-tag-link',text:'完成',attr:{type:'button'}});done.addEventListener('click',()=>{this.tagging=null;this.tagStyling=null;this.render();});
 }
 /**
  * One line under the search box: the tags the listed language's works carry, each with its count, and the works
  * that carry none. A click turns that filter on or off, so the tags are filtered by where they are shown.
  */
 drawTagStrip(){
  if(!this.active)return;
  if(!this.tagStrip){this.tagStrip=createDiv({cls:'rssd-works-tag-strip'});this.active.insertAdjacentElement?.('afterend',this.tagStrip);}
  const strip=this.tagStrip,f=this.filterState,tags=this.plugin.allPostTags(),count=id=>this.counts?.postTags?.get(id)||0;
  strip.empty();
  const ids=postTagGroups(Object.values(tags),{all:true}).flatMap(group=>group.tags.map(tag=>tag.id)).filter(id=>count(id)||f.postTags.includes(id));
  strip.toggle(ids.length>0);if(!ids.length)return;
  setIcon(strip.createSpan({cls:'rssd-works-tag-strip-label',attr:{'aria-label':'外发标记'}}),'tags');
  const chip=(id,text,icon,label,color='')=>{
   const on=f.postTags.includes(id),button=strip.createEl('button',{cls:'rssd-works-tagged'+(on?' is-filtering':''),attr:{type:'button','aria-pressed':String(on),'aria-label':label+(on?'。点一下取消筛选':'。点一下只看这些作品')}});
   if(icon)drawTagIcon(button.createSpan({cls:'rssd-works-fact-icon'}),icon);button.createSpan({text});button.createSpan({cls:'rssd-works-tag-count',text:String(count(id))});paintTag(button,color);
   button.addEventListener('click',()=>this.setFilter(toggled(this.filterState,'postTags',id)));
  };
  for(const id of ids)chip(id,tags[id]?.text||'已删除的标记',tagIcon(tags[id]),tagName(tags[id]),tagColor(tags[id]));
  chip(NOT_TAGGED,'未挂','','没有外发标记的作品');
 }
 listedWorks(){return (this.matched||[]).filter(work=>work.kind!=='topic');}
 tagListed(){
  if(Platform.isMobile)return;
  const works=this.listedWorks();if(!works.length){new Notice('现在没有列出作品。');return;}
  new TagBatchModal(this.app,this.plugin,works.map(work=>work.file),{narrowed:narrowedBy(this.filterState)>0||!!this.query.trim()}).open();
 }
 /** Highlight the work open in the editor. */
 mark(){
  const current=this.plugin.currentWork()?.path;
  for(const item of this.list?.querySelectorAll('[data-path]')||[]){
   const active=item.dataset.path===current;item.toggleClass('is-active',active);
   if(!item.classList.contains('rssd-works-card'))continue;
   const bar=item.querySelector('.rssd-works-actions'),work=this.shown.get(item.dataset.path);
   bar?.remove();if(active&&work)this.actions(item,work);
  }
 }
 /** Work out each work's state in the background, a few at a time, and show it as it arrives. */
 async fillStates(all){
  if(this.filling)return;this.filling=true;let changed=false;
  try{
   for(let i=0;i<all.length;i++){
    const work=all[i],before=this.states.get(work.file.path)?.state;
    const state=await this.stateOf(work);
    const measured=this.layout==='cards'&&await this.measure(work);
    if(state!==before)changed=true;
    if(state!==before||measured)this.refreshItem(work.file.path);
    if(i%40===39)await new Promise(resolve=>window.setTimeout(resolve,0));
   }
  }finally{this.filling=false;}
  // Counts depend on the states; refresh them once the pass is complete.
  if(changed)this.render();else this.panel?.draw();
 }
 /** Show a finished stage on its button for a moment ("Saved 12", "2 not saved", "Updated"), then the usual footer. */
 flashFoot(target,kind,text){
  window.clearTimeout(this.flashTimer);this.flash={target,kind,text};this.renderFoot();
  this.flashTimer=window.setTimeout(()=>{this.flash=null;this.renderFoot();},2600);
 }
 /**
  * Put Update and Save at the left of the sidebar's top row, whichever of its tabs is shown (the tab icons
  * themselves are hidden; the ribbon switches between Files, Search and Works).
  * Returns whether they are there; where the tab bar cannot be found (mobile, an unusual layout) the footer stays.
  */
 placeHeadbar(){
  if(Platform.isMobile)return false;
  const container=this.leaf.tabHeaderEl?.closest?.('.workspace-tab-header-container');if(!container)return false;
  if(!this.headbar||!container.contains(this.headbar)){
   this.headbar?.remove();
   this.headbar=createDiv({cls:'rssd-works-headbar'});this.headBody=this.headbar.createDiv({cls:'rssd-works-headbar-body'});this.headProgress=this.headbar.createDiv({cls:'rssd-works-progress'});
   container.prepend(this.headbar);
  }
  return true;
 }
 renderFoot(){
  if(!this.foot)return;
  // In the tab bar the buttons are icons, with the count as a badge; the footer keeps words.
  const compact=this.placeHeadbar();this.foot.toggle(!compact);
  const body=compact?this.headBody:this.footBody,bar=compact?this.headProgress:this.progress;body.empty();
  const at=this.plugin.settings.lastPullAt,fresh=at&&this.seenPullAt&&at!==this.seenPullAt;this.seenPullAt=at;
  const updated=at?'Updated '+agoText(at):'Not updated yet';
  if(!compact)body.createSpan({cls:'rssd-works-pulled'+(fresh?' is-fresh':''),text:updated});
  // The bar slides while updating and fills while saving.
  const saving=this.saving,share=saving?.total?saving.done/saving.total:0;
  // Across several spaces the bar fills by space; otherwise it slides.
  const pulling=this.plugin.pullProgress,spaceShare=pulling?.count>1?(pulling.index+0.5)/pulling.count:0;
  bar.toggleClass('is-active',!!(this.updating||pulling||saving));bar.toggleClass('is-sliding',!!(this.updating||pulling)&&!saving&&!spaceShare);
  bar.style.width=saving?Math.max(4,share*100)+'%':spaceShare?Math.max(4,spaceShare*100)+'%':this.updating||pulling?'':'0';
  const button=(cls,icon,text,state,badge='')=>{
   if(compact){
    const b=body.createEl('button',{cls:'clickable-icon rssd-works-headbutton '+cls+(state?' is-'+state:'')});setIcon(b,icon);
    if(badge!=='')b.createSpan({cls:'rssd-works-headbadge',text:String(badge)});return b;
   }
   const b=body.createEl('button',{cls:'rssd-works-pull '+cls+(state?' is-'+state:'')});if(icon&&!['refresh-cw','upload'].includes(icon))setIcon(b.createSpan({cls:'rssd-works-pull-icon'}),icon);b.createSpan({text});return b;
  };
  const flash=target=>this.flash?.target===target?this.flash:null,mark=kind=>kind==='done'?'check':'x';
  // Two directions, always both shown: Update brings the Center's versions down, Save sends edits up as
  // private drafts. Save is greyed out while there is nothing to save, and on mobile, which is read-only.
  // While updating, the button says which space and how many works so far; notes appear in the list as they arrive.
  const p=this.plugin.pullProgress,going=p?(p.space&&p.count>1?this.spaceName(p.space)+' '+(p.index+1)+'/'+p.count+' · ':'')+(p.checked||0)+' works':'';
  const done=flash('update'),update=this.updating||p?button('','loader-2',going?'Updating '+going:'Updating…','busy'):done?button('',mark(done.kind),done.text,done.kind):button('','refresh-cw','Update');
  update.setAttribute('aria-label',compact?(this.updating||p?'Updating…'+(going?' '+going:''):done?done.text:'Update: get the latest versions from the Center. '+updated):'Get the latest versions from the Center');
  update.disabled=!!saving||!!this.updating||!!this.plugin.pullProgress;
  update.addEventListener('click',async()=>{
   this.updating=true;this.renderFoot();let outcome='failed';
   try{outcome=await this.plugin.pull()||'done';}
   finally{this.updating=false;this.render();this.flashFoot('update',outcome==='done'?'done':'failed',outcome==='done'?'Updated':outcome==='incomplete'?'Incomplete':'Not updated');}
  });
  const edited=saving?[]:this.edited||[],mobile=Platform.isMobile,result=flash('save');
  const label=saving?(saving.total?'Saving '+saving.done+'/'+saving.total:'Saving…'):result?result.text:edited.length?'Save '+edited.length:'Save';
  const badge=saving?(saving.total?saving.done+'/'+saving.total:''):result?'':edited.length||'';
  const save=button('rssd-works-save'+(edited.length&&!mobile&&!result?(compact?' has-edits':' mod-cta'):''),saving?'loader-2':result?mark(result.kind):'upload',label,saving?'busy':result?.kind,badge);
  save.setAttribute('aria-label',saving?label:result?result.text:mobile?'Saving is not available on mobile':edited.length?'Save '+edited.length+(edited.length===1?' edited work':' edited works')+' to the Center as private drafts. Nothing is published.':'Nothing to save: no work on screen is edited');
  save.disabled=!!saving||!edited.length||mobile;
  save.addEventListener('click',async()=>{
   const files=[...edited];if(!files.length)return;
   this.saving={done:0,total:files.length};this.renderFoot();let outcome=null;
   try{outcome=await this.plugin.saveEdited(files,{onProgress:(done,total)=>{this.saving={done,total};this.renderFoot();}});}
   finally{
    this.saving=null;for(const file of files)this.states.delete(file.path);this.render();
    const failed=outcome?outcome.failed.length:files.length,saved=outcome?outcome.saved.length+outcome.unchanged.length:0;
    this.flashFoot('save',failed?'failed':'done',failed?failed+' not saved':'Saved '+saved);
   }
  });
 }

}

// One preview panel for every layout a work can be exported in. The top tabs are the views and the tabs under
// them are that view's styles. Views are named for what they produce, not for a platform: one view can serve
// several destinations. Each says how to build its result and what its button does with it.
// The header width, in px, below which an output's controls go back to being a row of the tab.
const HEADER_ROOM=Object.freeze({article:700,cards:860});
// The general article themes as the header names them; a theme not listed here keeps its own label.
const THEME_NAMES=Object.freeze({classic:'经典',journal:'期刊',briefing:'简报',technical:'技术',visual:'图文'});
const PREVIEW_TARGETS=[
 {id:'article',label:'Article',name:'Article view',icon:'file-text',copyLabel:'Copy article',actionIcon:'copy',
  // The site's own style comes first, under the site's name; the general themes are numbered (hover for names).
  styles:[{id:'site',site:true},...Object.entries(ARTICLE_THEMES).map(([id,theme],index)=>({id,label:String(index+1),name:theme.label,title:THEME_NAMES[id]||theme.label}))],
  build:(plugin,file,content,style)=>plugin.wechatResult(file,content,{style}),copy:(plugin,file,style)=>plugin.copyForWechat(file,{style})},
 {id:'cards',label:'Cards',name:'Card view',icon:'gallery-vertical-end',copyLabel:'导出（可把它拖出去，带走全部卡片）',actionIcon:'share',
  styles:CARD_STYLE_ORDER.map(id=>id==='site'?{id,label:'算法排版',icon:CARD_STYLE_ICONS.site}:
   {id,label:CARD_VARIANTS[id],icon:CARD_STYLE_ICONS[id],when:(plugin,file)=>plugin.hasCardVariant(file,id)}),
  build:(plugin,file,content,style,options)=>plugin.cardsResult(file,content,{style,...options}),copy:(plugin,file,style,result,view,event)=>view.exportMenu(event)},
];
// The result is shown the way it lands in an editor: no frame, no fixed width, filling whatever room there is.
// It sits in a shadow root so the Obsidian theme cannot restyle it: what shows is what is copied.
// The article is shown at a phone's width, as a 公众号 reader sees it: a 375px column (the usual phone design
// width) with WeChat's 16px side margins, centred on white so the column has no visible edge. Wider tables and
// code scroll inside it rather than overflow.
const PREVIEW_FRAME=':host{display:block;color-scheme:light;background:transparent}.page{box-sizing:border-box;max-width:375px;margin:0 auto;background:#fff;color:#222;padding:20px 16px 32px;overflow-wrap:anywhere;font-family:-apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif}:host(.is-dark){background:#000;color-scheme:dark}:host(.is-dark) .page{background:#000;color:#fff}:host(.is-dark) .page *:not(img):not(video){color:#fff !important;background-color:transparent !important;background-image:none !important;border-color:rgba(255,255,255,.45) !important}.title{margin:0 0 18px;font-size:22px;line-height:1.4;font-weight:700}.body img{max-width:100%}.body table,.body pre{display:block;max-width:100%;overflow-x:auto}.message{padding:24px 16px;color:#888;font-size:13px}';
class LayoutPreview extends ItemView{
 constructor(leaf,plugin,type='rssd-article',targetId='article'){super(leaf);this.plugin=plugin;this.type=type;this.target=PREVIEW_TARGETS.find(t=>t.id===targetId);this.style=this.target.styles[0]?.id||'';this.file=null;this.content=null;this.result=null;this.urls=[];this.seq=0;}
 /** An icon button; its label is read out and shown as a tooltip. */
 iconButton(parent,icon,label,cls=''){const button=parent.createEl('button',{cls:'rssd-preview-icon'+(cls?' '+cls:'')});setIcon(button,icon);button.setAttribute('aria-label',label);return button;}
 /** Draw the output's style tabs and its action icon; choosing a style re-renders the preview. */
 drawTabs(file=this.file){
  this.styleTabs.empty();
  const styles=this.target.styles.filter(style=>!style.when||style.when(this.plugin,file));
  if(!styles.some(style=>style.id===this.style))this.style=styles[0]?.id||'';
  const cards=this.target.id==='cards';
  if(cards){
   // The ways of making cards as one group of icon toggles. A style with no finished set for this work keeps its
   // place, greyed out; it stays hoverable (aria-disabled, not disabled) so its tooltip can say why.
   const options=styleOptions(this.target.styles,styles.map(style=>style.id),this.style);
   const choose=id=>{if(!id||id===this.style)return false;this.style=id;this.drawTabs(file);void this.show(file,{force:true});return true;};
   const group=this.styleTabs.createDiv({cls:'rssd-style-switch',attr:{role:'radiogroup','aria-label':'生成方式'}});
   for(const option of options){
    const button=group.createEl('button',{cls:'rssd-style-option'+(option.active?' is-active':''),attr:{type:'button',role:'radio',
     'aria-checked':String(option.active),'aria-label':option.name,'aria-disabled':String(!option.available),tabindex:option.active?'0':'-1','data-style':option.id}});
    setIcon(button,option.icon);
    button.addEventListener('click',()=>{if(option.available)choose(option.id);});
   }
   group.addEventListener('keydown',event=>{
    const id=nextStyle(options,this.style,event.key);if(!id)return;
    event.preventDefault();choose(id);
    this.styleTabs.querySelector('.rssd-style-option.is-active')?.focus();
   });
  }else for(const style of styles){
   // Each style by its name; in a narrow pane (a phone, or no header to sit in) the general themes fall back to numbers.
   const named=this.docked,label=style.site?(named?'默认':'Default'):named&&style.title||style.label;
   const tab=this.styleTabs.createEl('button',{text:label,cls:'rssd-preview-tab'+(style.site||named?'':' is-number')+(style.id===this.style?' is-active':'')});
   tab.setAttribute('aria-pressed',String(style.id===this.style));tab.setAttribute('aria-label',style.name||label);
   tab.addEventListener('click',()=>{if(style.id===this.style)return;this.style=style.id;this.drawTabs();void this.show(this.file,{force:true});});
  }
  // In the tab's header where there is one (dock); otherwise a row of the tab itself, which wraps for the cards.
  this.controls.toggleClass('is-in-pane',!this.docked&&this.target.id==='cards');
  this.controls.show();
  setIcon(this.actionButton,this.target.actionIcon);this.actionButton.setAttribute('aria-label',this.target.copyLabel);
 }
 getViewType(){return this.type;}
 // Named for the work it shows. On desktop it stands in for the work's note tab, so it carries the same name;
 // on a phone, where it is a tab of its own, the name says which output it is.
 getDisplayText(){const label=this.titleFile&&this.plugin.workLabel(this.titleFile);return (Platform.isMobile?tabTitle(this.target.label,label):labelText(label))||this.target.name;}
 getIcon(){return this.target.icon;}
 async onOpen(){
  const el=this.contentEl;el.empty();el.style.padding='0';el.addClass('rssd-preview');
  this.controls=el.createDiv({cls:'rssd-preview-controls'});
  this.dock();
  this.styleTabs=this.controls.createDiv({cls:'rssd-preview-styles'});
  const actions=this.controls.createDiv({cls:'rssd-preview-actions'});
  this.iconButton(actions,'refresh-cw','Refresh').addEventListener('click',()=>this.show(this.file,{force:true}));
  this.actionButton=this.iconButton(actions,this.target.actionIcon||'copy',this.target.copyLabel||'','mod-cta');
  this.actionButton.addEventListener('click',event=>{if(this.file)void this.target.copy(this.plugin,this.file,this.style,this.result,this,event);});
  this.actionsEl=actions;
  if(this.target.id==='article'||this.target.id==='cards'){
   this.appearanceSelect=actions.createEl('select',{cls:'rssd-appearance',attr:{'aria-label':'日间或夜间',title:'日间或夜间'}});
   for(const [value,text] of [['system','跟随'],['light','日间'],['dark','夜间']])this.appearanceSelect.createEl('option',{value,text});
   this.appearanceSelect.value=this.plugin.previewAppearance();
   this.appearanceSelect.addEventListener('change',()=>{
    this.plugin.setPreviewAppearance(this.appearanceSelect.value);
    for(const type of ['rssd-article','rssd-cards'])for(const leaf of this.app.workspace.getLeavesOfType(type))leaf.view?.syncNight?.();
   });
  }
  this.drawTabs();
  if(this.target.id==='cards')this.ensureCardChrome();
  this.stage=el.createDiv({cls:'rssd-preview-stage'});
  this.root=this.stage.createDiv({cls:'rssd-preview-host'}).attachShadow({mode:'open'});
  const overlay=this.stage.createDiv({cls:'rssd-preview-loading'}),box=overlay.createDiv({cls:'rssd-preview-loading-box'});
  overlay.setAttribute('role','status');box.createDiv({cls:'rssd-preview-spinner'});this.loadingText=box.createDiv({cls:'rssd-preview-loading-text'});
  // Links in the preview are for looking at, not for leaving the vault.
  this.root.addEventListener('click',event=>{if(event.target?.closest?.('a'))event.preventDefault();});
  this.registerEvent(this.app.workspace.on('file-open',file=>{if(file&&this.plugin.isWork(file))void this.show(file);}));
  // Cards are redrawn page by page, so they wait longer for typing to pause.
  // Typing shows at once: the editor's text is read (see liveContent), without waiting for the file to be written.
  this.registerEvent(this.app.workspace.on('editor-change',(editor,info)=>{if(this.file&&info?.file===this.file){window.clearTimeout(this.timer);this.timer=window.setTimeout(()=>this.show(this.file),this.target.id==='cards'?1200:250);}}));
  this.registerEvent(this.app.vault.on('modify',file=>{if(file===this.file){window.clearTimeout(this.timer);this.timer=window.setTimeout(()=>this.show(this.file),this.target.id==='cards'?2500:800);}}));
  // A column stylesheet added, changed or removed: the AI tab comes or goes, and AI cards are drawn again.
  if(this.target.id==='cards'){
   this.registerDomEvent(document,'keydown',event=>{
    if(this.app.workspace.activeLeaf!==this.leaf||!this.contentEl.hasClass('is-cards'))return;
    if(event.target?.closest?.('input,textarea,select,[contenteditable="true"]'))return;
    if(event.key!=='ArrowLeft'&&event.key!=='ArrowRight')return;
    event.preventDefault();this.moveCard(event.key==='ArrowLeft'?-1:1);
   });
   for(const event of ['create','modify','delete','rename'])this.registerEvent(this.app.vault.on(event,(file,oldPath)=>{
    const inFolder=path=>typeof path==='string'&&(path.startsWith(CARD_STYLE_FOLDER+'/')||path.startsWith('Card Samples/'));
    if(!inFolder(file?.path)&&!inFolder(oldPath))return;
    const before=this.style,sample=String(file?.path||oldPath||'').startsWith('Card Samples/');this.drawTabs();
    if(this.file&&(before==='ai'||this.style!==before||sample&&['ai-code','ai-image'].includes(this.style))){window.clearTimeout(this.timer);this.timer=window.setTimeout(()=>this.show(this.file,{force:true}),1200);}
   }));
  }
  this.registerEvent(this.app.workspace.on('active-leaf-change',leaf=>{if(leaf===this.leaf){this.catchUp();return;}const file=leaf?.view?.file;if(file&&this.plugin.isWork(file)&&file!==this.file)void this.show(file);}));
  // Choosing this tab in the sidebar shows it without making it the active pane; its size changing from
  // nothing is the dependable sign that it is on screen.
  const watch=new ResizeObserver(()=>this.catchUp());watch.observe(this.contentEl);this.register(()=>watch.disconnect());
  this.registerEvent(this.app.workspace.on('layout-change',()=>this.catchUp()));
  this.registerEvent(this.app.workspace.on('css-change',()=>this.syncNight()));
  this.app.workspace.onLayoutReady(()=>void this.show(this.plugin.currentWork()));
 }
 /** A tab that was hidden while its work changed catches up when it is shown. */
 onResize(){this.catchUp();}
 /** Draw what a hidden tab put off, once the tab is on screen. */
 catchUp(){if(this.waiting&&this.containerEl.isShown?.()!==false){const file=this.pendingFile,force=this.pendingForce;this.waiting=false;this.pendingFile=null;this.pendingForce=false;void this.show(file,{force});}}
 /**
  * Put the style choices and the actions in the tab's header, after the work's title: the same place for the
  * article and the cards, always in view, and a row less in the tab. Without a header (a phone, or a vault that
  * hides the tab title bar) they stay a row of the tab.
  */
 dock(){
  if(!this.controls||Platform.isMobile||this.app.vault.getConfig?.('showViewHeader')===false)return;
  const header=this.containerEl.querySelector?.('.view-header');if(!header)return;
  if(!this.headerWatch&&typeof ResizeObserver==='function'){this.headerWatch=new ResizeObserver(()=>this.dock());this.headerWatch.observe(header);}
  // A header too narrow for the controls (a slim pane beside the sidebars) gives them back to the tab as a row.
  const width=header.clientWidth||0,fits=!width||width>=(this.target.id==='cards'?HEADER_ROOM.cards:HEADER_ROOM.article);
  if(fits===this.docked)return;
  if(fits){const actions=header.querySelector('.view-actions');if(actions)header.insertBefore(this.controls,actions);else header.appendChild(this.controls);}
  else this.contentEl.prepend(this.controls);
  this.docked=fits;this.controls.toggleClass('is-in-header',fits);
  if(this.styleTabs)this.drawTabs();
 }
 async onClose(){window.clearTimeout(this.timer);window.clearTimeout(this.loadingTimer);this.seq++;this.abort?.abort();this.release();
  this.headerWatch?.disconnect();this.headerWatch=null;
  if(this.docked){this.controls.remove();this.docked=false;}}
 /**
  * Show or hide the loading cover. It appears only when building takes longer than a moment, so a quick
  * refresh does not flicker; the action button waits until the result it would copy or save is ready.
  */
 loading(on,text=''){
  if(text)this.loadingText.setText(text);
  this.actionButton.disabled=on;
  if(on){if(!this.stage.hasClass('is-loading')&&!this.loadingTimer)this.loadingTimer=window.setTimeout(()=>{this.loadingTimer=null;this.stage.addClass('is-loading');},150);return;}
  window.clearTimeout(this.loadingTimer);this.loadingTimer=null;this.stage.removeClass('is-loading');
 }
 release(){for(const url of this.urls)URL.revokeObjectURL(url);this.urls=[];}
 /** Black page, white text. Follows Obsidian unless this device picked day or night. */
 syncNight(){
  const night=this.plugin.nightPreview();
  this.contentEl.classList.toggle('is-dark',night);
  this.root?.host?.classList.toggle('is-dark',night);
  if(this.appearanceSelect)this.appearanceSelect.value=this.plugin.previewAppearance();
  if(this.target.id==='cards'&&this.file&&this.cardNight!==undefined&&this.cardNight!==night){
   if(this.style==='ai-code'||this.style==='ai-image')this.cardNight=night;
   else void this.show(this.file,{force:true});
  }
 }
 message(text){
  this.loading(false);this.release();this.clearCardFrame();
  const style=document.createElement('style'),note=document.createElement('div');style.textContent=PREVIEW_FRAME;note.className='message';note.textContent=text;
  this.root.replaceChildren(style,note);
 }
 /** Leave the card viewer and show the shadow host again. */
 clearCardFrame(){
  this.contentEl.removeClass('is-cards');this.stage?.removeClass('is-cards');
  if(this.cardBar)this.cardBar.hidden=true;
  if(this.cardViewEl)this.cardViewEl.style.display='none';
 }
 /** The way-of-looking row. It belongs to the Cards tab itself, above the pictures, so it is there before the first card is drawn. */
 ensureCardChrome(){
  if(this.cardBar)return;
  // One card is fitted to the pane; all cards start as small tiles. Each way of looking keeps its own size.
  this.cardLook={mode:'page',zoom:'fit',tile:TILE_ZOOMS[0],index:0};
  this.controls.addClass('rssd-reader-toolbar');
  this.cardBar=this.controls.createDiv({cls:'rssd-card-toolbar'});
  this.thumbToggle=this.iconButton(this.controls,'panel-left','页缩略图');
  this.controls.prepend(this.thumbToggle);
  this.thumbOpen=true;
  this.thumbToggle.addEventListener('click',()=>{this.thumbOpen=!this.thumbOpen;this.markCardMode();});
  // The post text sits on the other side of the cards; the choice to show it is kept on this device.
  let copyOpen=true;try{copyOpen=this.app.loadLocalStorage?.(CARD_COPY_KEY)!=='closed';}catch{}
  this.copyOpen=copyOpen;
  this.copyToggle=this.iconButton(this.actionsEl||this.controls,'panel-right','发布文案');
  this.actionsEl?.prepend(this.copyToggle);
  this.copyToggle.addEventListener('click',()=>{this.copyOpen=!this.copyOpen;try{this.app.saveLocalStorage?.(CARD_COPY_KEY,this.copyOpen?'open':'closed');}catch{}this.markCardMode();});
  // The export button can itself be dragged out, carrying every card.
  this.actionButton.draggable=!!this.plugin.cardDrag();
  this.actionButton.addEventListener('pointerover',()=>{for(const image of this.cardImages||[])void this.prepareDrag(image.index);});
  this.actionButton.addEventListener('dragstart',event=>this.dragCards(event,(this.cardImages||[]).map(image=>image.index)));
  const nav=this.cardBar.createDiv({cls:'rssd-card-nav'});
  this.cardPrev=this.iconButton(nav,'chevron-left','上一页');
  this.cardPrev.addEventListener('click',()=>this.moveCard(-1));
  this.cardCount=nav.createSpan({cls:'rssd-card-count',attr:{'aria-live':'polite'}});
  this.cardNext=this.iconButton(nav,'chevron-right','下一页');
  this.cardNext.addEventListener('click',()=>this.moveCard(1));
  const modes=this.cardBar.createDiv({cls:'rssd-card-modes',attr:{role:'group','aria-label':'阅读方式'}});
  this.cardModeButtons={page:this.iconButton(modes,'rectangle-vertical','单页'),all:this.iconButton(modes,'layout-grid','全部')};
  for(const [mode,button] of Object.entries(this.cardModeButtons))button.addEventListener('click',()=>{
   if(this.cardLook.mode===mode)return;
   this.cardLook.mode=mode;if(this.cardImages?.length)this.paintCards();else this.markCardMode();
  });
  const size=this.cardBar.createDiv({cls:'rssd-card-size',attr:{role:'group','aria-label':'卡片大小'}});
  this.cardZoomOut=this.iconButton(size,'minus','缩小');
  this.cardZoomOut.addEventListener('click',()=>this.zoomCard(-1));
  this.cardZoomLabel=size.createEl('button',{cls:'rssd-card-zoom',attr:{'aria-label':'恢复默认大小'}});
  this.cardZoomLabel.addEventListener('click',()=>{
   if(this.cardLook.mode==='page')this.cardLook.zoom='fit';else this.cardLook.tile=TILE_ZOOMS[0];
   if(this.cardImages?.length)this.paintCards();else this.markCardMode();
  });
  this.cardZoomIn=this.iconButton(size,'plus','放大');
  this.cardZoomIn.addEventListener('click',()=>this.zoomCard(1));
  this.markCardMode();
 }
 /** The size of a fitted card in this pane, as a fraction of its real width. */
 cardFitScale(){
  const pane=this.cardPages;
  return fitCardWidth(pane?.clientWidth||0,pane?.clientHeight||0)/CARD_WIDTH;
 }
 /** Bring the toolbar in line with the way of looking: which mode is pressed, the size shown, what can still move. */
 markCardMode(){
  const {mode,zoom,tile}=this.cardLook,page=mode==='page';
  for(const [name,button] of Object.entries(this.cardModeButtons))button.setAttribute('aria-pressed',String(name===mode));
  // All cards as tiles already are the thumbnails, so the rail steps aside there.
  this.thumbToggle.disabled=!page;this.thumbToggle.setAttribute('aria-expanded',String(page&&this.thumbOpen));
  if(this.thumbRail)this.thumbRail.hidden=!page||!this.thumbOpen;
  this.copyToggle.setAttribute('aria-expanded',String(this.copyOpen));
  if(this.copyPanel)this.copyPanel.hidden=!this.copyOpen;
  this.cardZoomLabel.setText(zoomLabel(page?zoom:tile));
  const fit=this.cardFitScale();
  this.cardZoomOut.disabled=page?stepCardZoom(zoom,-1,fit)===zoom:stepTileZoom(tile,-1)===tile;
  this.cardZoomIn.disabled=page?stepCardZoom(zoom,1,fit)===zoom:stepTileZoom(tile,1)===tile;
 }
 /**
  * One finished set of cards, looked at in the way last chosen: one card fitted to the pane, or
  * all cards as tiles. Arrow keys move between cards. Clicking the single card switches between
  * fitting the pane and the size it has on a phone; clicking a tile opens that card. Ctrl-scroll
  * changes the size.
  */
 showCardPages(pages){
  this.ensureCardChrome();
  if(!this.cardViewEl){
   this.cardViewEl=this.stage.createDiv({cls:'rssd-card-view'});
   this.thumbRail=this.cardViewEl.createEl('nav',{cls:'rssd-card-rail',attr:{'aria-label':'页缩略图'}});
   this.thumbRail.hidden=!this.thumbOpen;
   this.thumbRail.addEventListener('click',event=>{
    const button=event.target.closest('button[data-page]');if(!button)return;
    this.cardLook.index=Number(button.dataset.page);this.paintCards();
   });
   this.cardPages=this.cardViewEl.createDiv({cls:'rssd-card-pages'});
   this.copyPanel=this.cardViewEl.createEl('aside',{cls:'rssd-card-copy',attr:{'aria-label':'发布文案'}});
   this.copyPanel.hidden=!this.copyOpen;
   // A card is dragged out as a picture file, as from a folder; it is written ahead, when the pointer reaches it.
   const indexOf=target=>{const holder=target?.closest?.('img[data-index],button[data-page]');if(!holder)return null;const value=holder.dataset.index??holder.dataset.page;return value==null?null:Number(value);};
   for(const area of [this.cardPages,this.thumbRail]){
    area.addEventListener('pointerover',event=>{const index=indexOf(event.target);if(index!=null)void this.prepareDrag(index);});
    area.addEventListener('dragstart',event=>{const index=indexOf(event.target);if(index!=null)this.dragCards(event,[index]);});
    area.addEventListener('contextmenu',event=>{const index=indexOf(event.target);if(index==null)return;event.preventDefault();this.cardMenu(index).showAtMouseEvent(event);});
   }
   this.cardPages.addEventListener('click',event=>{
    const img=event.target?.closest?.('img');if(!img||img.dataset.index==null)return;
    if(this.cardLook.mode==='all'){this.cardLook.mode='page';this.cardLook.index=Number(img.dataset.index);this.paintCards();return;}
    this.cardLook.zoom=this.cardLook.zoom==='fit'?PHONE_ZOOM:'fit';this.paintCards();
   });
   this.cardPages.addEventListener('wheel',event=>{
    if(!event.ctrlKey&&!event.metaKey)return;
    event.preventDefault();this.zoomCard(event.deltaY<0?1:-1);
   },{passive:false});
   // A fitted card follows the pane as it is resized.
   if(typeof ResizeObserver!=='undefined'){
    this.cardResize=new ResizeObserver(()=>{if(this.cardImages?.length&&this.cardLook.mode==='page')this.sizeCard();});
    this.cardResize.observe(this.cardPages);
    this.register?.(()=>this.cardResize.disconnect());
   }
  }
  this.cardImages=pages.map((page,index)=>{const url=URL.createObjectURL(page.blob);this.urls.push(url);return {url,index,alt:'Card '+(index+1)+' of '+pages.length};});
  this.thumbRail.empty();
  for(const image of this.cardImages){
   const button=this.thumbRail.createEl('button',{attr:{'aria-label':'第 '+(image.index+1)+' 页'}});
   button.dataset.page=String(image.index);
   button.createEl('img',{attr:{src:image.url,alt:'',loading:'lazy',width:108,height:144}});
   button.createSpan({text:String(image.index+1)});
  }
  this.cardLook.index=clampCardIndex(this.cardLook.index,pages.length);
  this.dragSet=(this.dragSet||0)+1;this.dayCards=null;
  this.paintPostText(this.result?.post);
  this.contentEl.addClass('rssd-preview');this.contentEl.addClass('is-cards');this.stage.addClass('is-cards');
  this.cardBar.hidden=false;this.cardViewEl.style.display='flex';
  this.paintCards();
 }
 /** The post text beside the cards: title, body and tags, each copied with its own button, or all at once. */
 paintPostText(post){
  const panel=this.copyPanel;if(!panel)return;panel.empty();
  if(!post){panel.createDiv({cls:'rssd-card-copy-text is-empty',text:'这组卡片没有文案。'});return;}
  const head=panel.createDiv({cls:'rssd-card-copy-head'});head.createSpan({text:'发布文案'});
  const all=head.createEl('button',{cls:'rssd-card-copy-all',text:'全部复制'});all.disabled=!post.all;
  all.addEventListener('click',()=>void this.plugin.copyText(post.all,'全部文案'));
  const empty={title:'作品没有标题。',body:'作品还没有摘要。正文取自摘要，在“详情”里填写。',tags:'还没有作品标签，可在“详情”里添加。'};
  for(const part of post.parts){
   const box=panel.createDiv({cls:'rssd-card-copy-part'}),row=box.createDiv({cls:'rssd-card-copy-row'});
   row.createSpan({cls:'rssd-card-copy-label',text:part.label});
   if(part.limit)row.createSpan({cls:'rssd-card-copy-count'+(part.over?' is-over':''),text:part.count+' / '+part.limit+(part.id==='tags'?' 个':''),
    attr:{'aria-label':part.over?'超出 '+part.limit+(part.id==='tags'?' 个':' 字'):part.count+(part.id==='tags'?' 个':' 字')}});
   const copy=this.iconButton(row,'copy','复制'+part.label,'clickable-icon');copy.disabled=!part.text;
   copy.addEventListener('click',()=>void this.plugin.copyText(part.text,part.label));
   box.createDiv({cls:'rssd-card-copy-text'+(part.text?'':' is-empty'),text:part.text||empty[part.id]});
   // Over is not an error in the work: the work's title is written for the website; the limit is the platform's.
   if(part.over)box.createDiv({cls:'rssd-card-copy-note',text:'小红书'+part.label+'最多 '+part.limit+(part.id==='tags'?' 个':' 字')+'，发之前要删短；作品本身不受影响。'});
  }
 }
 /** The set as it leaves the vault (by day), drawn once per set shown. */
 cardsToExport(){
  if(!this.file||!this.result)return Promise.reject(Error('No cards yet'));
  this.dayCards??=this.plugin.exportableCards(this.file,this.result).catch(error=>{this.dayCards=null;throw error;});
  return this.dayCards;
 }
 /** If the writer has not picked a style for this work, open it on the best set it now has. */
 betterDefault(){
  if(!this.file||this.style!==this.defaultStyle||this.edited)return;
  const best=this.plugin.defaultStyle('cards',this.file);if(best===this.style)return;
  this.defaultStyle=this.style=best;this.drawTabs(this.file);void this.show(this.file,{force:true});
 }
 /** Write card `index` ahead of a drag. */
 async prepareDrag(index){
  const drag=this.plugin.cardDrag();if(!drag||!this.file)return;
  const set=this.dragSet,file=this.file;
  try{const cards=await this.cardsToExport(),page=cards.pages[index];if(!page||set!==this.dragSet)return;await drag.prepare(set+':'+index,cardFileName(cardName(file,cards),page),page.blob);}
  catch(error){console.error('RSSD card drag',error);}
 }
 /** Hand a drag of these cards to the system as files; a card not written yet asks to be dragged again. */
 dragCards(event,indexes){
  const drag=this.plugin.cardDrag();if(!drag||!indexes.length)return;
  event.preventDefault();
  if(!drag.start(indexes.map(index=>this.dragSet+':'+index))){for(const index of indexes)void this.prepareDrag(index);new Notice('卡片还在准备，请再拖一次。',3000);}
 }
 /** The export button's menu. */
 exportMenu(event){
  const menu=new Menu(),index=this.cardLook?.index||0,file=this.file,computer=!!desktop();
  menu.addItem(item=>item.setTitle('复制这张卡片').setIcon('image').onClick(async()=>{const cards=await this.cardsToExport();void this.plugin.copyCardImage(cards.pages[index].blob);}));
  if(this.result?.post?.all)menu.addItem(item=>item.setTitle('复制全部文案').setIcon('copy').onClick(()=>void this.plugin.copyText(this.result.post.all,'全部文案')));
  if(computer){
   menu.addSeparator();
   menu.addItem(item=>item.setTitle('导出全部到文件夹…').setIcon('folder-output').onClick(async()=>{const cards=await this.cardsToExport();void this.plugin.exportCards(file,cards);}));
   menu.addItem(item=>item.setTitle('这张另存为…').setIcon('download').onClick(async()=>{const cards=await this.cardsToExport();void this.plugin.saveCardAs(file,cards,index);}));
  }
  // Under the button, opening leftwards: the button sits at the pane's right edge.
  const box=this.actionButton.getBoundingClientRect();menu.showAtPosition({x:box.right,y:box.bottom+4,left:true});
 }
 /** The right-click menu of one card. */
 cardMenu(index){
  const menu=new Menu(),file=this.file;
  menu.addItem(item=>item.setTitle('复制图片').setIcon('image').onClick(async()=>{const cards=await this.cardsToExport();void this.plugin.copyCardImage(cards.pages[index].blob);}));
  if(desktop()){
   menu.addItem(item=>item.setTitle('另存为…').setIcon('download').onClick(async()=>{const cards=await this.cardsToExport();void this.plugin.saveCardAs(file,cards,index);}));
   menu.addItem(item=>item.setTitle('导出全部到文件夹…').setIcon('folder-output').onClick(async()=>{const cards=await this.cardsToExport();void this.plugin.exportCards(file,cards);}));
  }
  return menu;
 }
 moveCard(delta){
  const count=this.cardImages?.length||0;if(!count)return;
  const next=clampCardIndex(this.cardLook.index+delta,count);if(next===this.cardLook.index)return;
  this.cardLook.index=next;this.paintCards();
 }
 zoomCard(direction){
  if(!this.cardImages?.length)return;
  if(this.cardLook.mode==='page')this.cardLook.zoom=stepCardZoom(this.cardLook.zoom,direction,this.cardFitScale());
  else this.cardLook.tile=stepTileZoom(this.cardLook.tile,direction);
  this.paintCards();
 }
 /** Give the single card its width: fitted to the pane, or the chosen fraction of its real size. */
 sizeCard(){
  const img=this.cardPages?.querySelector('img');if(!img)return;
  const zoom=this.cardLook.zoom,fit=zoom==='fit';
  img.style.width=(fit?fitCardWidth(this.cardPages.clientWidth,this.cardPages.clientHeight):Math.round(CARD_WIDTH*zoom))+'px';
  img.style.cursor=fit?'zoom-in':'zoom-out';
  this.markCardMode();
 }
 paintCards(){
  const mode=this.cardLook.mode,images=this.cardImages||[];
  const index=this.cardLook.index=clampCardIndex(this.cardLook.index,images.length);
  const pages=this.cardPages;pages.empty();
  pages.className='rssd-card-pages is-'+mode;
  if(mode==='all')pages.style.setProperty('--rssd-card-tile',Math.round(CARD_WIDTH*this.cardLook.tile)+'px');
  for(const image of (mode==='page'?images.filter(image=>image.index===index):images)){
   const img=pages.createEl('img');img.width=CARD_WIDTH;img.height=CARD_HEIGHT;img.src=image.url;img.alt=image.alt;img.dataset.index=String(image.index);
   if(mode==='all'){img.loading='lazy';if(image.index===index)img.classList.add('is-current');}
  }
  this.markCardMode();
  this.updateCardPosition();
  if(mode==='page'){this.sizeCard();pages.scrollTo(0,0);}
  else pages.querySelector('img.is-current')?.scrollIntoView({block:'nearest'});
 }
 updateCardPosition(){
  const index=this.cardLook.index,count=this.cardImages?.length||0;
  const old=this.thumbRail.querySelector('[aria-current]');
  const current=this.thumbRail.children[index];
  if(current&&old!==current){old?.removeAttribute('aria-current');current.setAttribute('aria-current','page');
   if(this.thumbOpen&&!this.thumbRail.hidden)current.scrollIntoView({block:'nearest'});
  }
  this.cardCount.setText(count?(index+1)+' / '+count:'');this.cardPrev.disabled=index<=0;this.cardNext.disabled=index>=count-1;
 }
 async show(file,{force=false}={}){
  if(file&&file!==this.titleFile){this.titleFile=file;this.leaf.updateHeader?.();this.plugin.syncWorkTabs?.();}
  // An output tab behind another is not built until it is shown; cards in particular take a while.
  if(this.containerEl.isShown&&!this.containerEl.isShown()){this.waiting=true;this.pendingFile=file||null;this.pendingForce=!!this.pendingForce||force;return;}
  this.waiting=false;this.pendingFile=null;
  // A newly opened work starts with its section's usual theme; a choice holds while the same work stays open.
  if(file&&file!==this.file){if(this.cardLook)this.cardLook.index=0;this.file=file;this.content=null;this.result=null;this.defaultStyle=this.plugin.defaultStyle(this.target.id,file);this.style=this.defaultStyle;this.drawTabs(file);
   // The theme tabs take the colour of the work's section.
   const accent=this.plugin.sectionAccent(file);if(accent)this.controls.style.setProperty('--rssd-accent',accent);else this.controls.style.removeProperty('--rssd-accent');}
  const seq=++this.seq;
  if(!file){this.abort?.abort();this.file=null;this.content=null;this.result=null;this.message('Open a work to preview it.');return;}
  try{
   const content=await this.plugin.liveContent(file);
   if(seq!==this.seq)return;
   if(this.target.id==='cards'){
    // A work edited since its last save has no AI set of its own: unless the writer picked a tab, the view shows
    // the cards laid out here from the text as it is, and goes back to the AI set when the edit is undone or saved.
    this.edited=await this.plugin.editedLocally(file,content);if(seq!==this.seq)return;
    const style=liveCardStyle({style:this.style,defaultStyle:this.defaultStyle,edited:this.edited,best:this.plugin.defaultStyle('cards',file)});
    if(style!==this.style){this.defaultStyle=this.style=style;this.drawTabs(file);}
   }
   if(!force&&file===this.file&&content===this.content&&this.result&&this.renderedStyle===this.style&&!this.stage.hasClass('is-loading')&&!this.loadingTimer)return;
   // A newer request replaces one still being laid out.
   this.abort?.abort();const abort=this.abort=new AbortController();
   this.loading(true,this.target.id==='cards'?(this.style==='site'?'正在排版全文…':'读取本地卡片…'):'Preparing the article…');
   if(this.target.id==='cards')this.cardNight=this.plugin.nightPreview();
   const result=await this.target.build(this.plugin,file,content,this.style,{signal:abort.signal,
    onProgress:step=>{if(seq===this.seq)this.loading(true,step.stage==='read'?'读取本地卡片 '+step.count+' / '+step.total:step.stage==='layout'?'Laying out card '+step.count+'…':'Drawing card '+step.count+' of '+step.total+'…');}});
   if(seq!==this.seq)return;
   this.file=file;this.content=content;this.result=result;this.renderedStyle=this.style;this.loading(false);
   if(this.target.id==='cards')for(const leaf of this.app.workspace.getLeavesOfType(REVIEW_VIEW))leaf.view?.schedule?.();
   const scroll=this.contentEl.scrollTop,style=document.createElement('style');style.textContent=PREVIEW_FRAME;this.release();
   this.syncNight();
   if(result.pages){
    if(!result.pages.length){this.message('This work produced no cards.');return;}
    this.root.replaceChildren();this.showCardPages(result.pages);
   }else{
    this.clearCardFrame();
    const page=document.createElement('div'),body=document.createElement('div');page.className='page';body.className='body';
    // The engine has already removed scripts and every attribute except its own styles, links and image sources.
    body.innerHTML=result.html;
    const title=document.createElement('div');title.className='title';title.textContent=result.title;
    page.append(title,body);this.root.replaceChildren(style,page);
   }
   this.contentEl.scrollTop=scroll;
  }catch(error){if(seq===this.seq&&error?.name!=='AbortError'){this.file=file;this.content=null;this.result=null;this.message(error.code==='no_pictures'?'这篇稿件没有可用的正文配图。':error.code==='cards_outdated'?error.message:error.code==='note_has_no_cards'?'A note has no card set: its pictures are its content. Cards are made from long articles.':'Could not preview: '+error.message);this.actionButton.disabled=true;}}
 }
}

// Work details: the readers' fields of the open work, edited in place and measured against the outputs that
// use them, then the read-only fields that link the note to its Center work and its local sync state.
// The work's headings; choosing one moves the editor there, as Obsidian's own outline does.
class WorkOutline{
 constructor(plugin,el){this.plugin=plugin;this.app=plugin.app;this.el=el;}
 show(file){
  const el=this.el;el.empty();
  if(!file){el.createDiv({cls:'rssd-details-empty',text:'Open a work to see its outline.'});return;}
  const headings=this.app.metadataCache.getFileCache(file)?.headings||[];
  if(!headings.length){el.createDiv({cls:'rssd-details-empty',text:'This work has no headings.'});return;}
  const top=Math.min(...headings.map(h=>h.level));
  for(const heading of headings){
   const item=el.createDiv({cls:'rssd-outline-item is-level-'+(heading.level-top+1),text:heading.heading});
   item.style.paddingLeft=`calc(var(--size-2-2) + ${(heading.level-top)*14}px)`;item.setAttribute('role','button');item.tabIndex=0;
   const go=()=>this.reveal(file,heading.position.start.line);
   item.addEventListener('click',go);item.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();go();}});
  }
 }
 async reveal(file,line){
  const workspace=this.app.workspace;
  let leaf=workspace.getLeavesOfType('markdown').find(l=>l.view?.file===file);
  if(!leaf){leaf=workspace.getLeaf(false);await leaf.openFile(file);}
  // The note may be a tab behind the outline in the same tab bar.
  workspace.revealLeaf(leaf);leaf.view.setEphemeralState?.({line});workspace.setActiveLeaf(leaf,{focus:true});
 }
}

class WorkDetails{
 constructor(plugin,el){this.plugin=plugin;this.app=plugin.app;this.contentEl=el;this.file=null;this.seq=0;}
 async show(file){
  const seq=++this.seq,el=this.contentEl;this.file=file;
  if(!file){el.empty();el.createDiv({cls:'rssd-details-empty',text:'Open a work to see its details.'});return;}
  const content=await this.app.vault.read(file);if(seq!==this.seq)return;
  const properties=this.app.metadataCache.getFileCache(file)?.frontmatter||{};
  let work=null;try{work=noteToWork(content,parseYaml);}catch{}
  el.empty();
  for(const field of DETAIL_FIELDS)this.field(el,file,field,fieldText(properties[field.key]));
  if(work)this.workFields(el,file,work,seq);
  if(work){
   const checks=checkSource({...work.data,kind:work.kind,media:work.media}).warnings;
   if(checks.length){const box=el.createDiv({cls:'rssd-details-checks'});box.createDiv({cls:'rssd-details-label',text:'To check'});for(const check of checks)box.createDiv({cls:'rssd-details-check',text:check.message});}
  }
  // The private record: internal notes (what still needs checking first) and every run. Read only.
  const privateBox=el.createDiv({cls:'rssd-details-private'});privateBox.createDiv({cls:'rssd-details-label',text:'Internal notes'});
  const waiting=privateBox.createDiv({cls:'rssd-details-note',text:'Reading from the Center…'});
  this.plugin.privateRecord(file).then(record=>{
   if(seq!==this.seq)return;waiting.remove();
   const notes=internalNotes(record?.privateEditorial),runs=runHistory(record?.privateEditorial);
   if(!notes.length)privateBox.createDiv({cls:'rssd-details-note',text:'No internal notes.'});
   for(const note of notes){const item=privateBox.createDiv({cls:'rssd-details-private-item'+(note.key==='verification'?' is-checks':'')});item.createDiv({cls:'rssd-details-private-label',text:note.label});item.createDiv({cls:'rssd-details-private-text',text:note.text});}
   const rows=rowNotes(record?.privateEditorial).length;if(rows)privateBox.createDiv({cls:'rssd-details-note',text:rows+(rows===1?' note is':' notes are')+' pinned to paragraphs; reading mode marks them.'});
   if(runs.length){
    const history=privateBox.createEl('details',{cls:'rssd-details-runs'});history.createEl('summary',{text:'Runs ('+runs.length+')'});
    for(const run of runs){const row=history.createDiv({cls:'rssd-details-row'});row.createSpan({cls:'rssd-details-key',text:run.at.slice(5,16).replace('T',' ')+' · '+run.action});row.createSpan({cls:'rssd-details-value',text:run.label+(run.status&&run.status!=='completed'?' ('+run.status+')':'')});}
   }
   if(record?.firstMachine?.name)privateBox.createDiv({cls:'rssd-details-note',text:'First written on '+record.firstMachine.name+'.'});
  },error=>{if(seq!==this.seq)return;waiting.setText('Internal notes unavailable: '+(error?.message||error));});
  this.posts(el,file,seq);
  const link=el.createEl('details',{cls:'rssd-details-link'});link.createEl('summary',{text:'Center link'});
  const state=link.createDiv({cls:'rssd-details-state',text:'Checking…'});
  for(const [key,label] of IDENTITY_FIELDS){const row=link.createDiv({cls:'rssd-details-row'});row.createSpan({cls:'rssd-details-key',text:label});row.createSpan({cls:'rssd-details-value',text:fieldText(properties[key])||'—'});}
  link.createDiv({cls:'rssd-details-note',text:'These link the note to its Center work and are not edited here.'});
  const text=await this.syncState(file,work);if(seq===this.seq)state.setText(text);
 }
 /**
  * The external-post tags this edition carries and its whole record (copies, card exports, tags put on and taken
  * off), newest first, with the way to change the tags. Shown only when the space's Center keeps external posts.
  */
 posts(el,file,seq){
  const plugin=this.plugin,target=plugin.postTarget(file);if(!target)return;
  const box=el.createDiv({cls:'rssd-details-private rssd-details-posts'});box.hide();
  let client;try{client=plugin.client();}catch{return;}
  (async()=>{
   if(!await client.externalPostsSupported(target.workspaceId))return null;
   return client.externalPosts({workId:target.workId,locale:target.locale,limit:200});
  })().then(rows=>{
   if(seq!==this.seq||!rows)return;box.show();
   box.createDiv({cls:'rssd-details-label',text:'外发标记'});
   const byId=plugin.postTagsById(target.workspaceId),chips=tagChips(plugin.tagsOfFile(file),byId,target.revision);
   const holder=box.createDiv({cls:'rssd-works-facts'});
   if(!chips.length)box.createDiv({cls:'rssd-details-note',text:'还没挂外发标记。复制排版、导出卡片会自动记一笔；发出去、待发什么，都可以挂标记说明。'});
   for(const chip of chips){const item=holder.createSpan({cls:'rssd-works-fact'+(chip.tone?' rssd-works-status is-'+chip.tone:'')});setIcon(item.createSpan({cls:'rssd-works-fact-icon'}),chip.icon);item.createSpan({text:chip.text});item.setAttribute('aria-label',chip.title);}
   if(!Platform.isMobile){const edit=box.createEl('button',{text:'外发标记…'});edit.addEventListener('click',()=>plugin.tagWork(file));}
   const lines=postHistory(rows,target,byId);
   if(lines.length){
    const history=box.createEl('details');history.createEl('summary',{text:'外发记录（'+lines.length+'）'});
    for(const line of lines){const row=history.createDiv({cls:'rssd-details-row'});row.createSpan({cls:'rssd-details-value',text:line.text});if(line.url)row.createEl('a',{text:'链接',href:line.url});}
   }
   const queued=(plugin.settings.externalPostQueue||[]).filter(item=>item.request?.workId===target.workId&&item.request.locale===target.locale).length;
   if(queued)box.createDiv({cls:'rssd-details-note',text:queued+' 条记录还在等待发到 Center。'});
  },error=>{if(seq!==this.seq)return;box.show();box.createDiv({cls:'rssd-details-note',text:'外发记录读取失败：'+(error?.message||error)});});
 }
 /** One editable field: label, input, and a count for each output that limits it. Saved when you leave the field. */
 field(el,file,field,value){
  const row=el.createDiv({cls:'rssd-details-field'});row.createEl('label',{cls:'rssd-details-label',text:field.label});
  const input=field.multiline?row.createEl('textarea',{cls:'rssd-details-input'}):row.createEl('input',{cls:'rssd-details-input',type:field.type==='date'?'date':'text'});
  input.value=value;if(field.multiline)input.rows=4;
  const meter=row.createDiv({cls:'rssd-details-meter'});
  const measure=()=>{meter.empty();for(const count of counters(field,input.value))meter.createSpan({cls:'rssd-details-count'+(count.over?' is-over':''),text:count.name+' '+count.length+'/'+count.max});};
  measure();input.addEventListener('input',measure);
  input.addEventListener('keydown',event=>{if(event.key==='Enter'&&!field.multiline){event.preventDefault();input.blur();}if(event.key==='Escape'){input.value=value;measure();input.blur();}});
  input.addEventListener('change',async()=>{
   let next;try{next=cleanValue(field,input.value);}catch(error){new Notice(error.message);input.value=value;measure();return;}
   if(next===value)return;
   try{await this.app.fileManager.processFrontMatter(file,properties=>{properties[field.key]=next;});value=next;}
   catch(error){console.error('RSSD work details',error);new Notice('Could not save '+field.label.toLowerCase()+': '+error.message,10000);input.value=value;measure();}
  });
 }
 /**
  * The work's own fields: its type, from what its section takes, and its #tags, both written to the note's
  * properties and saved with it (they reach the Center only when it keeps work types); for a note, the article it
  * was rewritten from; for a long article, the notes rewritten from it and the action that makes one.
  */
 workFields(el,file,work,seq){
  const box=el.createDiv({cls:'rssd-details-work'}),policy=this.plugin.sectionPolicy(work.data.sectionId);
  const type=work.kind!=='news'?null:work.data.workType||policy?.defaultType||'article';
  const typeRow=box.createDiv({cls:'rssd-details-field'});typeRow.createEl('label',{cls:'rssd-details-label',text:'Type'});
  const select=typeRow.createEl('select',{cls:'rssd-details-input dropdown',attr:{'aria-label':'Work type'}}),typeHint=typeRow.createDiv({cls:'rssd-details-meter'});
  const tagRow=box.createDiv({cls:'rssd-details-field'});tagRow.createEl('label',{cls:'rssd-details-label',text:'作品标签'});
  const tagInput=tagRow.createEl('input',{cls:'rssd-details-input',type:'text',attr:{placeholder:'猫, 养护指南','aria-label':'作品标签，用逗号分隔'}}),tagMeter=tagRow.createDiv({cls:'rssd-details-meter'});
  let tags=work.data.tags||[];tagInput.value=tags.join(', ');
  const measure=()=>{const next=parseTagInput(tagInput.value),problems=tagProblems(next);tagMeter.empty();tagMeter.createSpan({cls:'rssd-details-count'+(problems.length?' is-over':''),text:'作品标签 '+next.length+'/'+MAX_WORK_TAGS});for(const problem of problems)tagMeter.createSpan({cls:'rssd-details-count is-over',text:problem});};
  const draw=(capable,checking=false)=>{
   const choice=typeChoice({stated:work.data.workType,kind:work.kind,policy,capable});
   select.empty();for(const option of choice.options){const item=select.createEl('option',{value:option.value,text:option.label});if(option.disabled)item.disabled=true;}
   select.value=choice.value;select.disabled=!choice.editable;typeHint.setText(checking?'Checking what the Center keeps…':choice.hint);
   tagInput.disabled=!capable;measure();if(!capable&&!checking)tagMeter.createSpan({cls:'rssd-details-count',text:'这个 Center 还不保存作品标签。'});
   if(rewrite)rewrite.disabled=!capable;
  };
  tagInput.addEventListener('input',measure);
  tagInput.addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();tagInput.blur();}if(event.key==='Escape'){tagInput.value=tags.join(', ');measure();tagInput.blur();}});
  select.addEventListener('change',async()=>{
   try{await this.app.fileManager.processFrontMatter(file,properties=>{properties[WORK_FIELDS.workType]=select.value;});void this.show(file);}
   catch(error){console.error('RSSD work type',error);new Notice('Could not change the type: '+error.message,10000);void this.show(file);}
  });
  tagInput.addEventListener('change',async()=>{
   const next=parseTagInput(tagInput.value),problems=tagProblems(next);
   if(problems.length){new Notice(problems.join('. '),8000);return;}
   if(JSON.stringify(next)===JSON.stringify(tags)){tagInput.value=tags.join(', ');return;}
   // An emptied list stays in the note as [], so the next save clears the tags at the Center.
   try{await this.app.fileManager.processFrontMatter(file,properties=>{properties[WORK_FIELDS.tags]=next;});tags=next;tagInput.value=next.join(', ');measure();}
   catch(error){console.error('RSSD work tags',error);new Notice('Could not save the tags: '+error.message,10000);tagInput.value=tags.join(', ');measure();}
  });
  const linkTo=(parent,target,text)=>{
   const link=parent.createEl('a',{text,href:'#',cls:'rssd-details-source'});
   link.addEventListener('click',event=>{event.preventDefault();if(target instanceof TFile)void this.plugin.openWorkFile(target);else new Notice('That work is not in this vault yet; update works from the Center.');});
  };
  if(type==='note'&&work.data.adaptedFrom){
   const source=work.data.adaptedFrom,row=box.createDiv({cls:'rssd-details-row'});row.createSpan({cls:'rssd-details-key',text:'Rewritten from'});
   let target=null;try{target=this.app.vault.getAbstractFileByPath(this.plugin.spacePath(this.plugin.spaceOf(file),notePath(source.articleId,'zh-CN')));}catch{}
   const value=row.createSpan({cls:'rssd-details-value'});linkTo(value,target,target instanceof TFile?this.plugin.workLabel(target):source.articleId);value.appendText(' · revision '+source.revision);
   const now=target instanceof TFile?Number(this.app.metadataCache.getFileCache(target)?.frontmatter?.['rssd-version']):NaN;
   if(Number.isSafeInteger(now)&&now>source.revision)box.createDiv({cls:'rssd-details-note',text:'The article has a newer revision ('+now+') than the one this note was written from.'});
  }
  let rewrite=null;
  if(type==='article'&&work.data.locale==='zh-CN'){
   const space=this.plugin.spaceOf(file);
   const notes=this.app.vault.getMarkdownFiles().filter(other=>{const at=this.plugin.locate(other.path);return at?.space===space&&at.rel.startsWith(WORKS_FOLDER+'/')&&!at.rel.startsWith(WORKS_FOLDER+'/en/')&&other.path!==file.path;}).filter(other=>{
    const front=this.app.metadataCache.getFileCache(other)?.frontmatter;return front?.[WORK_FIELDS.adaptedFrom]!=null&&sourceId(front[WORK_FIELDS.adaptedFrom])===work.data.id;});
   if(notes.length){const row=box.createDiv({cls:'rssd-details-row'});row.createSpan({cls:'rssd-details-key',text:'Notes from it'});const value=row.createSpan({cls:'rssd-details-value'});notes.forEach((note,index)=>{if(index)value.appendText(', ');linkTo(value,note,this.plugin.workLabel(note));});}
   if(policy?.workTypes.includes('note')){
    rewrite=box.createEl('button',{text:'Rewrite as note',cls:'rssd-details-action',attr:{title:'Make a new note work from this article: a private draft in the same section, linked to this revision'}});
    rewrite.addEventListener('click',()=>void this.plugin.rewriteAsNote(file));
   }
  }
  draw(false,true);
  this.plugin.workTypesSupported(this.plugin.spaceOf(file)).then(capable=>{if(seq===this.seq)draw(capable);});
 }
 /** Whether the note matches its last sync. Read locally; nothing is sent to the Center. */
 async syncState(file,work){
  if(!work)return 'This note is not linked to a Center work.';
  try{
   const at=this.plugin.locate(file.path);if(!at)return 'This note is not in a space of this vault.';
   const space=at.space,engine=this.plugin.engine(space),base=await engine.store.get(space,work.data.id,work.data.locale);
   if(!base)return 'Not updated from the Center yet.';
   if(base.pending)return 'Saving to the Center…';
   return await engine.hasLocalChanges(space,at.rel)?'Edited since the last sync; saved as a private draft automatically.':'Unchanged since the last sync.';
  }catch(error){return 'Sync state unavailable: '+error.message;}
 }
}

const LOCALE_LABELS={'zh-CN':'中文',en:'English'};
class ReaderView extends ItemView{
 constructor(leaf,plugin){super(leaf);this.plugin=plugin;this.items=null;this.query='';this.article=null;this.urls=[];this.seq=0;}
 getViewType(){return 'rssd-reader';}
 getDisplayText(){return 'RSSD reader';}
 getIcon(){return 'book-open';}
 async onOpen(){this.contentEl.addClass('rssd-reader');void this.loadCatalog();}
 async onClose(){this.release();}
 release(){for(const url of this.urls)URL.revokeObjectURL(url);this.urls=[];this.articleComponent?.unload();this.articleComponent=null;}
 get s(){return this.plugin.settings;}
 // Not named load(): that is Obsidian's own lifecycle method for every view.
 async loadCatalog(){
  const seq=++this.seq,el=this.contentEl;this.article=null;this.release();el.empty();
  el.createEl('p',{text:'Loading…',cls:'setting-item-description'});
  try{
   const client=this.plugin.readClient(),registry=await client.registry();
   const spaces=(registry.workspaces||[]).map(w=>({id:w.id,name:w.name||w.id}));
   if(!spaces.length)throw Error('This device is not approved for any space. Log in again and choose one.');
   if(!spaces.some(w=>w.id===this.s.readerSpace))this.s.readerSpace=spaces.some(w=>w.id===this.s.workspaceId)?this.s.workspaceId:spaces[0].id;
   const items=await readerCatalog(client,this.s.readerSpace,{locale:this.s.readerLocale||'zh-CN',drafts:!!this.s.readerDrafts});
   if(seq!==this.seq)return;
   this.spaces=spaces;this.items=items;this.renderList();
  }catch(error){if(seq===this.seq)this.renderError(error);}
 }
 renderError(error){
  const el=this.contentEl;el.empty();el.createEl('h3',{text:'RSSD reader'});el.createEl('p',{text:error.message});
  const row=new Setting(el).addButton(b=>b.setButtonText('Try again').onClick(()=>this.loadCatalog()));
  if(error?.status===401||!this.plugin.token())row.addButton(b=>b.setButtonText('Log in').setCta().onClick(async()=>{try{await this.plugin.login({openBrowser:true,selectSyncSpace:false});await this.loadCatalog();}catch(e){if(e?.code!=='cancelled')new Notice('Login failed: '+e.message,10000);}}));
 }
 renderList(){
  const el=this.contentEl,s=this.s;this.article=null;this.release();el.empty();
  const bar=new Setting(el).setName(this.spaces.find(w=>w.id===s.readerSpace)?.name||s.readerSpace);
  if(this.spaces.length>1)bar.addDropdown(d=>{for(const w of this.spaces)d.addOption(w.id,w.name);d.setValue(s.readerSpace).onChange(async v=>{s.readerSpace=v;await this.plugin.saveSettings();void this.loadCatalog();});});
  bar.addDropdown(d=>{for(const [k,v] of Object.entries(LOCALE_LABELS))d.addOption(k,v);d.setValue(s.readerLocale||'zh-CN').onChange(async v=>{s.readerLocale=v;await this.plugin.saveSettings();void this.loadCatalog();});});
  bar.addExtraButton(b=>b.setIcon('refresh-cw').setTooltip('Refresh').onClick(()=>this.loadCatalog()));
  new Setting(el).setName('Include unpublished drafts').addToggle(t=>t.setValue(!!s.readerDrafts).onChange(async v=>{s.readerDrafts=v;await this.plugin.saveSettings();void this.loadCatalog();}))
   .addSearch(q=>{q.setPlaceholder('Search titles').setValue(this.query).onChange(v=>{this.query=v;this.renderRows(list);});});
  const list=el.createDiv();this.renderRows(list);
 }
 renderRows(list){
  list.empty();const rows=filterCatalog(this.items,this.query);
  list.createEl('p',{text:rows.length+' of '+this.items.length+' articles',cls:'setting-item-description'});
  for(const item of rows){
   const meta=[item.dateLabel||String(item.lastmod||'').slice(0,10),item.category,item.publicationState==='published'?'':'draft'].filter(Boolean).join(' · ');
   const row=new Setting(list).setName(String(item.title||item.articleId)).setDesc(meta+(item.summary?'\n'+item.summary:''));
   row.settingEl.style.cursor='pointer';row.descEl.style.whiteSpace='pre-line';
   row.settingEl.addEventListener('click',()=>this.openArticle(item));
  }
 }
 // Not named open(): that is Obsidian's own method for starting a view.
 async openArticle(item){
  const seq=++this.seq,el=this.contentEl,s=this.s;this.release();el.empty();
  el.createEl('p',{text:'Loading '+(item.title||item.articleId)+'…',cls:'setting-item-description'});
  try{
   const client=this.plugin.readClient(),locale=s.readerLocale||'zh-CN';
   const detail=item.publicationState==='published'?await client.published(s.readerSpace,item.articleId,locale):await client.latest(s.readerSpace,item.articleId,locale);
   if(seq!==this.seq)return;
   this.article=readerArticle(detail,item);await this.renderArticle(seq);
  }catch(error){if(seq===this.seq)this.renderError(error);}
 }
 async renderArticle(seq){
  const a=this.article,el=this.contentEl;el.empty();
  const bar=new Setting(el).addButton(b=>b.setButtonText('← All articles').onClick(()=>this.items?this.renderList():this.loadCatalog()));
  if(a.url)bar.addButton(b=>b.setButtonText(a.published?'Open on site':'Site page (not published)').onClick(()=>window.open(a.url)));
  const body=el.createDiv({cls:'markdown-rendered markdown-preview-view'});body.style.padding='0 var(--size-4-4)';
  body.createEl('h1',{text:a.title});
  const meta=[a.date,a.author,a.category,a.published?'':'unpublished draft'].filter(Boolean).join(' · ');
  if(meta)body.createEl('p',{text:meta,cls:'setting-item-description'});
  const content=body.createDiv();
  this.articleComponent=new Component();this.addChild(this.articleComponent);
  await MarkdownRenderer.render(this.app,a.markdown,content,'',this.articleComponent);
  if(seq!==this.seq)return;
  for(const img of content.querySelectorAll('img')){
   const src=img.getAttribute('src')||'';if(!src.startsWith(MEDIA_HOST))continue;
   const asset=a.media[decodeURIComponent(src.slice(MEDIA_HOST.length))];if(!asset){img.removeAttribute('src');continue;}
   const bytes=Uint8Array.from(atob(asset.data),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:asset.type}));
   this.urls.push(url);img.setAttribute('src',url);
  }
 }
}
