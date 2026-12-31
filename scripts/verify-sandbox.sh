#!/bin/bash
# 验收沙箱：生成一份可随便糟蹋的演示目录，供拖放 / 粘贴 / 解压等文件操作验收。
# 每次运行都是重建（先清空再生成），所以任何时候都能回到干净状态。
#
#   scripts/verify-sandbox.sh              # 重建默认沙箱 ~/Bay-验收沙箱
#   scripts/verify-sandbox.sh /tmp/xyz     # 指定别处
#
# 为什么要有这个：验收必须能真实地移动 / 覆盖 / 删除文件，那就不该拿用户的真实目录试。
# 沙箱里包含一个故意只读的目录，用来复现「operation not permitted」这条失败路径。
set -euo pipefail

R="${1:-$HOME/Bay-验收沙箱}"
R="${R%/}"

# 只肯清空自己认得的路径：绝对路径 + 名字以「沙箱」结尾。防止变量为空或指错时 rm -rf 打穿。
case "$R" in
  /*沙箱|/*sandbox|/*Sandbox) ;;
  *) echo "拒绝：目标必须是绝对路径且以「沙箱」/ sandbox 结尾，收到：$R" >&2; exit 1 ;;
esac
[ "${#R}" -gt 8 ] || { echo "拒绝：路径太短，收到：$R" >&2; exit 1; }

if [ -e "$R" ]; then
  # 只读区是 555，得先放开写权限才删得掉里面的文件。
  find "$R" -type d -exec chmod u+w {} + 2>/dev/null || true
  rm -rf -- "$R"
fi
mkdir -p "$R"

mkdir -p "$R/01-拖拽源/子目录甲/更深一层"
(
  cd "$R/01-拖拽源"
  printf '# 合同 A\n\n这是一份演示用的 Markdown。\n' > 合同-A.md
  printf '# 合同 B\n' > 合同-B.md
  printf '{"demo":true,"items":[1,2,3]}\n' > 数据.json
  printf 'name,qty\nA,1\nB,2\n' > 数据.csv
  printf '# 长文件名，用来检查窄列里的截断与省略号，2024 年度归档汇总 v3 最终版\n' \
    > "长文件名-用于测试截断显示-2024年度归档汇总-v3-最终版.md"
  : > 空文件.txt
  printf 'echo "hello"\n' > 脚本.sh
  printf '# 子目录甲\n' > 子目录甲/甲-一.md
  printf '# 更深一层\n' > 子目录甲/更深一层/乙-二.md
)

mkdir -p "$R/02-拖拽目标"

mkdir -p "$R/03-长列表"
(
  cd "$R/03-长列表"
  for i in $(seq -w 1 120); do printf '第 %s 条演示文件\n' "$i" > "列表项-$i.txt"; done
)

# 故意只读：往里拖必然失败，用来验收「operation not permitted」那条提示。
mkdir -p "$R/04-只读-往里拖会失败"
printf '这个目录故意设成只读。往里拖会失败，用来验收报错提示。\n' > "$R/04-只读-往里拖会失败/说明.txt"
chmod 555 "$R/04-只读-往里拖会失败"

mkdir -p "$R/06-长目录-200"
(
  cd "$R/06-长目录-200"
  for i in $(seq -w 1 200); do printf '第 %s 条\n' "$i" > "条目-$i.txt"; done
)

mkdir -p "$R/05-各类文件"
(
  cd "$R/05-各类文件"
  python3 - <<'PY'
import struct, zlib
w = h = 160
raw = b''.join(b'\x00' + b''.join(bytes([(x * 2) % 256, (y * 2) % 256, 200]) for x in range(w)) for y in range(h))
def chunk(tag, data):
    body = tag + data
    return struct.pack('>I', len(data)) + body + struct.pack('>I', zlib.crc32(body) & 0xffffffff)
ihdr = struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)
open('演示图片.png', 'wb').write(
    b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', ihdr) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))
PY
  head -c 2000000 /dev/urandom > 大文件-2MB.bin
  mkdir -p 打包前 && printf 'a\n' > 打包前/a.txt && printf 'b\n' > 打包前/b.txt
  zip -qr 演示压缩包.zip 打包前 && rm -rf 打包前
)

# 默认不显示的隐藏文件：验搜索态里拨「显示隐藏文件」能不能搜到。
mkdir -p "$R/07-隐藏文件/.github/workflows"
(
  cd "$R/07-隐藏文件"
  printf 'SECRET=demo\n' > .env
  printf 'node_modules\n' > .gitignore
  printf 'name: demo\n' > .github/workflows/ci.yml
  printf '# 普通文件\n' > 可见-说明.md
)

# 够大，搜索跑得够久：验收搜索跑动中连按 ⌘R 时状态栏不堆幽灵条目。
mkdir -p "$R/08-大目录-搜索-3000"
(
  cd "$R/08-大目录-搜索-3000"
  for d in $(seq -w 1 30); do
    mkdir -p "子目录-$d"
    for i in $(seq -w 1 100); do printf '第 %s-%s 条\n' "$d" "$i" > "子目录-$d/条目-$i.txt"; done
  done
)

cat > "$R/README-验收说明.md" <<'EOF'
# Bay 验收沙箱

演示数据，随便删改。重建：`scripts/verify-sandbox.sh`。

| 区 | 用途 |
| --- | --- |
| 01-拖拽源 | 拖出去的东西都在这儿。含长文件名、空文件、脚本、子目录甲（拖进它自己是无落点） |
| 02-拖拽目标 | 空目录，往里拖 |
| 03-长列表 | 120 个文件；把条目贴住列表上下边缘，看拖动时的自动滚动 |
| 04-只读-往里拖会失败 | `chmod 555`，往里拖**必然**报 operation not permitted，这是故意的 |
| 05-各类文件 | PNG、2MB 大文件、zip，看图标与大小列 |
| 06-长目录-200 | 200 个文件；分栏视图里用键盘走选中，看当前栏是否跟着滚 |
| 07-隐藏文件 | `.env`、`.gitignore`、`.github/`；验搜索态里拨「显示隐藏文件」后结果跟着变 |
| 08-大目录-搜索-3000 | 30 个子目录共 3000 个文件；搜索跑得够久，验跑动中重跑 |

验收顺序：

1. 01 的文件拖到 02：默认移动，指针是普通箭头
2. 同上按住 ⌥ 且不移动鼠标：指针变复制（带加号），松手是复制
3. 拖到左侧固定区 / 左下暂存区：指针变别名箭头，文件不动
4. `子目录甲` 拖进它自己：无落点，拖影小字收起、状态栏不说话
5. 拖进 04-只读：报错提示要说清是哪个文件、哪个目标
6. 从 Finder 复制文件回 Bay 按 ⌘V
7. 打开 06-长目录-200，切「分栏」，把面板压到只看十几行：
   - 选中第一项按住 ↓ 到第 16 行以后：当前栏跟着滚，选中项始终完整可见（贴边留一行，不居中跳）
   - 连按 ↓ 二十次：一路连续下滚，没有「滚一下弹回」
   - 停一下等祖先栏到货 / 重画：选中项位置不变
   - 祖先栏不动：左边栏的竖向位置、整块栏链的横向位置都不跳
   - Home / End / 键入定位同样把选中项滚进当前栏
8. 打开 07-隐藏文件，进搜索态（过滤框 ⌘↵）搜 `env`：默认搜不到 `.env`；
   按 ⌘⇧. 或菜单 / 设置页拨「显示隐藏文件」：结果当场出现，关掉当场消失；
   连续快速拨两次开关，列表只剩最后一次的结果
9. 打开 08-大目录-搜索-3000，进搜索态（过滤框 ⌘↵）搜 `条目`：
   跑动中连按两三次 ⌘R，展开状态栏的任务浮层：只剩一条「搜索 “条目”」，
   点它的取消能真的取消；正常跑完后状态栏回到无任务态
EOF

echo "沙箱已重建：$R"
echo "文件数：$(find "$R" -type f | wc -l | tr -d ' ')　占用：$(du -sh "$R" | cut -f1)"