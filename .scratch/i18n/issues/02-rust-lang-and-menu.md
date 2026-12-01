# Rust 语言与原生菜单双语

Status: resolved
Type: task

- 新增 `src/i18n.rs`（`Lang` / `lang()` / `set_lang()` / `t(source, vars)`，英文表 `src/i18n/en.rs`）与 `set_ui_language` 命令（设语言 + 重建菜单）。
- `main.rs` 的 `build_menu(app, lang)` 标签表双语；预置项（关于 / 服务 / 隐藏 / 隐藏其他 / 全部显示 / 退出 / 撤销 / 重做 / 剪切 / 复制 / 粘贴 / 全选 / 最小化 / 缩放 / 关闭窗口）显式传文案。
- 验收：切换语言后菜单栏文案跟着变、勾选状态由前端 `sync_menu` 重推后正确；`cargo test` 既有的 `menu_marks` 用例不变。
