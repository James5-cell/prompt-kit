---
name: prompt-kit-design
description: 在 Prompt Kit 新建或修改页面、组件、样式、Tailwind 类、设计 Token 或响应式行为时使用。先读取 DESIGN.md，完成后运行视觉检查并根据截图修正。
---

# Prompt Kit 前端设计

## 开始前

1. 通读根目录的 [DESIGN.md](../../../DESIGN.md)，确认目标页面使用的宽度、列跨度、内容优先级和交互状态。
2. 检查现有页面和共享组件。使用 `src/design/tokens.css`、`src/design/breakpoints.json`、现有 Tailwind 语义类和 `ICON_SIZE`。先复用现有 Token。确需新增通用角色时，同时更新运行时 Token、必要的映射和 DESIGN.md。
3. 根据受影响的路由和身份准备渲染。修改共享布局、全局样式或 Token 时运行完整路由集。现有页面改动涉及视觉调整时，先截图记录原始布局。

## 完成前

1. 运行 `npm run check:design`。发现固定视觉尺寸、临时类或独立断点时，用相应 Token 改正。
2. 运行 `npm run check:visual` 生成实际 Chromium 截图和布局断言。首次运行可执行 `npx playwright install --only-shell chromium`。运行参数示例：

   ```sh
   npm run check:visual -- --route /prompts --route /settings
   npm run check:visual -- --out /tmp/prompt-kit-visual
   ```

   默认生成 320、390、768、1024 和 1440px 截图。增加 `--width` 可检查断点前后，例如 `--width 479 --width 480`。访客、试用用户和管理员页面使用本地夹具。新路由可传入 `--route`，并把其加载就绪条件和代表性状态加入检查脚本。
3. 实际打开并看图。先看桌面和窄手机，再看发生布局切换的宽度。核对容器和控件共用起线、组间留白、页面主操作、标题层级、对比、长文换行、触控大小与遮挡。交互有改动时，实际触发相关的焦点、展开、弹窗、校验、空数据或错误状态，并截图。
4. 直接修复看到的问题，重新渲染并复查，直到通过。交付时记录实际检查的路由、宽度和截图路径，以及使用了哪些夹具。
