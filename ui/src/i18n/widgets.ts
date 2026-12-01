/**
 * 英文译文分片：widgets（列表、简介、对话框、提示气泡、拖放、撤销、欢迎页）。
 * 键是源码里的中文源文案，逐字一致；同一句话只在一个分片里定义。
 */
const en: Record<string, string | [string, string]> = {
  // format：尺寸与日期
  '{n} 字节': '{n} bytes',
  '今天 {time}': 'Today {time}',
  '昨天 {time}': 'Yesterday {time}',
  // 列表 / 分栏
  '{name}（只读）': '{name} (read-only)',
  '位置': 'Location',
  '正在搜索…': 'Searching…',
  '已跳过 {n} 个目录，其中可能有匹配': ['Skipped {n} folder that may contain matches', 'Skipped {n} folders that may contain matches'],
  '包含这 {n} 个目录重新搜索': ['Search this {n} folder too', 'Search these {n} folders too'],
  '换一个词试试': 'Try another keyword',
  '没有匹配「{query}」的项目': 'No items match “{query}”',
  '拖动调整「{label}」宽度': 'Drag to resize the “{label}” column',
  '需要「完全磁盘访问权限」': 'Full Disk Access Required',
  'macOS 不向普通应用开放废纸篓内容。到「系统设置 › 隐私与安全性 › 完全磁盘访问权限」里把 Bay 加进去并打开，再回来点「重试」。':
    'macOS doesn’t let apps read the Trash. Add Bay to “System Settings › Privacy & Security › Full Disk Access”, turn it on, then come back and click “Retry”.',
  '重试': 'Retry',
  '打开系统设置': 'Open System Settings',
  '还打不开就重启 Bay 再试': 'If it still doesn’t open, restart Bay and try again',
  '正在读取…': 'Loading…',
  '在子目录中搜索': 'Search in Subfolders',
  '文件夹为空': 'Folder is empty',
  '这个文件夹是空的': 'This folder is empty',
  '空文件夹': 'Empty Folder',
  // 简介：动作与空态
  '复制 {n} 个路径': ['Copy {n} Path', 'Copy {n} Paths'],
  '文件夹 · 当前面板': 'Folder · Current Pane',
  '项数': 'Items',
  '可用空间': 'Available Space',
  '没有选中项：这里显示焦点面板这个目录本身。选中条目就会换成那个条目的。':
    'Nothing selected: showing the focused pane’s own folder. Select an item to see it instead.',
  // 简介：合计与遍历
  '合计中…': 'Totaling…',
  '已停止，下面是部分结果': 'Stopped — the numbers below are partial',
  '含未计算的文件夹': 'Includes folders not yet measured',
  '合计 = 文件直接相加 + 文件夹逐个遍历。遍历可以停，停了保留已经算到的部分。':
    'The total adds files directly and walks folders one by one. You can stop anytime and keep what has been counted.',
  '停止': 'Stop',
  '重新计算': 'Recalculate',
  '计算': 'Calculate',
  '{bytes} 字节 · {n} 项': ['{bytes} bytes · {n} item', '{bytes} bytes · {n} items'],
  '已扫 {n} 项…': ['Scanned {n} item…', 'Scanned {n} items…'],
  '已停止 · 已扫 {n} 项': ['Stopped · {n} item scanned', 'Stopped · {n} items scanned'],
  '还没算': 'Not calculated',
  // 简介：字段与说明
  '修改时间': 'Date Modified',
  '创建时间': 'Date Created',
  '链接指向': 'Link Target',
  '权限': 'Permissions',
  '只读': 'Read-only',
  '可读写': 'Read & Write',
  '可以复制，不能改名或删除': 'Can be copied, but not renamed or deleted',
  '搜索结果只读：要操作请先按 Esc 退出搜索。':
    'Search results are read-only: press Esc to exit search before making changes.',
  '文件夹大小是遍历出来的：算过一次就记住，目录自己变了才重算。':
    'Folder size is measured by walking the folder: it’s remembered after one run and recomputed only when the folder itself changes.',
  '文件大小来自列目录时的那次 stat，不额外扫盘。':
    'File size comes from the stat made while listing the folder; no extra disk scan.',
  // 大小摘要
  '{n} 个文件': ['{n} file', '{n} files'],
  '{n} 个文件夹': ['{n} folder', '{n} folders'],
  '、': ', ',
  // 冲突对话框
  '目标位置已有同名项目': 'An item with this name already exists',
  '文件夹已存在于 {path}': 'A folder already exists at {path}',
  '项目已存在于 {path}': 'An item already exists at {path}',
  '应用于全部': 'Apply to All',
  '跳过': 'Skip',
  '保留两者': 'Keep Both',
  '替换': 'Replace',
  // 拖放幽灵文案
  '交给 agent 翻译 {n} 项': ['Hand {n} item to the agent to translate', 'Hand {n} items to the agent to translate'],
  '引用 {n} 项': ['Reference {n} item', 'Reference {n} items'],
  '移动 {n} 项': ['Move {n} item', 'Move {n} items'],
  // 撤销栈
  '已撤销复制': 'Copy undone',
  '已撤销移动': 'Move undone',
  '已撤销重命名': 'Rename undone',
  '已撤销新建': 'Creation undone',
  '已撤销压缩': 'Compression undone',
  '已撤销解压': 'Extraction undone',
  '已放回原处': 'Restored',
  // 欢迎页
  '搜索一切': 'Search Everything',
  '关闭当前标签': 'Close Current Tab',
  '从一个目录开始': 'Start from a Folder',
  '输入路径回车打开；也可以直接在侧栏挑一个标签。':
    'Type a path and press Return, or pick a tab in the sidebar.',
  '例如 ~/Documents 或 /Applications': 'e.g. ~/Documents or /Applications',
  '要打开的目录': 'Folder to Open',
  '快捷键': 'Shortcuts',
  '全部 ›': 'All ›',
  '小贴士': 'Tips',
  '把文件拖到侧栏任意打开的标签上＝直接搬过去，按住 <kbd>⌥</kbd> 是复制。':
    'Drag files onto any open tab in the sidebar to move them there; hold <kbd>⌥</kbd> to copy.',
  '标签右键「固定到侧边栏」，常用目录就一直留在上面。':
    'Right-click a tab and choose “Pin to Sidebar” to keep frequent folders within reach.',
  '把文件拖进 Agent 面板的输入框＝引用它，拖到面板空白＝交给它翻译。':
    'Drop files into an Agent pane’s input to reference them, or onto its empty area to translate them.',
};

export default en;
