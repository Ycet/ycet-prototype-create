# 单文件原型契约 v4

生成或修改前读取 shared-change-policy.md，展示规则读取 prototype-types.md，页面文案读取 shared-ui-authenticity.md，任务结束规则读取 prototype-validation.md。设备规格唯一真源为 assets/frames/manifest.json（schemaVersion 2）。

## 目录

所有生成 HTML 位于 prototype/outputs/，按 `<原型名称>_pages_vN.html`、`<原型名称>_demo_vN.html`、`<原型名称>_nonframe_vN.html` 与 `design-direction_vN.html` 命名（原型名称取用户已说明的原型／项目／App 名称，未说明时按需求概括）；旧版本归档在 prototype/outputs/backup/<固定类型目录>/，outputs/ 根目录只保留最高版本。Spec 在 prototype/docs/Spec.md；原图、图标、字体保留 prototype/assets/ 归档。运行时仅依赖 HTML 本身，不读素材目录、Spec 或 Skill 路径。取消自动 EditLog，保留历史日志。

## 构建输入与命令

脚本接受已确认并规范化的 JSON，不自动迁移任意复杂旧源码。旧输入由功能四先分析并重构。

```json
{
  "type": "demo",
  "title": "产品演示",
  "frameId": "iphone-15-pro",
  "productPort": "ios",
  "initial": "home",
  "shellTheme": {"background":"#edf4f2","surface":"#ffffff","text":"#183a35","muted":"#526d67","accent":"#147d64","onAccent":"#ffffff","border":"#c5d8d2","radius":"12px","fontFamily":"system-ui, sans-serif","colorScheme":"light"},
  "pages": [
    {"id":"home","label":"首页","html":"<button data-ycet-nav-target=\"detail\">详情</button>","css":":scope button { color: #2563eb; }","js":""},
    {"id":"detail","label":"详情","html":"<h1>详情</h1><button data-ycet-back>返回</button>","css":"","js":""}
  ]
}
```

```sh
python <skill>/scripts/build_prototype.py --input <JSON> --prototype-dir <项目>/prototype --mode create --name <原型名称>
python <skill>/scripts/prototype_guard.py <项目>/prototype/outputs/定时器_demo_v1.html
```

mode 为 create／iterate／overwrite；create 必须提供 `--name`，生成 `<原型名称>_<类型>_v1.html`，同名同类型族已有文件时报错；iterate 生成下一个 `_vN` 并在写入成功后把旧版本移入 `outputs/backup/<类型基名>/`；overwrite 必须显式 --target <现有文件名> --expected-sha <修改前摘要>，保持原路径与版本不变。iterate 仅在用户已选择新增版本后使用。不能用过期 JSON 覆盖工作台已修改的 HTML；现有 HTML 是编辑事实来源。

pages 为全部页面片段，type 为 pages／demo／nonframe／direction。direction 必须一页，directionHtml 放设计组件说明。资源引用以 prototype 根为基准，构建时内联；构建器不访问网络，远程资源先获取并归档。

## 页面与脚本

每页直接 section[data-ycet-page-id]；页面 ID 唯一且 ASCII kebab-case。元素使用稳定 data-ycet-element-id，修改时保留。DOM id、SVG id、aria 引用、动画名应在页面间唯一；不把多个完整 HTML 文件直接拼接。

CSS 使用 :scope 表示页面根，每个选择器限定页面根。JS 通过 root 查询当前页，navigate(pageId) 执行业务导航；不要操作全局 document/window，不动态请求网络。静态类型的 navigate 无效，只保留页内交互。复杂脚本须先由 Agent 重构为页面闭包，不能删除业务后声称完成。

带框架类型固定元素相对页面根定位；nonframe 使用实际视口或产品局部容器，不继承框架的 contain/裁切。弹窗和滚动限于所属页面。隐藏页退出焦点与无障碍遍历。B/C 导航使用同文档 hash 历史，目标仅在当前注册表内。非法目标保留当前页并报告。

## 设备与展示

Manifest 决定 logicalViewport、preview、safeArea、defaultColumns。iPhone／Android／iPad／Web／Desktop 按 routing 映射，微信小程序默认 iPhone，明确 Android 宿主才覆盖。

设备框架作为构建时内联片段，保留系统 UI。产品不要重复绘制状态栏／Home Indicator；nonframe 不使用设备模板、固定逻辑尺寸或仿真系统栏；产品自己的导航／标题栏保留。框架中的 {{CONTENT}} 在构建时替换为实际页面 DOM，不做运行时文件加载。

所有显式滚动容器标记 data-ycet-scroll；Chrome／Edge／Firefox 隐藏原生滚动条但保留必要滚动。卡片外层与页内滚动职责分离。

## 内容图与离线

内容图与图标分开归档；保留原有严格语义→大类→真实图片兜底的匹配顺序，降级如实报告，不用灰占位或图标冒充内容图。图片原型保留原位图，固定区边界需确认。

CSS、JS、图片、srcset、SVG、图标、字体均内联；网络 URL 仅可作为不执行的溯源信息。自定义字体要内嵌，或使用已确认系统字体栈。禁止 iframe/srcdoc/object/embed 页面嵌套、外部 CSS/JS、动态接口和路径依赖。真实后端需明确为本地演示数据，无法实现时说明，不静默降级。

仅首次生成或用户明确要求此项验收时：复制单个 HTML 到含中文和空格的空目录，以 file:// 并断网逐页验证。修改完成即结束，不追加该步骤。机械检查不代表浏览器验收，更不能代表手机真机结果。

## 文件命名与版本备份（v5.2.0 起）

- 设计方向固定为 `design-direction_vN.html`，首次生成 `_v1`，独立编号。
- 三类产品原型为 `<原型名称>_pages_vN.html`、`<原型名称>_demo_vN.html`、`<原型名称>_nonframe_vN.html`。原型名称优先取用户提示词中已说明的原型／项目／App 名称（如“睡眠伴侣的定时器 app”取“睡眠伴侣”），未说明时按需求概括一个简短名称（如“定时器”）；名称经过安全字符校验，不能包含 `\ / : * ? " < > |`。生成时由 `--name` 传入，三个原型类型共用同一名称。
- 每个文件族独立编号；从旧文件新建迭代取该族最大号加一，不填历史缺口；迭代只改版本号 `vN`，前缀不变。
- 用户手动改过前缀时，后续修改与迭代以改后的原型名称为准；若类型后缀被改错（如把 demo 文件改成 `_pages`），后续修改时按本次实际类型纠正后缀，并以文件中的 `vN` 为基准继续递增。用户只应手动修改前缀与版本号数字。
- 只有新增迭代文件（iterate）会升级版本。新版本写入成功后，同族旧版本原样移动到 `prototype/outputs/backup/<固定类型目录>/`：`backup/prototype-pages/`、`backup/prototype-demo/`、`backup/prototype-nonframe/`、`backup/design-direction/`。这四个备份目录名不随原型名称变化；移动失败时保留旧文件和警告，不回滚已写入的新版本。
- overwrite 与工作台原文件修改保持版本号，通常不移动备份。构建器在 overwrite 纠正文件名中的类型后缀时，将旧文件移入对应备份目录。
- 实际产生备份后，按 [备份更新日志](shared-change-policy.md#备份更新日志) 完成对应目录的 `CHANGELOG.md`，包括构建器归档后的语义摘要与历史补录。
- 旧命名兼容：`prototype-pages_vN.html`、`prototype-demo_vN.html`、`prototype-nonframe_vN.html` 以及无后缀基名、`-vN` 写法继续可读，迭代沿用旧族名，不强制批量重命名存量项目。
- 命令要点：`--mode create` 必须 `--name <原型名称>`；`--mode iterate` 在存在多个同类型文件族时用 `--target <现有文件名>` 指定要迭代的文件；`--mode overwrite` 必须 `--target` 与 `--expected-sha`。构建器会拒绝把目标改写到 `outputs/` 根目录之外。
- 工作台登记 `prototype/outputs/backup/` 中的版本备份并标注“备份”，备份不参与同族版本计算与迭代取号；外部只读来源与工作台上传草稿都不进入 outputs 根目录。

## 页面文案（v4.2.5）

产品页面内全部可见文字按 shared-ui-authenticity.md 写成真实 App 的最终产品文案。构建器不再为展示壳生成“静态原型 · N 个页面”“交互演示”“选择页面浏览原型”“页面中的操作保留演示状态”等说明，也不再渲染 pages[].description 页面说明；该字段仅为旧输入兼容而接受，传入后忽略。pages[].label 是页面标题，pages[].group 是导航分组名（未提供时不显示分组标题），presentation.summary 只放一句产品定位短句。设计方向展板自身的色板用途、字体样本与组件说明可以解释设计决策，但展板内 pages 的首页预览和组件片段仍必须是真实产品文案。首次生成或用户明确要求时可用 scripts/copy_audit.py 扫描产品页面可见文字，warning 逐条改写或确认属于真实业务提示。

## 工作台边界

只有功能五启动工作台。编辑器宿主 iframe 是预览工具，不属于原型交付物；响应注入不得写进源 HTML。工作台图片先上传为草稿，执行请求时归档并内联。完成回复记录实际修改，不写 EditLog。


## 无框架构建与修改用途

C 使用 type=nonframe，必须指定有效 productPort；frameId 可省略，残留值会提示并忽略。支持 ios/iphone/android/mobile-h5/h5/wechat-mini-program、ipad/tablet、web/desktop/desktop-app/windows/macos 等 Manifest routing 端口。未知端口先澄清。元数据 frame=null，skillVersion=5.0.0，schemaVersion 仍为 1。

页面可选 layout=document（默认，自然长页面）或 app（占满视口，内部滚动）。app 的直接子节点 data-ycet-scroll 自动占据剩余高度，固定头尾为其兄弟节点；嵌套布局自行提供 min-width/min-height:0 和滚动区域。page CSS 不得把根重新固定为设备尺寸。图片按比例适宽；热区坐标跟随同一图片容器。

```json
{"type":"nonframe","productPort":"web","initial":"home","pages":[{"id":"home","layout":"document","html":"<h1>首页</h1>","css":"","js":""}]}
```

写入 mode 与任务 purpose 分开：create 默认 initial；iterate/overwrite 默认 modify。已交付目标原型后续转成新类型文件名即使使用 create，也必须传 --purpose modify。功能四首次基于 HTML／图片生成目标文件使用 create 和 --purpose initial，保留首次交付验收。修改模式不自动调用 audit；--validate 仅用于用户明确要求的验收。输入、资源内联和原子写入保护始终保留；命令返回文件路径表示写入成功，不等于浏览器验收通过。

旧 type=mobile 输入作为兼容别名转为 nonframe 并提示，需明确有效端口；旧 HTML 元数据仍可由守卫读取。历史 mobile 文件不改名、不占用 nonframe 编号。旧源码的局部修改直接编辑，不从旧 JSON 重建覆盖。


## 展示壳与产品风格（v4.2.5）

生成外围展示壳时读取 presentation-design.md，复用内置展板和导航结构，不必重新编写通用布局。

新生成 design-direction、prototype-pages、prototype-demo 时，外围页面背景、导航及选中态、页面标题、方向说明和缩放工具栏沿用产品的配色、字体、圆角与阴影。功能二先从当前设计方向提取一份 shellTheme；功能三复用已确认方向的同一份参数，避免各文件另选一套浅灰／蓝色风格。若手工编写 HTML，也遵守此视觉一致性要求。C 无框架只为辅助菜单／抽屉套用参数，不增加展示壳或限制产品视口。

构建输入 shellTheme 的必填项为 background、surface、text、muted、accent、onAccent（页面背景、面板、正文、次级文字、强调色、强调色上文字）。颜色接受 #RGB、#RGBA、#RRGGBB 或 #RRGGBBAA。可选项：

| 字段 | 用途／默认 |
| --- | --- |
| border | 分隔线；默认 muted |
| activeBackground、activeText | 导航选中态；默认 accent、onAccent |
| fontFamily、headingFontFamily | 已确认的字体栈；默认系统字体、与正文字体相同 |
| radius | 控件圆角；默认 8px，接受非负 px/rem/em 或 0 |
| shadow | 面板阴影；默认 none，或 2–4 个带单位长度加十六进制颜色，如 0px 4px 18px #c5d8d2 |
| colorScheme | 控件浅／深色；light（默认）或 dark，按产品主题指定 |

直接复用产品设计变量的最终值，不让脚本猜测任意 CSS；同一文件有多种页面主题时采用已确认的品牌主主题，导航切页不自动换肤。核对选中态、正文和背景的可读性。字体遵守内联资源契约：参数只指定字体栈，不会自动下载或嵌入字体；沿用已内嵌的字体，或使用已确认系统回退字体。方向说明中的内联样式也应使用同一组设计参数。

构建器内联 shell-theme.css，将解析后的参数保存到元数据 shellTheme，不增加运行时文件请求或依赖。参数仅控制外壳装饰，不调整设备模板／系统栏、产品 CSS、业务 DOM、布局尺寸、导航、缩放和滚动逻辑，也不改变工作台独立主题。为兼容旧构建输入，省略 shellTheme 时保留原默认样式；这不是新产物的默认设计策略。局部修改旧原型时保留原风格，只有新建或用户要求风格同步／重设计时才补充，禁止从旧 JSON 重建覆盖工作台编辑。
