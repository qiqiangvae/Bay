/**
 * 空格键的处置：Rust 侧报的 pid 还是当前这扇窗就关，否则重开。
 * 只看前端记的 pid 会把 Esc 关掉的面板当成还开着，所以每次按键都要问一次存活。
 */
export function previewAction(pid: number | null, current: number | null): 'close' | 'open' {
  return pid !== null && pid === current ? 'close' : 'open';
}

/** 面板关掉的晚到事件：pid 已经换了一扇窗时不能把新窗的状态清掉。 */
export function clearsPreview(eventPid: number, current: number | null): boolean {
  return eventPid === current;
}