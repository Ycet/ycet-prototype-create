# 功能三：原型制作

读取 shared-prototype-standards.md、shared-change-policy.md、prototype-types.md、shared-ui-authenticity.md 与 prototype-validation.md。完整需求与 UI 已确认后，先检查当前上下文的明确选型；缺失或冲突才问用户选择：

- A：静态原型页面 `<原型名称>_pages_vN.html`（首次 `_v1`）
- B：可交互原型 Demo `<原型名称>_demo_vN.html`（首次 `_v1`）
- C：无框架交互原型 Demo `<原型名称>_nonframe_vN.html`（首次 `_v1`）

原型名称优先使用用户提示词中已说明的原型／项目／App 名称（如“睡眠伴侣”），未说明时按需求概括一个简短名称（如“定时器”）；生成原型文件时通过 `--name` 传入，同一项目同类原型共用该名称。设计方向文件仍为 `design-direction_vN.html`。

需要提问时等待实际回答，不自动选择；已有明确回答直接沿用。已有标准原型普通修改沿用元数据类型，不重新选型。只生成所选类型；B/C 不要求静态中间产物。缺少页面逻辑时一次一问补齐并确认。已有明确结论不重复访谈。

## 执行

1. 列出页面 ID、内容、状态、导航关系、端口和资源。选择 C 时沿用已确认端口；缺失／冲突才补问，使用 nonframe 类型及 document/app 布局，不以设备框架尺寸限制页面。
2. 按变更策略识别目标文件及是否需版本确认，用户未答复时不得写入。新增迭代文件会生成下一个 `_vN` 文件名，并把同族旧版本归档到 prototype/outputs/backup/<固定类型目录>/（目录名保持 prototype-pages、prototype-demo、prototype-nonframe、design-direction 不变）；覆盖或工作台修改保持原文件名与版本。
3. 把全部页面写成直接 DOM fragment，CSS 用 :scope 定位页面根，JS 在 root 参数内查询，跨页使用 navigate(pageId)。页面内全部可见文字按 shared-ui-authenticity.md 写成真实产品文案：不写交互说明、功能解释、原型注释、占位内容或开发者提示；交互由按钮、卡片、标签、弹窗等真实 UI 承载。资源先归档再内联；展示壳按 presentation-design.md 复用已确认的 shellTheme／presentation，自动生成产品标题与分组导航，不生成页面数标签、页面说明或页面卡片描述。
4. 首次构建按 shared-prototype-standards.md 准备 JSON 并运行 scripts/build_prototype.py（create 必须用 `--name` 指定原型名称并生成 `<原型名称>_<类型>_v1.html`；iterate 写入成功后归档旧版本）。修改优先直接编辑现有源码；确需构建器时使用 --purpose modify，包括已交付原型后续创建新类型基名的转换任务；功能四首次生成目标文件使用 --mode create --purpose initial。iterate/overwrite 默认属于修改；仅用户明确要求验证才传 --validate。
5. 修改任务保存后直接进入交付，不运行额外守卫或验收。仅首次生成（含功能四首次生成目标文件）或用户明确要求测试时按 prototype-validation.md 执行；首次生成先在制作过程中运行 scripts/copy_audit.py 并处理 warning，再按原型验证检查页面、流程和视口；构建器已通过的守卫不重复运行。
6. 完成回复列文件（含版本号与旧版本备份位置）、类型、版本策略、资源、测试、文案检查结果与限制。不更新 EditLog，不自动启动工作台。

修改现有文件也可直接编辑其源码；保持元数据和稳定标识，完成修改后直接结束。不得从旧构建 JSON 覆盖工作台已经修改的内容。

选择 B 时必须遵守 `prototype-types.md` 的 Demo 滚动与缩放规则，包括长导航纵向滚动、右上角独立缩放、默认完整适配和右侧纵向滚动；全部 prototype-demo 迭代版本一致。
