# 英文帮助文档、原型与文档同步、全量测试

Status: resolved
Type: task

- 新增 `docs/help.en.md`；`doc.ts` 按界面语言取正文。
- `docs/prototype/bay-i18n-prototype.html` 定稿；`docs/architecture.md`（设置模块、菜单、语言机制）、README、`GLOSSARY.md`（界面语言 / 语言偏好 / 源文案）、新 ADR 同步。
- 新增 `ui/test/i18n.test.ts`：`t()` 占位符 / 回退 / 解析，以及英文表覆盖校验；Rust 侧对应测试在 02 里落。
- 验收：`pnpm test`、`cargo test` 全绿；`pnpm build`（`tsc --noEmit`）通过。
