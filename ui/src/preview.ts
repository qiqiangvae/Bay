/**
 * 空格键的语义是「预览当前选中项」，不是「切换面板」：
 * 选中项就是正在预览的那个文件、且面板确实还开着时才关，否则直接开（换文件由 Rust 侧换掉旧的）。
 */
export function previewAction(
  path: string,
  currentPath: string | null,
  pid: number | null,
  currentPid: number | null,
): 'close' | 'open' {
  return path === currentPath && pid !== null && pid === currentPid ? 'close' : 'open';
}

/** 面板关掉的晚到事件：pid 已经换了一扇窗时不能把新窗的状态清掉。 */
export function clearsPreview(eventPid: number, current: number | null): boolean {
  return eventPid === current;
}