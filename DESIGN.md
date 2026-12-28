---
name: Prompt Kit
description: 深色的中文 AI 指令知识库与多模型试用工作台
colors:
  canvas: "#050508"
  surface: "#0c0e14"
  surface-hover: "#131722"
  input: "#161b26"
  border: "#242832"
  border-strong: "#3a4351"
  border-control: "#5f6b7a"
  text: "#f8fafc"
  muted: "#94a3b8"
  faint: "#8492a6"
  primary: "#00e5ff"
  primary-hover: "#80f0ff"
  on-primary: "#06131a"
  success: "#00ff87"
  warning: "#ffb300"
  danger: "#ff7871"
typography:
  display:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, PingFang SC, sans-serif"
    fontSize: "2.5rem"
    fontWeight: 700
    lineHeight: 1.2
  page-title:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, PingFang SC, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, PingFang SC, Microsoft YaHei, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.4
  caption:
    fontSize: "0.6875rem"
    lineHeight: 1.4
  code:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "0.875rem"
    lineHeight: 1.65
rounded:
  small: "0.25rem"
  compact: "0.375rem"
  control: "0.5rem"
  card: "0.75rem"
  overlay: "1rem"
  pill: "9999px"
spacing:
  "025": "0.125rem"
  "050": "0.25rem"
  "075": "0.375rem"
  "100": "0.5rem"
  "150": "0.75rem"
  "200": "1rem"
  "250": "1.25rem"
  "300": "1.5rem"
  "400": "2rem"
  "500": "2.5rem"
  "600": "3rem"
  "800": "4rem"
  "1000": "5rem"
components:
  button:
    backgroundColor: "{colors.text}"
    textColor: "{colors.canvas}"
    rounded: "{rounded.control}"
    typography: "{typography.body}"
    height: "2.5rem"
  button-accent:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.on-primary}"
    rounded: "{rounded.control}"
    height: "2.75rem"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.card}"
    padding: "{spacing.250}"
  input:
    backgroundColor: "{colors.input}"
    textColor: "{colors.text}"
    rounded: "{rounded.control}"
    height: "2.5rem"
---

## Overview

Prompt Kit 的访客要快速找到、评估和复用指令，登录用户要配置模型并试用，管理员要编辑和发布。核心界面面向中文读者，同时呈现中英混排、代码和长指令。采用 **Atlassian Design System** 的 Web 栅格、间距、语义色和层级方法。通过现有 React、Vite、Tailwind 和 CSS 实现，品牌用 Prompt Kit 原有的深色、青色和字体。

### 六套官方体系比较

| 体系 | 官方规范中的做法 | 对 Prompt Kit 的适配判断 |
| --- | --- | --- |
| Apple Human Interface Guidelines | 用安全区、布局引导与尺寸类别适配设备。通过 Dynamic Type、语义颜色和材料组织内容和控件。 | 提供了清晰的阅读与自适应原则。当前界面需要跨浏览器共用一套明确的 Web 栅格和 Spacing Token。 [布局](https://developer.apple.com/design/human-interface-guidelines/layout) · [字体](https://developer.apple.com/design/human-interface-guidelines/typography) · [颜色](https://developer.apple.com/design/human-interface-guidelines/color) · [材料](https://developer.apple.com/design/human-interface-guidelines/materials) |
| Google Material Design 3 | 自适应列栅格与窗口宽度类别，按边距、内边距和间隔组织留白。使用类型角色、成对的前景与容器色，以及由色调或阴影表达的层级。 | 适合需要窗口大小类和多窗格模式的产品。Prompt Kit 的目录、阅读和工作台可直接对应 Atlassian 的三种栅格使用情境。 [栅格](https://m3.material.io/m3/pages/grids-spacing) · [间距](https://m3.material.io/m3/pages/spacing) · [文字](https://m3.material.io/styles/typography/overview) · [颜色](https://m3.material.io/styles/color/roles) · [层级](https://m3.material.io/styles/elevation/applying-elevation) · [窗口类别](https://developer.android.com/develop/ui/compose/layouts/adaptive/use-window-size-classes) |
| Microsoft Fluent 2 | 4px 为基础的全局间距，Web 常用 12 列。用相邻关系和对齐表达结构，并用全局、语义两层 Token 管理主题和多级阴影。 | 对生产力工具适配度高。Atlassian 的栅格直接提供该项目需要的窄阅读宽度和目录宽度。 [布局](https://fluent2.microsoft.design/layout) · [Token](https://fluent2.microsoft.design/design-tokens/) · [字体](https://fluent2.microsoft.design/typography) · [颜色](https://fluent2.microsoft.design/color) · [层级](https://fluent2.microsoft.design/elevation) |
| IBM Carbon | 以 8px 单元组织 2x Grid，结合列跨度、间距刻度、生产型和表现型字体及有层次的表面颜色。 | 适合高密度企业工具，特别是管理页。Prompt Kit 的公开目录和长文阅读也占主要使用路径，统一采用 Atlassian 的页面宽度和栅格。 [2x Grid](https://www.carbondesignsystem.com/building-blocks/foundations/2x-grid/overview) · [间距](https://carbondesignsystem.com/elements/spacing/overview/) · [字体](https://carbondesignsystem.com/elements/typography/overview/) · [颜色](https://carbondesignsystem.com/elements/color/usage/) |
| Atlassian Design System | 同时定义固定宽、固定窄、流式栅格。顶层容器对齐列，内部用间距 Token 对齐。8px 为基准，字体、颜色和表面使用语义角色。 | **选用。** 目录与工作台需要结构化扫描，公开详情需要限制行宽，表单需要稳定的间距和层级。规范覆盖这三类页面，也适合当前的 React 和 CSS 实现。 [栅格](https://atlassian.design/foundations/grid/) · [间距](https://atlassian.design/foundations/spacing/) · [字体](https://atlassian.design/foundations/typography/) · [颜色](https://atlassian.design/foundations/color/) · [层级](https://atlassian.design/foundations/elevation/) |
| Ant Design | 用 24 列和响应式栅格实现后台布局，用邻近、统一起点及表单对齐组织信息，主题由 Seed、Map、Alias 与组件 Token 定义。 | 与 React 和管理员界面契合。当前项目采用的宽度和分组更接近 Atlassian 的目录、文档与设置组合。 [栅格](https://ant.design/components/grid/) · [邻近](https://ant.design/docs/spec/proximity/) · [对齐](https://ant.design/docs/spec/alignment/) · [字体](https://ant.design/docs/spec/font/) · [阴影](https://ant.design/docs/spec/shadow/) · [主题](https://ant.design/docs/react/customize-theme/) |

## Colors

- `--bg` 是页面底色，`--surface` 是卡片，`--surface-hover` 是悬停面，`--surface-2` 用于输入框和内部工作面。用 `--border` 分隔普通容器，浮层可用 `--border-strong`。输入框边界用 `--border-control`，选中态使用主强调色。
- `--text` 用于标题和正文，`--text-muted` 用于辅助内容，`--text-faint` 用于占位符和补充信息。青色 `--primary` 用于链接、当前状态和试用操作。实心青色控件使用 `--ink` 作为前景。
- `--success`、`--warning`、`--danger` 分别表示成功、警告和错误，并配文字或图标。分类色用于分类标识。保留已存标签的内容颜色，给关键含义配文字，确保可辨读。
- 正常文字对比目标为 4.5:1，大字和关键控件边界为 3:1。键盘焦点使用青色轮廓或 `--focus-ring`，并保证边缘不被裁切。

## Typography

| 用途 | CSS Token | 字号和行高 |
| --- | --- | --- |
| 首页展示标题 | `--type-display` | 40px，1.2 |
| 页面标题 | `--type-heading-md` 至 `--type-heading-xl` | 24、28、32px，1.2–1.3 |
| 区块标题 | `--type-heading-sm` | 20px，1.3 |
| 正文与设置说明 | `--type-body`、`--type-body-large` | 14、16px，1.5 |
| 按钮标签、筛选器和元数据 | `--type-body`、`--type-label`、`--type-caption` | 14、12、11px，1.4–1.5 |
| 长段落与代码 | `--leading-reading` | 1.65，代码用 `--font-mono` |

字号用 rem。权重用 `--weight-regular`、`--weight-medium`、`--weight-semibold`、`--weight-bold`、`--weight-heavy`。按标题语义使用 H1、H2、H3，等宽字体用于代码、变量和数字。正文阅读宽度采用 `--layout-reading`（70ch），中文和长技术标识在容器内自然换行。

## Layout

### 栅格与断点

依据 Atlassian 的页面栅格，断点按 **视口宽度** 判断。列间距和页边距由 `--grid-gutter`、`--grid-margin` 提供。固定宽 `--layout-wide`（1296px，含页边距）用于首页、指令库和试用工作台，固定窄 `--layout-narrow`（864px，含页边距）用于详情、关于、设置和编辑表单。 [Atlassian 栅格](https://atlassian.design/foundations/grid/)

| 视口 | 断点 | 列数 | 列间距 | 页边距 | 卡片默认列跨度 |
| --- | --- | ---: | ---: | ---: | ---: |
| 320–479px | xxs，基础样式 | 2 | 12px | 16px | 2 |
| 480–767px | xs | 6 | 12px | 16px | 6 |
| 768–1023px | s | 6 | 12px | 16px | 3 |
| 1024–1439px | m | 12 | 16px | 32px | 4 |
| 1440–1767px | l | 12 | 16px | 32px | 4 |
| ≥1768px | xl | 12 | 16px | 32px | 4 |

- 容器和卡片边缘对齐网格线，同列标题、筛选和表单共用左起点。卡片内的按钮与图标通过间距 Token 对齐，同行图标居中、同组文字共用基线，相关表单字段对齐。
- 试用主区和参考栏在 m 起占 9 / 3 列，较窄视口按任务顺序纵向堆叠。搜索、编辑器和表单在手机上优先给主要控件宽度，操作行可换行。
- JSX 卡片集合用 `design-card-grid`。CSS 用 `@media (--from-m)` 或 `(--below-s)` 形式，Tailwind 断点用 `xs:`、`s:`、`m:`、`l:`、`xl:`。运行时查询从 `src/design/breakpoints.json` 读取相同的断点。

### 间距与留白

| 范围 | 刻度 | 用途 |
| --- | --- | --- |
| 紧密 | 0、2、4、6、8px | 图标和标签、标题和说明、相邻元数据 |
| 默认 | 12、16、20、24px | 卡片、表单间隔、控件组和栅格 |
| 分区 | 32、40、48、64、80px | 页面内边距、章节和大块留白 |

8px 是基准。组内紧凑，组间用更大的间隙。相邻章节的间距大于标题与下方正文的间距。移动端优先保留页边距和触控面积，再压缩非任务区的垂直留白。使用 0、auto、百分比、fr、ch 和安全区表达流式布局，固定空间取自 `--space-*`。

## Elevation & Depth

基础页面和普通卡片以背景、细边框分层。`--elevation-raised` 用于浮起的面，`--elevation-overlay` 用于菜单或浮层，`--elevation-dialog` 用于模态框，`--scrim` 用于模态遮罩。`--focus-ring` 表达焦点。`--glow-primary` 和 `--glow-success` 是品牌强调效果，适用于少量关键操作。模态框置于共享导航和吉祥物之上。吉祥物出现在宽屏浏览页，为表单和试用区留出完整的操作空间。 [Atlassian 层级](https://atlassian.design/foundations/elevation/)

## Shapes

`--radius-xxs`、`--radius-xs`（4、6px）用于小标记，`--radius-sm`（8px）用于按钮和输入框，`--radius-md`（12px）用于卡片，`--radius-lg`（16px）用于覆盖层和较大的面，`--radius-full` 用于徽标、圆形按钮和胶囊。

## Components

- 按钮和输入框优先复用 `.btn-primary`、`.btn-secondary`、`.input-base`。常规控件 `--control-default`（40px），密集控件 `--control-compact`（32px），触控操作 `--control-touch`（44px）。同一工具栏内的相邻操作取同一高度。
- 卡片优先复用 `.card-base` 的表面和轮廓。保留主操作的视觉优先级，同行按钮空间不足时允许换行。
- 图标优先复用 `src/config/iconSizes.ts` 的 `ICON_SIZE`。图标大小和点击面积分别设置，图标按钮提供可访问名称。
- 新建指令默认只展示名称和完整指令两项必填内容。标签、分类、简介、试用方式和示例放入可展开的补充设置。切换到已发布时自动展开补充设置，并明确公开详情仍需要的输入要求、预期产出和使用说明。
- 使用当前页标识、原生表单标签和可用的键盘焦点。长标题、链接、代码与加载、空数据、错误、禁用状态要在手机和桌面上可用。

## Do's and Don'ts

- 从 `src/design/tokens.css` 取值，Tailwind 通过 `tailwind.config.js` 映射同一批变量，响应式数值以 `src/design/breakpoints.json` 为准。变更 Token 时同步更新本文件。
- 新页面和组件禁止写入自定义间距、圆角、字号、阴影、固定尺寸或第二套断点。缺少重复使用的角色时，先为合适的角色增加 Token，再迁移使用处。图稿坐标、容器百分比和单像素描边按各自的结构用途处理。
- 前端改动前读取本文件和 [项目设计 Skill](.agents/skills/prompt-kit-design/SKILL.md)。完成后运行 Token 检查和浏览器截图检查，打开生成图检查对齐、留白、层级和移动端适配，修复后重拍。执行入口见 [AGENTS.md](AGENTS.md)。
