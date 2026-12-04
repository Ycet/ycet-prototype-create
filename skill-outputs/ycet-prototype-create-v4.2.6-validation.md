# v4.2.6：原型文件命名 `_vN` 与旧版本备份

## 依据与修正

用户要求调整 Skill 输出的原型文件命名与存档规则：

- 首次生成的文件名从 `prototype-pages.html`、`prototype-demo.html`、`prototype-nonframe.html`、`design-direction.html` 改为 `prototype-pages_v1.html`、`prototype-demo_v1.html`、`prototype-nonframe_v1.html`、`design-direction_v1.html`；版本后缀由 `-v2`、`-v3` 改为 `_v2`、`_v3`。
- 某个文件版本升级后，旧文件原样保存到 `<项目根>/prototype/outputs/backup/prototype-pages`、`backup/prototype-demo`、`backup/prototype-nonframe`、`backup/design-direction`；`prototype/outputs/` 根目录只保留最高版本。

v4.2.5 的构建器把无版本号基名当作 v1，后续写 `-vN.html`，且旧版本长期留在 outputs 根目录。仅修改文档无法保证行为一致，因此本版同时修改命名实现、归档逻辑、工作台扫描、校验脚本和测试。

## 已落实

- 命名：四种产物统一为 `<类型基名>_vN.html`，首次生成 `_v1`。构建器 `create` 不再生成无版本号基名；同族已有文件时仍返回“该类型已存在”错误，避免误覆盖。
- 版本计算：`artifact_version()` 解析 `_vN`，同时兼容旧命名 `-vN` 与无后缀基名（视为 v1）；`family_files()` 只扫描 `outputs/` 根目录，返回该文件族全部版本，按最大版本号加一生成下一版本，不填历史缺口。
- 归档：`iterate` 模式写入成功后，把同族旧版本移动到 `prototype/outputs/backup/<类型基名>/`，`outputs/` 根目录只保留新版本。归档失败时保留旧文件并输出 `UserWarning`，不回滚已经写入的新版本；`create` 与 `overwrite` 不移动旧文件。
- 旧命名兼容：存量项目的无后缀基名、`-vN` 文件仍可读取、覆盖和迭代。旧文件迭代时按同一文件族计算版本（如 `prototype-nonframe.html` 的下一版本为 `prototype-nonframe_v2.html`），旧文件随归档移入 backup；不批量重命名存量文件。
- 工作台：新增 `is_output_backup()`，扫描时排除 `prototype/outputs/backup/`，备份文件不登记为现行原型；设计方向、迭代版本与 outputs 根目录文件仍正常展示。
- 文档：`SKILL.md` 全局契约与完成段、`shared-change-policy.md`、`shared-prototype-standards.md`（新增“文件命名与版本备份（v4.2.6）”）、功能二／三／四／五、`shared-ui-authenticity.md`、`workbench-maintenance.md`、`verification.md` 均写明新命名、归档时机、覆盖与工作台修改不升版本、旧命名兼容。
- 版本同步：`VERSION`、`SKILL.md` 标题、构建器元数据、`validate_skill.py`、`shared-prototype-standards.md` 中的 `skillVersion` 均为 4.2.6；两份 README 更新版本徽章、输出文件名、迭代示例、命名与归档说明、目录树、发布命令与验证记录链接。
- `validate_skill.py` 新增守卫：构建器必须包含 `_v1.html` 命名与 `archive_versions`；工作台必须包含 `is_output_backup`；修改策略、原型标准、功能三、功能五文档必须包含 `backup` 规则；`scripts/test_versioning_v426.py` 进入必需文件清单。
- `evals/evals.json` 升至 46 条：现有场景版本同步为 v4.2.6，旧路径改为 `prototype-demo_v1.html`，工作台场景改为不显示 backup；新增首次 `_v1`＋迭代归档＋回复备份位置、旧基名兼容迭代两条场景。

## 轻量化边界

- 备份文件使用原名移动；若备份目录已存在同名文件（例如手工把旧版本重新放回 outputs 后再迭代），`os.replace` 会以当前旧版本覆盖同名备份。这是“备份只保留同名一份”的取舍，未引入时间戳目录或额外副本。
- 只有新增迭代文件触发归档。原地覆盖与工作台修改保持原文件名与版本，不产生备份；需要保留历史时仍由用户选择新增迭代文件。
- `validate_skill.py` 对命名与归档的检查是文本级存在性检查，不能证明任意运行时路径都正确；行为由 `test_versioning_v426.py` 的构建与工作台用例覆盖。
- 旧命名兼容仅覆盖无后缀基名与 `-vN`；其他自定义文件名不纳入文件族，仍按普通 HTML 处理，工作台测试中的自定义名称用例不变。
- 未对存量项目执行批量迁移或重命名，避免修改用户现有文件。

## 实际验证

| 检查 | 结果 |
| --- | --- |
| Python：原型、工作台、非框架、v4.2、主题、展板、文案、命名归档 | 14 + 42 + 7 + 16 + 6 + 6 + 10 + 9 = 110 项通过 |
| Chrome：展板与展示壳 | 两套风格 × 四类型 = 8 例通过；读取 `_v1` 文件；无网络请求、无 pageerror |
| Chrome：主题兼容 | 浅／深色 × 四类型 = 8 例通过；无网络请求、无 pageerror |
| Chrome：旧输入运行时 | 四类型通过；首次运行出现一次 80ms 等待下的 Demo 视口适配断言偶发失败，重跑通过 |
| Chrome：无框架 | 16 项检查通过；Edge、Firefox、WebKit 不可用，未验证其他引擎 |
| Chrome：工作台 | 扫描、同文件多页定位、样式草稿、撤回、请求指纹、源文件保护、同步移除通过；backup 不进入现行列表 |
| 命名归档用例 | 四类型首次 `_v1`、pages 连续迭代 v1→v2→v3 归档累积、demo 与 design-direction 各自独立编号并生成对应 backup 目录、旧基名迭代迁移、旧 `-vN` 原地覆盖保持文件名与版本 |
| Chrome：检查器与 v4.2.2 工作台 | 通过 |
| 兼容性 | `test_preview_priority_v4.cjs` 使用任意文件名，通过；旧命名与覆盖路径由 Python 用例覆盖 |
| 静态检查 | `validate_skill.py`、`git diff --check` 通过 |
| 发布包 | `skill-outputs/ycet-prototype-create-v4.2.6.skill`：60 个文件，204,767 字节，ZIP 完整性通过，SHA-256 `87885ffe21a2cbeed5d9f9bdde5beb448330161bbd36ebd0064f12ab48dc2bc4` |
| 技能发现 | 已安装到 `~/.agents/skills/ycet-prototype-create`（v4.2.6，704K）；安装副本 `validate_skill.py` 通过；DSH 的 `skill` 工具成功加载 v4.2.6 正文。旧版备份在 `~/.agents/skill-backups/ycet-prototype-create-v4.2.5-20261204-210009` |

## 未覆盖项

- Edge、Firefox、WebKit 运行环境不可用，只验证了 Chrome。
- 未进行 Agent 端到端行为评估，只新增评估场景；不能声称模型在真实任务中一定按新命名与归档执行。
- 源码与发布包已提交并推送 GitHub：`main` 提交 `c917f12`，附注标签 `v4.2.6` 指向同一提交。
