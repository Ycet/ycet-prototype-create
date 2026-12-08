// v5.0.0 浮动属性卡片、顶栏发送、右下角通知浮层、刷新双向对账与画布提示的真实浏览器回归。
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
(async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ycet-property-'));
 const output=path.resolve(process.argv[2]||root);fs.mkdirSync(output,{recursive:true});
 const dir=path.join(root,'prototype/outputs');fs.mkdirSync(dir,{recursive:true});
 const source=path.join(dir,'prototype-demo_v1.html');
 const html='<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{padding:36px;font-family:system-ui;background:#f6f8fc}h2{width:240px;height:40px;font-size:24px;border-radius:4px;background:white}p{color:#667085}</style><h2 id="sample">项目概览</h2><p>查看项目进展，管理团队工作。</p></html>';
 fs.writeFileSync(source,html);
 const backupDir=path.join(dir,'backup/prototype-demo');fs.mkdirSync(backupDir,{recursive:true});
 const backupFile=path.join(backupDir,'prototype-demo_v1.html');fs.writeFileSync(backupFile,'<!doctype html><html lang="zh-CN"><body><p>历史版本</p></body></html>');
 const port=await new Promise(resolve=>{const server=net.createServer();server.listen(0,'127.0.0.1',()=>{const value=server.address().port;server.close(()=>resolve(value));});});
 const token='property-test',url='http://127.0.0.1:'+port;
 const server=spawn(process.env.PYTHON||'python3',[path.join(__dirname,'prototype_workbench.py'),'serve','--project-root',root,'--port',String(port),'--token',token],{env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'},stdio:'ignore'});
 let browser;const errors=[],checks=[];
 try{
  let ready=false;for(let i=0;i<60;i++){try{if((await fetch(url+'/api/health',{headers:{'X-YCET-Token':token}})).ok){ready=true;break;}}catch{}await new Promise(resolve=>setTimeout(resolve,100));}assert(ready);
  browser=await chromium.launch({channel:'chrome',headless:true});
  const context=await browser.newContext({viewport:{width:1440,height:1000},deviceScaleFactor:2,permissions:['clipboard-read','clipboard-write']});const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  const hasStyle=async(property,value)=>page.waitForFunction(([property,value])=>getComputedStyle(document.querySelector('#preview-frame').contentDocument.querySelector('#sample'))[property]===value,[property,value]);
  await page.goto(url+'/?token='+token);
  // 文件栏默认折叠；顶栏发送按钮存在，旧右侧属性栏已移除。
  assert(await page.locator('#layout').evaluate(e=>e.classList.contains('sidebar-collapsed')));
  assert.equal(await page.locator('#collapse-sidebar').getAttribute('aria-expanded'),'false');
  assert.equal(await page.locator('#collapse-sidebar').getAttribute('aria-pressed'),'false');
  // 悬停边缘的临时展开不算“固定”，按钮不应显示按下态；固定展开后才变蓝。
  await page.locator('#edge-reveal').hover();
  await page.waitForFunction(()=>document.querySelector('#collapse-sidebar').getAttribute('aria-expanded')==='true');
  assert.equal(await page.locator('#collapse-sidebar').getAttribute('aria-pressed'),'false','临时展开不算固定');
  await page.mouse.move(720,620);
  await page.waitForFunction(()=>document.querySelector('#collapse-sidebar').getAttribute('aria-expanded')==='false',{timeout:3000});
  assert.equal(await page.locator('.inspector').count(),0);
  assert.equal(await page.locator('#send-ai').count(),1);
  // 没有待发送修改时发送按钮置灰，并给出提示。
  assert(await page.locator('#send-ai').isDisabled(),'send button disabled without drafts');
  assert.equal(await page.locator('#send-ai').getAttribute('data-tooltip'),'当前没有待发送的修改');
  // 交互工具已归入顶栏「发送给 AI」左侧，独立工作台工具条不再存在。
  assert.equal(await page.locator('.workspace-toolbar').count(),0);
  assert.equal(await page.locator('#current-path').count(),0);
  const toolLayout=await page.evaluate(()=>{const tools=document.querySelector('#topbar-tools');const send=document.querySelector('#send-ai');const theme=document.querySelector('#toggle-theme');const shutdown=document.querySelector('#shutdown-workbench');if(!tools||!send||!theme||!shutdown)return null;return{inActions:tools.parentElement.classList.contains('topbar-actions'),leftOfSend:tools.getBoundingClientRect().right<=send.getBoundingClientRect().left+0.5,themeBeforeSend:theme.nextElementSibling===send,sendBeforeShutdown:send.nextElementSibling===shutdown,ids:[...tools.querySelectorAll('button')].map(b=>b.id)};});
  assert(toolLayout&&toolLayout.inActions,`topbar tools should sit in topbar actions: ${JSON.stringify(toolLayout)}`);
  assert(toolLayout.leftOfSend,`topbar tools should be left of send button: ${JSON.stringify(toolLayout)}`);
  assert(toolLayout.themeBeforeSend,`send button should follow theme toggle: ${JSON.stringify(toolLayout)}`);
  assert(toolLayout.sendBeforeShutdown,`send button should precede shutdown button: ${JSON.stringify(toolLayout)}`);
  assert.deepEqual(toolLayout.ids,['zoom-out','zoom-value','zoom-in','select-mode','clear-modifications','refresh-preview']);
  assert.equal(await page.locator('#zoom-reset').count(),0,'独立缩放复原按钮已移除');
  assert.equal(await page.locator('#zoom-input').count(),0,'精确缩放输入已移除');
  // 点击缩放百分比即复原到 100%。
  await page.locator('#zoom-in').click();await page.waitForFunction(()=>document.querySelector('#zoom-value').textContent==='110%');
  await page.locator('#zoom-value').click();await page.waitForFunction(()=>document.querySelector('#zoom-value').textContent==='100%');
  // 悬停顶栏按钮出现提示气泡，点击后气泡立即收起。
  await page.locator('#collapse-sidebar').hover();
  await page.waitForFunction(()=>!document.querySelector('#tooltip').classList.contains('hidden'));
  await page.locator('#collapse-sidebar').click();
  await page.waitForFunction(()=>document.querySelector('#tooltip').classList.contains('hidden'));
  assert.equal(await page.locator('#collapse-sidebar').getAttribute('aria-expanded'),'true');
  assert.equal(await page.locator('#collapse-sidebar').getAttribute('aria-pressed'),'true','固定展开时按钮显示按下态');
  // backup/ 下的版本存档也要登记到工作台，并单独成组、带“备份”徽标。
  await page.waitForFunction(()=>[...document.querySelectorAll('.file-row')].some(row=>row.textContent.includes('prototype-demo_v1.html')));
  const backupGroup=page.locator('.file-group').filter({hasText:'backup/prototype-demo'});
  assert(await backupGroup.count()===1,'backup group should be registered');
  assert.equal(await backupGroup.locator('.file-row').locator('.source-badge:not(.hidden)').textContent(),'备份');
  // 文件行与分组行悬停时展示完整名称提示。
  assert.equal(await backupGroup.locator('.group-row').getAttribute('data-tooltip'),'backup/prototype-demo');
  const firstBackupName=await backupGroup.locator('.file-row').first().locator('.file-name').textContent();
  assert.equal(await backupGroup.locator('.file-row').first().getAttribute('data-tooltip'),firstBackupName);
  // 悬停文件行时提示立即出现，不等待防抖时长。
  await backupGroup.locator('.file-row').first().hover();
  await page.waitForFunction(name=>{const tip=document.querySelector('#tooltip');return !tip.classList.contains('hidden')&&tip.textContent===name;},firstBackupName,{timeout:1000});
  checks.push({folderTooltipImmediate:'passed'});
  // 主源文件与备份文件同名，按分组定位 outputs 组内的现行原型。
  await page.locator('.file-group').filter({hasText:'outputs'}).locator('.file-row').filter({hasText:'prototype-demo_v1.html'}).click();
  const preview=page.frameLocator('#preview-frame');await preview.locator('#sample').waitFor();

  // 画布右下角常驻半透明鼠标图标；悬停才展示画布操作说明，图标不随选择工具开关隐藏。
  await page.locator('#canvas-hint').waitFor();
  assert.equal(await page.locator('#canvas-hint-popover').isVisible(),false);
  await page.locator('#canvas-hint-icon').hover();
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#canvas-hint-popover')).display!=='none');
  assert((await page.locator('#canvas-hint-popover').textContent()).includes('缩放'));
  await page.mouse.move(700,620);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#canvas-hint-popover')).display==='none');
  await page.locator('#select-mode').click();
  assert(await page.locator('#canvas-hint').evaluate(e=>!e.classList.contains('hidden')),'画布说明图标常驻');
  checks.push({canvasHintHover:'passed'});

  // 选中元素后：预览内出现“属性/批注”操作条；点“属性”唤起浮动卡片。
  assert(await page.locator('#select-mode').evaluate(e=>e.classList.contains('active')));
  await preview.locator('#sample').click();
  await page.waitForFunction(()=>document.querySelector('#selected-name').textContent==='h2#sample');
  // 选中后属性卡片保持关闭，只有点击预览内“属性”按钮才打开。
  assert(await page.locator('#property-card').evaluate(e=>e.classList.contains('hidden')),'selection must not open property card');
  const iframeButtons=await page.frameLocator('#preview-frame').locator('.ycet-editor-actions button').count();
  assert.equal(iframeButtons,2);
  await page.frameLocator('#preview-frame').locator('.ycet-editor-actions .ycet-editor-action').nth(0).click();
  await page.waitForFunction(()=>!document.querySelector('#property-card').classList.contains('hidden'));
  // 卡片打开时再次点击「属性」按钮收起卡片，再点一次重新打开。
  await page.frameLocator('#preview-frame').locator('.ycet-editor-actions .ycet-editor-action').nth(0).click();
  await page.waitForFunction(()=>document.querySelector('#property-card').classList.contains('hidden'));
  await page.frameLocator('#preview-frame').locator('.ycet-editor-actions .ycet-editor-action').nth(0).click();
  await page.waitForFunction(()=>!document.querySelector('#property-card').classList.contains('hidden'));
  checks.push({propertyToggle:'passed'});
  // 卡片悬浮在画布内、不占布局宽度。
  const cardPosition=await page.locator('#property-card').evaluate(e=>getComputedStyle(e).position);
  assert.equal(cardPosition,'fixed');
  // 拖动卡片标题栏改变位置。
  const before=await page.locator('#property-card').boundingBox();
  await page.mouse.move(before.x+80,before.y+18);await page.mouse.down();await page.mouse.move(before.x-120,before.y+160,{steps:10});await page.mouse.up();
  const after=await page.locator('#property-card').boundingBox();
  assert(after.x<before.x-100,`card should move horizontally: ${before.x} -> ${after.x}`);

  // 不同视口下卡片内容不横向溢出、卡片在视口内。
  for(const [width,height] of [[1440,1000],[1280,720],[1000,640]]){
   await page.setViewportSize({width,height});await page.waitForTimeout(200);
   await page.locator('.inspector-scroll').evaluate(e=>e.scrollTop=0);
   const geometry=await page.locator('#property-card').evaluate(e=>{const box=e.getBoundingClientRect();const visible=[...e.querySelectorAll('input:not([type=file]),select,button')].filter(c=>c.getClientRects().length);return{inside:box.left>=0&&box.top>=0&&box.right<=innerWidth&&box.bottom<=innerHeight,scrollWidth:e.scrollWidth,width:e.clientWidth,overflow:visible.filter(c=>{const b=c.getBoundingClientRect();return b.left<box.left||b.right>box.right;}).map(c=>c.id)};});
   assert(geometry.inside,`property card bounds ${width}`);
   assert(geometry.scrollWidth<=geometry.width,`property card overflow ${width}`);
   assert.deepEqual(geometry.overflow,[],`property card controls overflow ${width}`);
   checks.push({width,height,card:'inside'});
  }
  await page.setViewportSize({width:1440,height:1000});

  // 属性控件、标签键盘与联动仍可用。
  await page.locator('#font-size').fill('28');await page.locator('#font-size').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#undo-changes').disabled===false);await hasStyle('fontSize','28px');
  await page.locator('#tab-design').focus();await page.keyboard.press('ArrowRight');assert.equal(await page.locator('#tab-content').getAttribute('aria-selected'),'true');await page.keyboard.press('Home');
  await page.locator('#radius-tl').fill('12');await page.locator('#radius-tl').press('Tab');await hasStyle('borderBottomRightRadius','12px');
  await page.locator('#undo-changes').click();await hasStyle('borderBottomRightRadius','4px');
  await page.locator('#link-size').click();await page.locator('#width').fill('300');await page.locator('#width').press('Tab');await hasStyle('height','50px');await page.locator('#undo-changes').click();

  // 批注：点击「批注」后直接在元素旁打开输入框；取消不新增，确认后写入草稿。
  await page.frameLocator('#preview-frame').locator('.ycet-editor-actions .ycet-editor-action').nth(1).click();
  await page.locator('#annotation-composer').waitFor();
  assert.equal(await page.locator('#annotation-dialog').evaluate(e=>e.open),false,'批注不再弹居中对话框');
  const composerBox=await page.locator('#annotation-composer').boundingBox();
  const elementBox=await preview.locator('#sample').boundingBox();
  assert(composerBox&&elementBox&&composerBox.y>0&&composerBox.x>0,'批注输入框出现在元素附近');
  await page.locator('#cancel-annotation-composer').click();
  await page.waitForFunction(()=>document.querySelector('#annotation-composer').classList.contains('hidden'));
  await page.frameLocator('#preview-frame').locator('.ycet-editor-actions .ycet-editor-action').nth(1).click();
  await page.locator('#annotation-composer').waitFor();
  await page.locator('#annotation-composer-copy').fill('标题需要更醒目');
  await page.locator('#confirm-annotation-composer').click();
  await page.waitForFunction(()=>document.querySelector('#annotation-composer').classList.contains('hidden'));
  checks.push({annotationComposer:'passed'});
  // 批注输入时会收起属性卡片；重新点「属性」继续属性回归。
  await page.frameLocator('#preview-frame').locator('.ycet-editor-actions .ycet-editor-action').nth(0).click();
  await page.waitForFunction(()=>!document.querySelector('#property-card').classList.contains('hidden'));
  assert.equal(await page.locator('#clear-modifications').isDisabled(),false);
  await page.locator('#font-size').fill('32');await page.locator('#font-size').press('Tab');await hasStyle('fontSize','32px');
  await page.locator('#reset-current').click();
  await hasStyle('fontSize','24px');await hasStyle('borderTopLeftRadius','4px');
  assert(await page.locator('#undo-changes').isDisabled());
  assert.equal(await page.locator('#clear-modifications').isDisabled(),false,'reset keeps annotations');
  checks.push({resetCurrent:'passed',annotationKept:true});

  // 清空修改：清除当前页批注并还原组件属性，按钮与发送按钮回到初始禁用态。
  await page.locator('#clear-modifications').click();
  await hasStyle('fontSize','24px');
  await page.waitForFunction(()=>document.querySelector('#clear-modifications').disabled);
  assert(await page.locator('#undo-changes').isDisabled(),'undo cleared with modifications');
  assert(await page.locator('#send-ai').isDisabled(),'send disabled after clearing drafts');
  assert(await page.locator('#property-card').evaluate(e=>e.classList.contains('hidden')),'card closed after clear modifications');
  checks.push({clearModifications:'passed',annotationCleared:true,defaultsRestored:true});

  // 清空修改会收起属性卡片；重新选中元素并点“属性”继续后续回归。
  await preview.locator('#sample').click();
  await page.waitForFunction(()=>document.querySelector('#selected-name').textContent==='h2#sample');
  await preview.locator('.ycet-editor-actions .ycet-editor-action').nth(0).click();
  await page.waitForFunction(()=>!document.querySelector('#property-card').classList.contains('hidden'));

  // 顶栏发送：不弹居中变更包，右下角通知浮层可见；取消请求走确认。
  await page.locator('#font-size').fill('30');await page.locator('#font-size').press('Tab');
  await page.waitForFunction(()=>document.querySelector('#undo-changes').disabled===false);
  assert.equal(await page.locator('#send-ai').isDisabled(),false,'send enabled once drafts exist');
  await page.locator('#send-ai').click();
  await page.waitForFunction(()=>!document.querySelector('#request-status').classList.contains('hidden'));
  assert.equal(await page.locator('#request-dialog').evaluate(e=>e.open),false);
  await page.locator('#toast').waitFor({state:'hidden'});
  const cardStillVisible=!await page.locator('#request-status').evaluate(e=>e.classList.contains('hidden'));
  assert(cardStillVisible);
  await page.locator('#request-cancel').click();await page.locator('#confirm-dialog').waitFor();await page.locator('#confirm-action').click();
  checks.push({topbarSend:'passed',notification:'passed',dialogSuppressed:true});

  // 刷新页面：补入磁盘新增文件并清理磁盘已删除登记。
  const extra=path.join(dir,'prototype-demo_v2.html');fs.writeFileSync(extra,'<!doctype html><html lang="zh-CN"><body><p>新增</p></body></html>');
  const doomed=path.join(dir,'prototype-demo_v3.html');fs.writeFileSync(doomed,'<!doctype html><html lang="zh-CN"><body><p>待删</p></body></html>');
  await page.locator('#refresh-preview').click();
  await page.waitForFunction(()=>[...document.querySelectorAll('.file-row')].some(row=>row.textContent.includes('prototype-demo_v2.html')));
  fs.unlinkSync(doomed);
  await page.locator('#refresh-preview').click();
  await page.waitForFunction(()=>[...document.querySelectorAll('.file-row')].every(row=>!row.textContent.includes('prototype-demo_v3.html')),null,{timeout:8000});
  await page.waitForFunction(()=>{const toast=document.querySelector('#toast');return toast&&!toast.classList.contains('hidden')&&toast.textContent.includes('刷新');});
  checks.push({refreshAddsNew:true,refreshPrunesDeleted:true});

  // 重新加载恢复默认：浅色主题、文件栏折叠、属性卡片关闭。
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  await page.waitForFunction(()=>document.querySelector('#layout').classList.contains('sidebar-collapsed'));
  assert(await page.locator('#property-card').evaluate(e=>e.classList.contains('hidden')));
  assert.equal(fs.readFileSync(source,'utf8'),html);
  assert.deepEqual(errors,[]);
  const result={checks,floatingCard:true,cardDrag:true,propertyAndAnnotationButtons:true,resetCurrentOnlySelection:true,annotationKept:true,clearModifications:true,sendDisabledByDrafts:true,sidebarPressed:true,hoverTooltip:true,zoomResetByPercent:true,topbarSend:true,notification:true,refreshReconcile:true,hintsDismissible:true,defaults:true,sourceUnchanged:true,annotationComposer:true,canvasHintHover:true,propertyToggle:true,sidebarPinnedOnly:true,toolOrderSwapped:true,pageErrors:errors};
  fs.writeFileSync(path.join(output,'property-card-results.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result,null,2));
 }finally{if(browser)await browser.close();try{await fetch(url+'/api/shutdown',{method:'POST',headers:{'X-YCET-Token':token,'Content-Type':'application/json'},body:'{}'});}catch{}server.kill('SIGTERM');}
})().catch(error=>{console.error(error);process.exitCode=1;});
