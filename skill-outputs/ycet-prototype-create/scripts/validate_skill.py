#!/usr/bin/env python3
"""v5 文档、框架与源代码一致性检查（命名规范 v5.2.0）。"""
import ast,json,re,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def main():
    errors=[]
    required=['docs/presentation-design.md','scripts/presentation.py','assets/presentation.css','scripts/shell_theme.py','assets/shell-theme.css','scripts/prototype_syntax.py','docs/workbench-request.md','docs/workbench-maintenance.md','docs/prototype-validation.md','assets/nonframe.css','VERSION','SKILL.md','agents/openai.yaml','docs/function-1-requirements.md','docs/function-2-ui-direction.md','docs/function-3-prototype-production.md','docs/function-4-existing-prototype-edit.md','docs/function-5-workbench.md','docs/shared-change-policy.md','docs/shared-prototype-standards.md','docs/shared-ui-authenticity.md','scripts/copy_audit.py','docs/shared-workbench-protocol.md','docs/prototype-types.md','scripts/build_prototype.py','scripts/prototype_document.py','scripts/prototype_guard.py','scripts/test_versioning_v426.py']
    for name in required:
        if not (ROOT/name).is_file():errors.append('缺少 '+name)
    if (ROOT/'VERSION').read_text().strip()!='5.2.1':errors.append('版本不匹配')
    version=(ROOT/'VERSION').read_text().strip()
    if ('v'+version) not in (ROOT/'SKILL.md').read_text():errors.append('入口版本不匹配')
    if "'skillVersion':'"+version+"'" not in (ROOT/'scripts/build_prototype.py').read_text():errors.append('元数据版本不匹配')
    m=json.loads((ROOT/'assets/frames/manifest.json').read_text())
    if m['schemaVersion']!=2:errors.append('Manifest 版本错误')
    for f in m['frames']:
        text=(ROOT/'assets/frames'/f['file']).read_text()
        if '{{CONTENT}}' not in text or '<iframe' in text or 'postMessage' in text:errors.append('框架契约错误 '+f['id'])
    for p in (ROOT/'scripts').glob('*.py'):ast.parse(p.read_text())
    for p in [ROOT/'SKILL.md',*(ROOT/'docs').glob('*.md')]:
        text=p.read_text()
        for name in re.findall(r'(?:docs/)?(?:function-[\w-]+|shared-[\w-]+|prototype-types|prototype-validation|workbench-request|workbench-maintenance)\.md',text):
            if not (ROOT/'docs'/Path(name).name).is_file():errors.append(f'{p.name} 悬空引用 {name}')
    for name in ['assets/workbench/app.js','assets/workbench/index.html','scripts/prototype_workbench.py']:
        if 'sync-pages' in (ROOT/name).read_text():errors.append('残留同步实现 '+name)
    ev=json.loads((ROOT/'evals/evals.json').read_text())
    if ev.get('version')!=version:errors.append('评估版本不匹配')
    if len(ev['evals'])<20:errors.append('行为场景覆盖不足')
    for name in ['docs/function-3-prototype-production.md','docs/function-5-workbench.md','docs/shared-workbench-protocol.md']:
        text=(ROOT/name).read_text()
        if 'prototype-validation.md' not in text:errors.append('缺少修改结束规则引用 '+name)
        if '修改后运行 prototype_guard.py' in text or '重新运行同一守卫' in text:errors.append('残留无条件修改验收 '+name)
    build=(ROOT/'scripts/build_prototype.py').read_text()
    if "_v1.html" not in build or 'archive_versions' not in build:errors.append('构建器缺少 _v1 命名或版本归档实现')
    # v5.2.0：产品原型改为「原型名称_类型_vN」，备份目录固定四个旧名。
    for marker in ['clean_prototype_name','parse_artifact_name','TYPE_SUFFIXES','BACKUP_DIRS','--name','--target']:
        if marker not in build:errors.append('构建器缺少 v5.2.0 命名实现：'+marker)
    for marker in ["'pages': 'prototype-pages'","'demo': 'prototype-demo'","'nonframe': 'prototype-nonframe'","'direction': 'design-direction'"]:
        if marker not in build:errors.append('备份目录必须固定为 '+marker)
    for name, marker in [('SKILL.md','<原型名称>_pages_vN.html'),('docs/function-3-prototype-production.md','<原型名称>_pages_vN.html'),('docs/shared-prototype-standards.md','<原型名称>_pages_vN.html'),('docs/shared-change-policy.md','<原型名称>_pages_vN.html')]:
        if marker not in (ROOT/name).read_text():errors.append('命名规范未同步 '+name)
    if 'design-direction_vN.html' not in (ROOT/'SKILL.md').read_text():errors.append('入口缺少设计方向固定命名')
    if 'backup/prototype-pages/' not in (ROOT/'docs/shared-prototype-standards.md').read_text():errors.append('文档缺少固定备份目录说明')
    workbench=(ROOT/'scripts/prototype_workbench.py').read_text()
    if 'is_output_backup' not in workbench:errors.append('工作台缺少 backup 判定实现')
    # v5.0.0：备份也登记并带 backup 标记；刷新支持双向对账
    if '"backup": is_output_backup' not in workbench:errors.append('工作台缺少 backup 登记标记')
    if 'prune_missing' not in workbench:errors.append('工作台刷新缺少双向对账实现')
    card=(ROOT/'assets/workbench/index.html').read_text()
    for marker in ['id="property-card"','id="send-ai"','id="refresh-preview"','id="reset-current"','id="topbar-tools"']:
        if marker not in card:errors.append('工作台缺少界面元素 '+marker)
    if 'id="collapse-inspector"' in card or 'class="inspector"' in card:errors.append('工作台仍保留右侧属性栏')
    # v5.1.0：移除独立工作台工具条，预览工具并入顶栏「发送给 AI」左侧。
    if 'workspace-toolbar' in card or 'id="current-path"' in card:errors.append('工作台仍保留独立工作台工具条')
    if card.index('id="topbar-tools"') > card.index('id="send-ai"'):errors.append('顶栏工具未放在发送按钮左侧')
    # v5.1.1：清空批注升级为清空修改；发送按钮移至主题右侧并按草稿置灰；缩放取消独立复原与精确输入。
    if 'id="clear-modifications"' not in card:errors.append('工作台缺少清空修改按钮')
    for legacy in ['id="clear-annotations"','id="zoom-reset"','id="zoom-input"']:
        if legacy in card:errors.append('工作台残留旧控件 '+legacy)
    if 'id="refresh-preview" class="toolbar-action"' not in card:errors.append('刷新页面按钮样式未与清空修改统一')
    if 'id="zoom-value" class="zoom-value" type="button" data-tooltip="复原缩放到 100%"' not in card:errors.append('缩放百分比按钮缺少复原提示')
    if not (card.index('id="toggle-theme"') < card.index('id="send-ai"') < card.index('id="shutdown-workbench"')):errors.append('发送按钮未放在主题切换与关闭按钮之间')
    if 'aria-pressed="false" aria-controls="sidebar"' not in card:errors.append('文件栏固定按钮缺少按下态属性')
    js=(ROOT/'assets/workbench/app.js').read_text()
    if 'showPropertyCard' not in js or 'resetCurrent' not in js:errors.append('工作台缺少属性卡片或恢复默认实现')
    if 'WORKBENCH_VERSION' not in js or 'applyConnectionStatus' not in js:errors.append('工作台缺少服务端版本握手')
    if 'WORKBENCH_VERSION = "'+version+'"' not in js:errors.append('前端版本常量与 VERSION 不一致')
    if 'if (state.propertyCardOpen) placePropertyCard' not in js:errors.append('属性卡片仍会在选中时自动打开')
    for marker in ['currentFileHasModifications','clearCurrentModifications','清空当前页面的批注','当前没有待发送的修改','点击后立即收起提示气泡','row.dataset.tooltip = file.name','button.setAttribute("aria-pressed", String(!state[collapsedKey]))']:
        if marker not in js:errors.append('工作台缺少 v5.1.1 交互实现：'+marker)
    if 'els.zoomInput' in js or '#zoom-reset' in js:errors.append('工作台残留缩放复原或精确输入实现')
    # v5.1.2：选择元素与刷新页面互换位置；属性卡片可再次点击收起；文件栏提示立即显示。
    if not (card.index('id="select-mode"') < card.index('id="refresh-preview"')):errors.append('选择元素按钮未放到刷新页面左侧')
    if 'if (reopening) hidePropertyCard(); else showPropertyCard(message.selection)' not in js:errors.append('属性按钮缺少再次点击收起实现')
    if 'target.matches(".file-row, .group-row")' not in js:errors.append('文件栏悬停提示未改为立即显示')
    # v5.1.3：批注改为元素旁浮动输入框；画布右下角改为半透明鼠标图标，悬停显示操作说明。
    for marker in ['id="annotation-composer"','id="annotation-composer-copy"','id="confirm-annotation-composer"','id="cancel-annotation-composer"']:
        if marker not in card:errors.append('工作台缺少批注浮动输入框 '+marker)
    for legacy in ['id="canvas-hints"','id="canvas-hint-dismiss"']:
        if legacy in card:errors.append('工作台残留旧画布提示 '+legacy)
    for marker in ['id="canvas-hint"','id="canvas-hint-icon"','id="canvas-hint-popover"']:
        if marker not in card:errors.append('工作台缺少画布说明图标 '+marker)
    for marker in ['showAnnotationComposer','confirmAnnotationComposer','placeAnnotationComposer','selection?.element?.rect']:
        if marker not in js:errors.append('工作台缺少 v5.1.3 交互实现：'+marker)
    if 'serverVersion' not in workbench:errors.append('工作台状态接口缺少服务端版本')
    if 'SKILL_VERSION' not in workbench:errors.append('工作台缺少服务端版本常量')
    if 'backup/<' not in workbench and 'parts[1] == "backup"' not in workbench:errors.append('工作台缺少备份分组实现')
    runtime=(ROOT/'assets/workbench/preview-runtime.js').read_text()
    if 'property-request' not in runtime:errors.append('预览运行时缺少属性请求事件')
    for name in ['docs/shared-change-policy.md','docs/shared-prototype-standards.md','docs/function-3-prototype-production.md','docs/function-5-workbench.md']:
        if 'backup' not in (ROOT/name).read_text():errors.append('缺少版本备份规则 '+name)
    entry=(ROOT/'SKILL.md').read_text()
    if 'shared-ui-authenticity.md' not in entry:errors.append('入口缺少文案真实性规范引用')
    if 'copy_audit.py' not in entry:errors.append('入口缺少文案审查脚本引用')
    # frontmatter 必须是标准 --- 分隔，转义或缺失会让 DSH 等宿主跳过该技能
    entry_lines=entry.splitlines()
    if not entry_lines or entry_lines[0].strip()!='---':errors.append('SKILL.md frontmatter 起始行必须为 ---')
    else:
        try:
            end=entry_lines.index('---',1)
        except ValueError:
            end=0;errors.append('SKILL.md frontmatter 缺少结束行 ---')
        fm='\n'.join(entry_lines[1:end])
        if not re.search(r'^name:\s*ycet-prototype-create\s*$',fm,re.M):errors.append('SKILL.md frontmatter name 无效')
        if not re.search(r'^description:\s*\S+',fm,re.M):errors.append('SKILL.md frontmatter description 为空')
    for name in ['scripts/build_prototype.py','scripts/presentation.py','assets/presentation.css']:
        text=(ROOT/name).read_text()
        for copy in ['交互演示','静态原型 ·','选择页面浏览原型','页面中的操作保留演示状态','ycet-nav-hint','ycet-card-description']:
            if copy in text:errors.append('残留演示性文案或样式 '+name+'：'+copy)
    for error in errors:print('[FAIL]',error)
    if not errors:print('[OK] v5 文档／代码／框架一致性检查')
    return bool(errors)
if __name__=='__main__':sys.exit(main())
