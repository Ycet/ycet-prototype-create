# v4.2.5：UI 文案真实性与展示壳去演示化

## 依据与修正

用户要求：通过该 Skill 制作或修改的原型页面必须是真实商业 App 的最终产品界面，而不是原型演示页、设计说明页或交互教学页；禁止解释性／注释性文案、演示性引导和非真实产品 UI 元素；交互必须由真实 UI 承载；输出前逐页审查可见文字。

v4.2.4 的构建器本身在展示壳中硬编码了「静态原型 · N 个页面」「交互演示」「选择页面浏览原型／页面中的操作保留演示状态」等演示文案，并把 `pages[].description` 渲染为页面卡片说明；各功能文档也没有文案真实性约束和审查步骤。仅靠 Agent 自觉无法稳定满足要求，因此本版同时修改规范、生成器、校验脚本和测试。

## 已落实

- 新增 `docs/shared-ui-authenticity.md`：真实产品界面边界、六类禁止文案（交互说明／功能解释／原型注释／占位内容／开发者提示／演示引导）、允许保留的辅助文案、违禁写法到真实写法对照、输出前审查步骤、用户明确要求时的例外记录，以及与「修改完成即结束」的关系（文案审查属于制作步骤，不是修改后的追加验收）。
- `SKILL.md` 全局契约要求生成／修改产品页面前读取该规范，首次生成或用户明确要求时运行 `copy_audit.py`；功能二至五、原型标准、展示设计、修改策略、验证边界均接入对应规则。全站清理说明性文案按全页修改处理，需先确认版本策略。
- 构建器去演示化：展示壳不再输出页面数标签、「交互演示」标签、导航提示语、页面用途说明和卡片描述；静态页只显示产品标题与页面标题，Demo 只显示产品标题、定位短句与有值时的分组导航；工具栏 ARIA 改为中性描述。`design-direction.html` 作为设计确认展板保留自身说明，但首页预览与组件样本要求真实产品文案。
- 新增 `scripts/copy_audit.py`：只读扫描 `section[data-ycet-page-id]` 产品页面节点内的可见文字、placeholder 与按钮 value，跳过展示壳与脚本样式；按交互说明、功能解释、原型注释、占位内容、开发者提示五类输出 warning，另列「请注意」等仅需人工确认的可疑词；有命中返回 1，无产品页面节点返回 `[SKIP]` 并提示人工审查。
- 新增 `scripts/test_ui_copy_v425.py`（10 项）：干净文案、五类命中、展示壳忽略、placeholder／value 扫描、展板说明板外忽略、可疑词只提示、CLI 退出码、构建产物无禁用文案与样式、`description` 兼容但不渲染。
- 版本同步：`VERSION`、`SKILL.md`、`build_prototype.py` 元数据、`validate_skill.py`、`shared-prototype-standards.md`、`evals.json` 均为 4.2.5；两份 README 更新版本徽章、目录树、发布命令、文档索引与验证记录链接。
- `validate_skill.py` 新增回归守卫：入口必须引用新规范与审查脚本；`build_prototype.py`、`presentation.py`、`presentation.css` 不得残留演示文案或对应样式；`SKILL.md` frontmatter 必须是标准 `---` 分隔且 name／description 有效。
- 修复仓库 `SKILL.md` frontmatter 分隔符被转义为 `\---` 的历史问题（自 260925 提交起存在）。DSH 等宿主会因此跳过整个技能，表现为「unknown or no longer available」；修复后重新打包，`validate_skill.py` 通过。
- `evals/evals.json` 增至 44 条，新增真实文案＋真实交互、局部清理说明文字、用户明确要求演示元素三类场景；旧场景版本号同步为 4.2.5。

## 轻量化边界

`copy_audit.py` 是启发式文本审查，只能覆盖已列出的写法，不能替代对业务文案真实性的逐页人工判断；命中的是 warning，不是阻断式断言。文案审查不改变「修改保存后直接结束」的规则，也不会在普通局部修改后自动追加浏览器验收。设计方向展板作为设计确认交付物保留解释性说明，但其产品预览与组件样本仍按真实文案要求。未新增运行时依赖、在线模板、字体下载或轮询。

本次未进行 Agent 端到端行为评估，只添加了评估场景；不能声称模型在真实任务中一定不会生成解释性文案。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| Python：原型、工作台、非框架、v4.2、主题、展板、文案契约 | 14 + 42 + 7 + 16 + 6 + 6 + 10 = 101 项通过 |
| Chrome：展板与展示壳 | 两套风格 × 四类型 = 8 例通过；含保存反馈、折叠、导航、历史、缩放与离线 |
| Chrome：主题兼容 | 浅／深色 × 四类型 = 8 例通过；无网络请求、无 pageerror |
| Chrome：旧输入运行时 | 四类型通过 |
| Chrome：无框架 | 16 项检查通过；Edge、Firefox、WebKit 不可用，未验证其他引擎 |
| Chrome：工作台与检查器 | 工作台扫描／同文件多页／草稿／撤回／请求指纹／源文件保护、检查器与 v4.2.2 工作台回归通过 |
| 生成结果抽查 | 静态页与 Demo 截图确认无页面数标签、无演示标签、无导航提示语、无页面说明 |
| 发布 | `validate_skill.py`、`git diff --check`、ZIP 完整性及源码一致性通过；59 个文件，199,492 字节 |
| 发布包 | `skill-outputs/ycet-prototype-create-v4.2.5.skill`，SHA-256 `828ed70c0da38994406e18f47f187210ffb31fe20a0b20f1ae44996f79aa2e90` |
| 技能发现 | 安装到 `~/.agents/skills/ycet-prototype-create` 后，DSH 的 `skill` 工具成功加载 v4.2.5 正文，路由与文案契约生效；旧版安装副本备份在 `~/.agents/skill-backups/ycet-prototype-create-v4.2.4-20261202-143014` |

验证样本保存在 `skill-outputs/ycet-prototype-create/test-artifacts/`（过程目录，未纳入发布包）；v4.2.5 已安装到 DSH 用户技能目录，frontmatter 修复与重新打包已提交并连同标签 `v4.2.5` 推送至 GitHub（提交 `8b94b81`），旧版发布包与安装副本均保留。

## 可直接查看的样本

- [静态页截图](ycet-prototype-create/test-artifacts/presentation-425/journal-pages.png)
- [Demo 截图](ycet-prototype-create/test-artifacts/presentation-425/journal-demo.png)
- [展板浏览器结果](ycet-prototype-create/test-artifacts/presentation-425/presentation-results.json)
- [主题兼容结果](ycet-prototype-create/test-artifacts/theme-425/shell-results.json)
