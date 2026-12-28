# Prompt Kit 仓库协作规则

## 前端设计

适用于页面、组件、样式、Tailwind、响应式布局和设计 Token 的改动。

- 编辑前必须读取根目录的 [DESIGN.md](DESIGN.md) 和 [prompt-kit-design Skill](.agents/skills/prompt-kit-design/SKILL.md)。
- CSS、Tailwind 和 JSX 使用项目 Token。用 `npm run check:design` 检查，发现问题直接修复。
- 完成后必须渲染实际页面并截图。使用 `npm run check:visual` 覆盖受影响路由，打开桌面和移动端截图，检查对齐、留白、视觉层级、换行和触控。修正发现的问题后重新截图。共享样式和布局需要跑完整路由集。
