# v5.2.0：原型文件命名改为「原型名称_类型_vN」

## 依据与修正

用户提出原型文件命名规范调整：

- `design-direction_v1.html` 及其迭代文件保持不变。
- `prototype-pages_v1.html`、`prototype-demo_v1.html`、`prototype-nonframe_v1.html` 改为 `<原型名称>_pages_v1.html`、`<原型名称>_demo_v1.html`、`<原型名称>_nonframe_v1.html`；原型名称优先取用户提示词中已说明的原型／项目／App 名称，未说明时按制作需求概括。迭代只改 `vN` 数字，前缀不变。
- 用户后续手动修改过原型名称前缀时，修改与迭代以改后名称为准；类型后缀必须严格对应实际类型，用户改错时也要在后续修改中纠正；用户只应改前缀与版本号数字。
- 历史版本仍按类型后缀放入 `backup/` 下的四个固定子文件夹（`prototype-pages`、`prototype-demo`、`prototype-nonframe`、`design-direction`），目录名保持不变。

排查确认：原构建器把所有产品原型固定命名为 `prototype-<类型>_vN.html`，`create` 无法接收原型名称，工作台与文档也按固定文件名描述；备份目录本来已按类型固定，可直接保留。

## 已落实

- 命名规则：设计方向仍为 `design-direction_vN.html`；三类产品原型为 `<原型名称>_pages_vN.html`、`<原型名称>_demo_vN.html`、`<原型名称>_nonframe_vN.html`，首次生成即 `_v1`，迭代只递增版本号。
- 原型名称来源：优先使用用户提示词中已说明的名称（如“睡眠伴侣”），未说明时按需求概括（如“定时器”）；由 `--name` 传入，名称经过控制字符与 `\ / : * ? " < > |` 校验，最长 40 个字符。
- 构建器 `build_prototype.py`：新增 `clean_prototype_name()`、`parse_artifact_name()`、`discover_families()`，重构 `output_path()` 与 `archive_versions()`；`--mode create` 必须 `--name`，同名同类型文件族已存在时报错；`--mode iterate` 自动续号，存在多个同类型文件族时必须用 `--target` 指定；`--mode overwrite` 保持目标文件名与版本。
- 手动改名：迭代／覆盖时以文件名中的原型名称前缀为准；类型后缀与实际类型不一致时自动纠正为本次实际类型；版本号以被改名文件中的 `vN` 为基准继续递增，避免改错后缀后从 v1 重来。
- 备份目录：归档仍进入 `prototype/outputs/backup/prototype-pages|prototype-demo|prototype-nonframe|design-direction/`，四个目录名不随原型名称变化；归档文件保留其当时的文件名。
- 旧命名兼容：`prototype-pages_vN.html` 等旧命名、无后缀基名与 `-vN` 写法继续可读，迭代沿用旧族名，不批量重命名存量项目。
- 文档与评估：`SKILL.md`、`docs/function-3-prototype-production.md`、`docs/shared-prototype-standards.md`、`docs/shared-change-policy.md`、`docs/prototype-validation.md`、`scripts/copy_audit.py` 示例、两份 README 同步新命名；`evals/evals.json` 升到 48 个场景，新增“按用户给定名称命名”和“手动改名后迭代并纠正类型后缀”两个案例。
- 校验与测试：`validate_skill.py` 增加命名实现、四个固定备份目录、各文档命名同步检查；`test_versioning_v426.py` 重写为 18 个命名与归档用例；`test_prototype_v4.py`、`test_prototype_v42.py`、`test_nonframe_v41.py` 及全部浏览器测试夹具改用新命名。
- 版本同步：`VERSION`、`SKILL.md` 标题、前端版本常量、构建器元数据、评估文件、校验脚本与两份 README 均为 5.2.0。

## 轻量化边界

- 不做存量项目批量改名：已有 `prototype-pages_vN.html` 等文件保持原名，迭代时沿用旧族名；需要新命名的项目请在后续新建或手动改名后继续。
- 名称只做安全字符与长度校验，不做拼音化、截断或去重；重名由用户决定，构建器只在同名同类型族已存在时拒绝 create。
- 三类产品原型共用同一原型名称由调用流程保证，构建器不跨类型校验名称一致性。
- 工作台没有重命名入口；用户在系统文件管理器中改名后，工作台以磁盘文件名称为准，刷新文件栏即可看到。
- 类型后缀纠正只发生在构建器 iterate／overwrite 路径；直接手改 HTML 内容不涉及重命名。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| Python：原型、工作台、非框架、v4.2、主题、展板、文案、命名归档 | 14 + 44 + 7 + 16 + 6 + 6 + 10 + 18 = 121 项通过 |
| Chrome：属性卡片与工作台 v5 | 浮动卡片、拖拽、属性与批注按钮、恢复默认、清空修改、发送置灰、侧栏固定态、悬停提示、缩放复原、顶栏发送、通知、刷新对账、画布说明图标、批注输入框、属性卡片开关、工具顺序，全部通过且无 pageerror |
| Chrome：工作台 v4.2.2 | 颜色事务、撤回、边框补线、文件栏默认折叠与边缘临时展开、主题隔离、恢复默认、源文件保护通过 |
| Chrome：旧工作台 v4 | `test_workbench_v4.cjs` 通过（使用新命名样例 定时器_pages_v1.html）；`test_preview_priority_v4.cjs` 3 例通过 |
| Chrome：运行时与非框架 | `test_runtime_v4.cjs` Chrome 4 项通过；`test_nonframe_v41.cjs` Chrome 16 项通过 |
| Chrome：主题与展板 | 主题 8 个页面、展板 8 个页面通过，无网络请求、无 pageerror |
| 浏览器覆盖 | Edge、Firefox、WebKit 在本机不可用，仅验证 Chrome |
| 静态检查 | `validate_skill.py` 通过 |
| 发布包 | `skill-outputs/ycet-prototype-create-v5.2.0.skill`：60 个文件，224,770 字节，ZIP 完整性通过，SHA-256 `69a70777899e2904e5223fc887e930ca1fa0026a554586ebe2b730089a2674ff` |
| 技能安装 | 已安装到 `~/.agents/skills/ycet-prototype-create`（v5.2.0，768K），与源码逐文件一致；安装副本 `validate_skill.py` 与 18 项命名测试通过；`~/.claude/skills` 符号链接同步指向；旧安装备份 `/tmp/ycet-skill-backup-5.1.3` |

## 未覆盖项

- Edge、Firefox、WebKit 运行环境不可用，只验证了 Chrome。
- 未进行 Agent 端到端行为评估，只更新了评估场景；不能声称模型在真实任务中一定按新命名执行。
- 未在真实用户项目的存量原型上执行改名或迁移演练；旧命名兼容与手动改名流程通过单元测试覆盖。
- 未在用户实际工作台进程上复测新命名文件的侧栏展示（文件栏本身不解析名称，只展示文件名）。
- 本地提交与标签已完成并推送 GitHub（2026-12-21）；本次网络直连 GitHub 失败，推送经本机系统代理 `127.0.0.1:7890` 完成。
