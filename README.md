# Todo Extension

Todo 列表管理插件，通过会话条目（session entries）持久化状态。

## Features

- **`todo` 工具**：供 LLM 调用，管理 todo（list / add / toggle / clear）
- **主界面常驻显示**：todo 列表非空时实时显示在编辑器上方（widget），全部完成后自动清除
- **`/todo-list` 命令**：在 TUI 中交互式查看当前分支的 todo 列表
- **`/todo-clear` 命令**：一键清除当前分支所有 todo，并清除主界面 widget 显示
- **状态持久化**：状态保存在 tool result 的 `details` 中（不依赖外部文件），天然支持分支 —— 切换分支时 todo 状态自动对应该历史节点
- **自定义渲染**：工具调用与结果在 TUI 中有定制化的展示

## Commands

- `/todo-list` - 显示当前分支所有 todo（交互式，按 Esc 关闭）
- `/todo-clear` - 清除当前分支所有 todo，并清除主界面的 todo widget 显示

> 注意：命令名用 `/todo-list` 而非 `/todos`，避免与 plan-mode 插件的 `/todos` 命令冲突。

## Tool

`todo` 工具参数：

| 参数 | 说明 |
|------|------|
| `action` | `list` / `add` / `toggle` / `clear` |
| `text` | （add 时）todo 内容 |
| `id` | （toggle 时）todo 编号 |
