/**
 * 英文译文分片：main。
 * 键是源码里的中文源文案，逐字一致；同一句话只在一个分片里定义（common / shell / settings / main / pages）。
 */
const en: Record<string, string | [string, string]> = {
  // —— index.html 里的固定文案（boot 写一次，切语言时由 paintStaticChrome 重写）
  '搜索 ⇧⇧': 'Search ⇧⇧',
  '收起简介 Esc': 'Hide Inspector Esc',
  '搜索路径、文件、设置或命令': 'Search paths, files, settings or commands',
  '重置所有设置？': 'Reset all settings?',
  '删除 <code>state.json</code>：工作区、标签、布局树与全部设置回到首次启动状态。磁盘上的文件与目录不受影响。重启 Bay 后生效。':
    'Deletes <code>state.json</code>: Workspaces, Tabs, the layout tree and every setting return to first-launch state. Files and folders on disk are unaffected. Takes effect after restarting Bay.',
  '重置': 'Reset',

  // —— 面板语义名：PANE_KIND_LABEL 保持中文，展示点 t(值)
  '设置面板': 'Settings Pane',
  '会话面板': 'Sessions Pane',
  'Agent 面板': 'Agent Pane',
  '结果面板': 'Result Pane',
  '欢迎面板': 'Welcome Pane',
  '编辑面板': 'Editor Pane',
  '文档面板': 'Doc Pane',

  // —— 废纸篓
  '还原': 'Put Back',
  '还原 {n} 项': ['Put Back {n} Item', 'Put Back {n} Items'],
  '立即删除': 'Delete Immediately',
  '立即删除 {n} 项': ['Delete {n} Item Immediately', 'Delete {n} Items Immediately'],
  '立即删除 {n} 项？': ['Delete {n} Item Immediately?', 'Delete {n} Items Immediately?'],
  '清空废纸篓': 'Empty Trash',
  '清空废纸篓？': 'Empty the Trash?',
  '已清空废纸篓（{n} 项）': 'Emptied the Trash ({n} items)',
  '原位置未知': 'original location unknown',
  '废纸篓是空的': 'The Trash is empty',
  '⌘⌫ 删除的东西会进这里': 'Things you delete with ⌘⌫ end up here',
  '先选中要还原的项目': 'Select the items to put back first',
  '这些项目没有记下原位置，无法还原': "These items have no recorded original location, so they can't be put back",
  '已跳过 {n} 项没有记下原位置的项目': ['Skipped {n} item with no recorded original location', 'Skipped {n} items with no recorded original location'],
  '已移回废纸篓': 'Moved back to the Trash',
  '已还原 {n} 项': ['Put back {n} item', 'Put back {n} items'],
  '已还原 {n} 项，跳过 {skipped} 项': ['Put back {n} item, skipped {skipped}', 'Put back {n} items, skipped {skipped}'],
  '没有可还原的项目': 'Nothing to put back',
  '已删除 {n} 项': ['Deleted {n} item', 'Deleted {n} items'],
  '没有可删除的项目': 'Nothing to delete',
  '永久删除，不经过废纸篓，也不可撤销。': "Permanently deleted — not moved to the Trash, and can't be undone.",
  '少一天': 'One day less',
  '多一天': 'One day more',
  '{n} 天': ['{n} day', '{n} days'],
  '自动清理': 'Automatic Cleanup',
  '自动清掉放得太久的东西；只认系统废纸篓 <code>~/.Trash</code>。': 'Cleans up old items automatically; only the system Trash <code>~/.Trash</code> is covered.',
  '每隔一段时间把超过保留天数的条目永久删除，删完废纸篓页会自动重列。': 'Permanently deletes items older than the keep window; the Trash Pane refreshes afterwards.',
  '保留': 'Keep for',
  '按条目自己的修改时间算，不是删进来那天。': "Measured by each item's own modification date, not the day it was trashed.",

  // —— 外壳与标签
  '展开侧栏 ⌘S': 'Show Sidebar ⌘S',
  '收起侧栏 ⌘S': 'Hide Sidebar ⌘S',
  '{label}页独占一个面板区，不能在这里分栏': '{label} page takes the whole Pane Group — cannot split here',
  '已关闭最后一个标签，打开了 home': 'Closed the last Tab — opened home',
  '已删除会话，那块面板也关了': 'Session deleted — that Pane closed too',
  '已从侧栏移除，可在设置「默认固定标签」里加回': 'Removed from the Sidebar — re-add it in Settings › Pinned Tabs',
  '放弃修改': 'Discard Changes',
  '「{names}」还没存上，先处理存盘问题再关': '“{names}” is not saved yet — fix saving before closing',
  '还有文件没存上，先处理存盘问题再继续': 'Some files are not saved yet — fix saving before continuing',
  '先选一个文件，再按 ⌘↵': 'Select a file first, then press ⌘↵',
  '多选不开编辑面板：一次只开一个文件': 'Cannot open the Editor for a multi-selection — one file at a time',
  '目录不能在编辑面板里打开': 'Folders cannot be opened in the Editor',
  '「{name}」不是文本文件，⌘↵ 只开能编辑的': '“{name}” is not a text file — ⌘↵ only opens editable files',
  '自定义路径不可用，打开欢迎页': 'Custom path unavailable — opened the Welcome page',

  // —— 工作区
  '已复制为「{name}」': 'Duplicated as “{name}”',
  '至少保留一个工作区': 'Keep at least one Workspace',
  '工作区已删除': 'Workspace deleted',

  // —— 文件操作：搬运、剪贴板、压缩
  '设置页没有文件可以搬运': 'The Settings page has no files to move',
  '这块面板没有文件可以搬运': 'This Pane has no files to move',
  '没有另一个面板可以接收': 'No other Pane to receive them',
  '另一个面板没有目录': 'The other Pane has no folder',
  '先选中要搬运的项目': 'Select items to move first',
  '两个面板是同一目录': 'Both Panes show the same folder',
  '不能把文件夹放进它自己内部': 'Cannot put a folder inside itself',
  '移动': 'Move',
  '已剪切 {n} 项': ['Cut {n} item', 'Cut {n} items'],
  '已复制 {n} 项': ['Copied {n} item', 'Copied {n} items'],
  '这一页没有目录可以粘贴': 'This page has no folder to paste into',
  '剪贴板里没有文字，便签只能贴文字': 'Nothing to paste — the scratch sheet only takes text',
  '已复制便签全文': 'Copied the whole scratch sheet',
  '剪贴板里没有文件': 'No files in the clipboard',
  '已经在当前目录': 'Already in this folder',
  '当前页没有目录': 'This page has no folder',
  '没有可撤销的操作': 'Nothing to undo',
  '先选中要压缩的项目': 'Select items to compress first',
  '解压': 'Extract',
  '先选中要删除的项目': 'Select items to delete first',
  '操作': 'Operation',
  '先按 Esc 退出搜索再{what}': 'Press Esc to leave Search first, then {what}',
  '做这个操作': 'that action',
  '未命名文件夹': 'untitled folder',
  '未命名': 'untitled',
  '{label}中': '{label}…',
  '{label}已取消': '{label} cancelled',
  '{label}失败': '{label} failed',
  '{label}完成': '{label} done',

  // —— Agent 面板 / 对话 / 翻译
  '空闲 10 分钟，已断开 agent；发消息会自动重连并恢复上文':
    'Idle for 10 minutes — agent disconnected; sending a message reconnects it and restores context',
  '开': 'On',
  '关': 'Off',
  '先选一个 agent': 'Select an agent first',
  '写完指令再发送': 'Write an instruction before sending',
  '目标语言：{lang}（设置里改）': 'Target language: {lang} (change in Settings)',
  '翻文件就把文件拖进来当引用；翻文字就写在 /translate 后面':
    'Drag files in as references, or type the text after /translate',
  '没有这个命令：/{name}': 'Unknown command: /{name}',
  '{text}\n（引用 {refs}）': '{text}\n(references: {refs})',
  '回答': 'Answer',
  '先在目录里选中要翻译的文件': 'Select files to translate in a folder first',
  '这些文件不能翻译': 'These files cannot be translated',
  '一次最多翻 {n} 个，先收窄选中': 'At most {n} at a time — narrow the selection',
  '先选一个 agent，选完再拖一次': 'Select an agent first, then drag again',
  '翻译 · {name}': 'Translation · {name}',
  '已撤销导出': 'Export undone',
  '已导出 {name}': 'Exported {name}',
  '这条结果没有源文件，导出不了': 'This Result has no source file — cannot export',
  '这一轮还没写完，等它结束再导出': 'This round is still running — wait for it before exporting',
  '这一份没有源文件：用复制，或让 agent 自己写盘':
    'This one has no source file — copy it, or let the agent write to disk',
  '已复制全文': 'Copied all text',
  '复制失败': 'Copy failed',
  '这一份没有源文件，没得显示': 'This one has no source file to reveal',
  '找不到这份译文（可能已经重启过 Bay）': 'Cannot find this Translation (Bay may have restarted)',

  // —— 工具栏与右键菜单
  '默认': 'Default',
  '其他…': 'Other…',
  '文件': 'File',
  '复制或移动': 'Copy or Move',
  '这块面板在用': 'In use by this Pane',
  '{word} · 另外 {n} 块面板也用 {name}，会一起断开':
    ['{word} · also used by {n} other Pane using {name} — it will disconnect too', '{word} · also used by {n} other Panes using {name} — they will disconnect too'],
  '用默认值：{cmd}': 'Use default: {cmd}',
  '自定义命令…': 'Custom Command…',
  '在设置里改默认值': 'Change the default in Settings',
  '选择其他应用…': 'Choose Another App…',
  '默认终端': 'Default Terminal',
  '默认编辑器': 'Default Editor',
  '目标语言': 'Target Language',
  '访达': 'Finder',
  '「在访达中显示」使用': 'Reveal in Finder Uses',
  '已写入系统设置：重启系统后生效': 'Written to System Settings — takes effect after a restart',
  '已改回访达：重启系统后生效': 'Reverted to Finder — takes effect after a restart',
  '没有检测到编辑器，去设置里选一个': 'No editor detected — pick one in Settings',
  '没有检测到终端，去设置里选一个': 'No terminal detected — pick one in Settings',

  // —— 复制回执
  '已复制 {n} 条路径': ['Copied {n} path', 'Copied {n} paths'],
  '已复制路径': 'Copied path',
  '已复制 {n} 个名称': ['Copied {n} name', 'Copied {n} names'],
  '已复制名称': 'Copied name',
  '已复制': 'Copied',
  '已复制译文': 'Copied translation',
  '交给系统 · {action} {n} 项': ['Handed to System · {action} {n} item', 'Handed to System · {action} {n} items'],

  // —— 设置页里的动作回执
  '已重新探测': 'Re-probed',
  '已恢复「{name}」的默认值': 'Restored defaults for “{name}”',
  '已恢复默认设置，重启 Bay 生效': 'Restored default settings — takes effect after restarting Bay',
  '重置失败': 'Reset failed',
  '没能打开系统设置，请手动到「系统设置 › 隐私与安全性 › 完全磁盘访问权限」里允许 Bay':
    'Could not open System Settings — allow Bay in System Settings › Privacy & Security › Full Disk Access',

  // —— 退出与启动
  'agent 已断开': 'Agent disconnected',
  '还有文件操作在进行，等它完成或取消后再退出':
    'A file operation is still running — wait for it to finish or cancel, then quit',
  '{name}在磁盘上已改动，没能存回去，修好再退出': '{name} changed on disk and could not be saved back — fix it, then quit',
  '{name}存盘失败，修好再退出': '{name} could not be saved — fix it, then quit',
  '启动失败：{error}': 'Failed to start: {error}',
  // 应用内更新：状态栏任务槽位
  '下载更新 v{version}': 'Downloading update v{version}',
  '{got} / {total}': '{got} / {total}',

  // —— ⌃Tab 最近面板区
  '最近面板区': 'Recent Pane Groups',
  '按最近使用排序': 'Sorted by recent use',
  '下一个': 'Next',
  '{n} 个标签': ['{n} Tab', '{n} Tabs'],
  '松开切换': 'Release to switch',
};

export default en;
