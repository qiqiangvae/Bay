/**
 * ⌘A 的唯一判据：这一页接管「选中全部条目」，还是把全选交回 WebView。
 *
 * 两条入口——编辑菜单的 key equivalent（macOS 把 ⌘A 变成菜单项动作）与网页 keydown——都落到这里，
 * 判据只有一份，任一条先到结果都一样。
 */
export interface SelectAllHost {
  /** 清掉页面上残留的文字选区。 */
  clearTextSelection: () => void;
  /** 选中这些条目；调用时 names 一定非空。 */
  selectEntries: (names: string[]) => void;
  /** 这一页没有列表：把整块正文全选交回 WebView。 */
  selectWholePage: () => void;
}

/** targets 由 selectAllTargets 给：null＝这一页不接管。返回同一含义，即这一页是否接管全选。 */
export function runSelectAll(targets: string[] | null, host: SelectAllHost): boolean {
  if (!targets) {
    host.selectWholePage();
    return false;
  }
  // 接管之后才清残留选区：⌘A 不经过鼠标，抽屉里残留的文字选区不会自己消失，留着下次 ⌘C 会复制错；
  // 没得选的时候不能先抹掉用户拖出来的选区。
  host.clearTextSelection();
  if (targets.length) host.selectEntries(targets);
  return true;
}
