# Rust 面向用户文案双语

Status: resolved
Type: task

- `core/*`（`error` / `browse` / `ops` / `archive` / `text` / `image` / `measure` / `pathutil` / `watch`）、`app/*`（`commands` / `update` / `history` / `agent`）、`platform/*` 的消息与状态改走 `i18n::t`。
- `format!("…{x}…")` 改成 `t("…{x}…", &[("x", …)])`；`src/app/mcp.rs` 的工具描述不动。
- 英文表覆盖 `t("…")` 里出现的每个源文案（`src/i18n.rs` 的测试扫源码断言）。
- 验收：`cargo test` 全绿（默认中文，既有断言不变）；英文下错误消息、操作状态为英文。
