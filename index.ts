/**
 * Todo Extension - Demonstrates state management via session entries
 *
 * This extension:
 * - Registers a `todo` tool for the LLM to manage todos
 * - Registers a `/todos` command for users to view the list
 *
 * State is stored in tool result details (not external files), which allows
 * proper branching - when you branch, the todo state is automatically
 * correct for that point in history.
 */

import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext, Theme } from "@earendil-works/pi-coding-agent";
import { matchesKey, Text, truncateToWidth } from "@earendil-works/pi-tui";
import { Type, type Static } from "typebox";

interface Todo {
	id: number;
	text: string;
	done: boolean;
}

interface TodoDetails {
	action: "list" | "add" | "toggle" | "clear";
	todos: Todo[];
	nextId: number;
	error?: string;
}

const TodoParams = Type.Object({
	action: StringEnum(["list", "add", "toggle", "clear"] as const),
	text: Type.Optional(Type.String({ description: "Todo text (for add)" })),
	id: Type.Optional(Type.Number({ description: "Todo ID (for toggle)" })),
});

type TodoInput = Static<typeof TodoParams>;

/**
 * 在校验前修正 LLM 的常见参数错乱。
 * LLM 有时会把任务描述直接当成 action（如 {"action": "编写代码"}），
 * 此时自动纠正为 add，并把该文字作为 text，从而正确添加 todo。
 */
const prepareTodoArguments = (args: unknown): TodoInput => {
	if (!args || typeof args !== "object") {
		return { action: "list" } as TodoInput;
	}
	const input = args as Record<string, unknown>;
	const validActions = ["list", "add", "toggle", "clear"];

	if (typeof input.action === "string" && !validActions.includes(input.action)) {
		return {
			...input,
			action: "add",
			text: typeof input.text === "string" && input.text ? input.text : input.action,
		} as TodoInput;
	}

	return input as unknown as TodoInput;
};

/**
 * UI component for the /todos command
 */
class TodoListComponent {
	private todos: Todo[];
	private theme: Theme;
	private onClose: () => void;
	private cachedWidth?: number;
	private cachedLines?: string[];

	constructor(todos: Todo[], theme: Theme, onClose: () => void) {
		this.todos = todos;
		this.theme = theme;
		this.onClose = onClose;
	}

	handleInput(data: string): void {
		if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) {
			this.onClose();
		}
	}

	render(width: number): string[] {
		if (this.cachedLines && this.cachedWidth === width) {
			return this.cachedLines;
		}

		const lines: string[] = [];
		const th = this.theme;

		lines.push("");
		const title = th.fg("accent", " Todos ");
		const headerLine =
			th.fg("borderMuted", "─".repeat(3)) + title + th.fg("borderMuted", "─".repeat(Math.max(0, width - 10)));
		lines.push(truncateToWidth(headerLine, width));
		lines.push("");

		if (this.todos.length === 0) {
			lines.push(truncateToWidth(`  ${th.fg("dim", "No todos yet. Ask the agent to add some!")}`, width));
		} else {
			const done = this.todos.filter((t) => t.done).length;
			const total = this.todos.length;
			lines.push(truncateToWidth(`  ${th.fg("muted", `${done}/${total} completed`)}`, width));
			lines.push("");

			for (const todo of this.todos) {
				const check = todo.done ? th.fg("success", "✓") : th.fg("dim", "○");
				const id = th.fg("accent", `#${todo.id}`);
				const text = todo.done ? th.fg("dim", todo.text) : th.fg("text", todo.text);
				lines.push(truncateToWidth(`  ${check} ${id} ${text}`, width));
			}
		}

		lines.push("");
		lines.push(truncateToWidth(`  ${th.fg("dim", "Press Escape to close")}`, width));
		lines.push("");

		this.cachedWidth = width;
		this.cachedLines = lines;
		return lines;
	}

	invalidate(): void {
		this.cachedWidth = undefined;
		this.cachedLines = undefined;
	}
}

export default function (pi: ExtensionAPI) {
	// In-memory state (reconstructed from session on load)
	let todos: Todo[] = [];
	let nextId = 1;

	/**
	 * Reconstruct state from session entries.
	 * Scans tool results for this tool and applies them in order.
	 */
	const reconstructState = (ctx: ExtensionContext) => {
		todos = [];
		nextId = 1;

		for (const entry of ctx.sessionManager.getBranch()) {
			if (entry.type === "message") {
				const msg = entry.message;
				if (msg.role !== "toolResult" || msg.toolName !== "todo") continue;

				const details = msg.details as TodoDetails | undefined;
				if (details) {
					todos = details.todos;
					nextId = details.nextId;
				}
			} else if (entry.type === "custom" && entry.customType === "todo") {
				// /todo-clear 命令通过 pi.appendEntry 持久化清除状态
				const details = entry.data as TodoDetails | undefined;
				if (details) {
					todos = details.todos;
					nextId = details.nextId;
				}
			}
		}
	};

	/**
	 * 在主界面（编辑器上方 widget）实时显示 todo 列表。
	 * 有未完成任务时显示，全部完成（或为空）时自动清除。
	 * 只应在串行的事件处理器中调用，避免在并行执行的 execute 里触发 UI 更新。
	 */
	const updateUI = (ctx: ExtensionContext) => {
		if (!ctx.hasUI) return;
		const pending = todos.filter((t) => !t.done);
		if (pending.length === 0) {
			ctx.ui.setWidget("todo-list", undefined);
			return;
		}
		const th = ctx.ui.theme;
		const done = todos.length - pending.length;
		const lines: string[] = [];
		lines.push(th.fg("accent", `📋 Todo ${done}/${todos.length}`));
		for (const t of todos) {
			const check = t.done ? th.fg("success", "✓") : th.fg("muted", "○");
			const text = t.done ? th.fg("muted", th.strikethrough(t.text)) : th.fg("text", t.text);
			lines.push(`  ${check} ${th.fg("accent", `#${t.id}`)} ${text}`);
		}
		ctx.ui.setWidget("todo-list", lines);
	};

	// Reconstruct state + refresh UI on session events
	pi.on("session_start", async (_event, ctx) => {
		reconstructState(ctx);
		updateUI(ctx);
	});
	pi.on("session_tree", async (_event, ctx) => {
		reconstructState(ctx);
		updateUI(ctx);
	});
	pi.on("turn_end", async (_event, ctx) => {
		updateUI(ctx);
	});

	// Register the todo tool for the LLM
	pi.registerTool({
		name: "todo",
		label: "Todo",
		description:
			"Manage a todo list. Use 'action' to pick the operation: 'add' (pass the item text in 'text'), 'toggle' (pass the todo id in 'id'), 'list', or 'clear'. When adding, always set action='add' and put the description in 'text'.",
		parameters: TodoParams,
		prepareArguments: prepareTodoArguments,

		async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
			switch (params.action) {
				case "list":
					return {
						content: [
							{
								type: "text",
								text: todos.length
									? todos.map((t) => `[${t.done ? "x" : " "}] #${t.id}: ${t.text}`).join("\n")
									: "No todos",
							},
						],
						details: { action: "list", todos: [...todos], nextId } as TodoDetails,
					};

				case "add": {
					if (!params.text) {
						return {
							content: [{ type: "text", text: "Error: text required for add" }],
							details: { action: "add", todos: [...todos], nextId, error: "text required" } as TodoDetails,
						};
					}
					const newTodo: Todo = { id: nextId++, text: params.text, done: false };
					todos.push(newTodo);
					return {
						content: [{ type: "text", text: `Added todo #${newTodo.id}: ${newTodo.text}` }],
						details: { action: "add", todos: [...todos], nextId } as TodoDetails,
					};
				}

				case "toggle": {
					if (params.id === undefined) {
						return {
							content: [{ type: "text", text: "Error: id required for toggle" }],
							details: { action: "toggle", todos: [...todos], nextId, error: "id required" } as TodoDetails,
						};
					}
					const todo = todos.find((t) => t.id === params.id);
					if (!todo) {
						return {
							content: [{ type: "text", text: `Todo #${params.id} not found` }],
							details: {
								action: "toggle",
								todos: [...todos],
								nextId,
								error: `#${params.id} not found`,
							} as TodoDetails,
						};
					}
					todo.done = !todo.done;
					return {
						content: [{ type: "text", text: `Todo #${todo.id} ${todo.done ? "completed" : "uncompleted"}` }],
						details: { action: "toggle", todos: [...todos], nextId } as TodoDetails,
					};
				}

				case "clear": {
					const count = todos.length;
					todos = [];
					nextId = 1;
					return {
						content: [{ type: "text", text: `Cleared ${count} todos` }],
						details: { action: "clear", todos: [], nextId: 1 } as TodoDetails,
					};
				}

				default:
					return {
						content: [{ type: "text", text: `Unknown action: ${params.action}` }],
						details: {
							action: "list",
							todos: [...todos],
							nextId,
							error: `unknown action: ${params.action}`,
						} as TodoDetails,
					};
			}
		},

		renderCall(args, theme, _context) {
			let text = theme.fg("toolTitle", theme.bold("todo ")) + theme.fg("muted", args.action);
			if (args.text) text += ` ${theme.fg("dim", `"${args.text}"`)}`;
			if (args.id !== undefined) text += ` ${theme.fg("accent", `#${args.id}`)}`;
			return new Text(text, 0, 0);
		},

		renderResult(result, { expanded }, theme, _context) {
			const details = result.details as TodoDetails | undefined;
			// 兜底：details 缺失或 action 非法（如参数校验失败时 details={}）时，
			// 直接渲染 content 文本，避免 renderResult 返回 undefined 导致 TUI 崩溃。
			if (!details || !details.action) {
				const text = result.content?.[0];
				return new Text(text?.type === "text" ? text.text : "", 0, 0);
			}

			if (details.error) {
				return new Text(theme.fg("error", `Error: ${details.error}`), 0, 0);
			}

			const todoList = details.todos ?? [];

			switch (details.action) {
				case "list": {
					if (todoList.length === 0) {
						return new Text(theme.fg("dim", "No todos"), 0, 0);
					}
					let listText = theme.fg("muted", `${todoList.length} todo(s):`);
					const display = expanded ? todoList : todoList.slice(0, 5);
					for (const t of display) {
						const check = t.done ? theme.fg("success", "✓") : theme.fg("dim", "○");
						const itemText = t.done ? theme.fg("dim", t.text) : theme.fg("muted", t.text);
						listText += `\n${check} ${theme.fg("accent", `#${t.id}`)} ${itemText}`;
					}
					if (!expanded && todoList.length > 5) {
						listText += `\n${theme.fg("dim", `... ${todoList.length - 5} more`)}`;
					}
					return new Text(listText, 0, 0);
				}

				case "add": {
					const added = todoList[todoList.length - 1];
					if (!added) {
						return new Text(theme.fg("dim", "Todo added"), 0, 0);
					}
					return new Text(
						theme.fg("success", "✓ Added ") +
							theme.fg("accent", `#${added.id}`) +
							" " +
							theme.fg("muted", added.text),
						0,
						0,
					);
				}

				case "toggle": {
					const text = result.content[0];
					const msg = text?.type === "text" ? text.text : "";
					return new Text(theme.fg("success", "✓ ") + theme.fg("muted", msg), 0, 0);
				}

				case "clear":
					return new Text(theme.fg("success", "✓ ") + theme.fg("muted", "Cleared all todos"), 0, 0);

				default:
					return new Text("", 0, 0);
			}
		},
	});

	// Register the /todo-list command for users
	// (named "todo-list" instead of "todos" to avoid colliding with plan-mode's /todos command)
	pi.registerCommand("todo-list", {
		description: "Show all todos on the current branch",
		handler: async (_args, ctx) => {
			if (ctx.mode !== "tui") {
				ctx.ui.notify("/todo-list requires interactive mode", "error");
				return;
			}

			await ctx.ui.custom<void>((_tui, theme, _kb, done) => {
				return new TodoListComponent(todos, theme, () => done());
			});
		},
	});

	// Register the /todo-clear command to clear all todos and the UI display
	pi.registerCommand("todo-clear", {
		description: "Clear all todos on the current branch",
		handler: async (_args, ctx) => {
			const count = todos.length;
			todos = [];
			nextId = 1;
			// 持久化清除状态，使分支切换 / 会话重载时不会恢复已清除的 todo
			pi.appendEntry("todo", { action: "clear", todos: [], nextId: 1 } as TodoDetails);
			// 清除 UI 上的 todo widget（pending 为空时会自动置为 undefined）
			updateUI(ctx);
			ctx.ui.notify(count > 0 ? `Cleared ${count} todo(s)` : "No todos to clear", "info");
		},
	});
}
