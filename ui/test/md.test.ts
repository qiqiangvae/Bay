import { describe, expect, it } from 'vitest';
import { mdTOC, mdToHtml } from '../src/editor/md/md';

describe('markdown 正文渲染', () => {
  it('段落之间各占一段，空串给空串', () => {
    expect(mdToHtml('')).toBe('');
    expect(mdToHtml('   \n\n ')).toBe('');
    expect(mdToHtml('第一段\n\n第二段')).toBe('<p>第一段</p><p>第二段</p>');
  });

  it('软换行接成一段，不吃掉段内空格', () => {
    expect(mdToHtml('第一行\n第二行')).toBe('<p>第一行 第二行</p>');
    expect(mdToHtml('a\nb\n\nc')).toBe('<p>a b</p><p>c</p>');
  });

  it('粗体与行内代码不外泄标记', () => {
    expect(mdToHtml('**重点**：看 `0.31%`')).toBe('<p><strong>重点</strong>：看 <code>0.31%</code></p>');
  });

  it('代码围栏里的内容原样保留，不做行内解析', () => {
    const src = '前文\n\n```python\nfor i in x:\n    **not bold**\n```\n\n后文';
    expect(mdToHtml(src)).toBe(
      '<p>前文</p><pre><code>for i in x:\n    **not bold**</code></pre><p>后文</p>',
    );
  });

  it('标题按原级别出，字号交给样式表', () => {
    expect(mdToHtml('# 季度报告')).toBe('<h1>季度报告</h1>');
    expect(mdToHtml('###### 太深')).toBe('<h6>太深</h6>');
    expect(mdToHtml('### 三级')).toBe('<h3>三级</h3>');
  });

  it('列表、引用、分隔线各有结构', () => {
    expect(mdToHtml('- 甲\n- 乙')).toBe('<ul><li>甲</li><li>乙</li></ul>');
    expect(mdToHtml('1. 甲\n2. 乙')).toBe('<ol><li>甲</li><li>乙</li></ol>');
    expect(mdToHtml('> 一句引用')).toBe('<blockquote>一句引用</blockquote>');
    expect(mdToHtml('a\n\n---\n\nb')).toBe('<p>a</p><hr><p>b</p>');
  });

  it('缩进的是上一项的子项', () => {
    expect(mdToHtml('- 甲\n  - 子一\n  - 子二\n- 乙')).toBe(
      '<ul><li>甲<ul><li>子一</li><li>子二</li></ul></li><li>乙</li></ul>',
    );
  });

  it('表格整块换成 HTML，不是一行一段', () => {
    expect(mdToHtml('| 键 | 做什么 |\n| --- | --- |\n| ⌘T | 新建 |')).toBe(
      '<table><tr><th>键</th><th>做什么</th></tr><tr><td>⌘T</td><td>新建</td></tr></table>',
    );
  });

  it('HTML 被转义，agent 的文本带不进标签', () => {
    expect(mdToHtml('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    expect(mdToHtml('`<b>`')).toBe('<p><code>&lt;b&gt;</code></p>');
  });

  it('列表后面接段落不会被吞进列表', () => {
    expect(mdToHtml('- 甲\n\n收尾')).toBe('<ul><li>甲</li></ul><p>收尾</p>');
  });

  it('链接只放行 http(s) 与页内锚点', () => {
    expect(mdToHtml('[文档](https://example.com/a)')).toBe(
      '<p><a href="https://example.com/a" target="_blank" rel="noreferrer">文档</a></p>',
    );
    expect(mdToHtml('[目录](#md-起步)')).toBe('<p><a href="#md-起步" target="_blank" rel="noreferrer">目录</a></p>');
    // 其它 scheme 只留字面文字，点不动。
    expect(mdToHtml('[坏](javascript:alert)')).toBe('<p>坏</p>');
    expect(mdToHtml('[坏](data:text/html,x)')).toBe('<p>坏</p>');
  });

  it('要目录时才给标题 id', () => {
    expect(mdToHtml('## 起步')).toBe('<h2>起步</h2>');
    expect(mdToHtml('## 起步', { anchor: true })).toBe('<h2 id="md-起步">起步</h2>');
    expect(mdTOC(mdToHtml('## 起步\n\n### 小节\n\n## v0.1.14', { anchor: true }))).toEqual([
      { id: 'md-起步', text: '起步' },
      { id: 'md-v0-1-14', text: 'v0.1.14' },
    ]);
  });

  it('任务清单渲染成勾选框，方括号不外泄', () => {
    const html = mdToHtml('- [ ] 待办\n- [x] 完成');
    expect(html).toContain('<li class="task">');
    expect(html).toContain('<input class="mdtask" type="checkbox" disabled>');
    expect(html).toContain('<input class="mdtask" type="checkbox" disabled checked>');
    expect(html).not.toContain('[ ]');
    expect(html).not.toContain('[x]');
  });

  it('图片落成一枚说明，不吐出裸的感叹号与地址', () => {
    expect(mdToHtml('![结构图](assets/a.png)')).toBe(
      '<p><span class="mdimg" title="assets/a.png">结构图</span></p>',
    );
    // 没有 alt 时用文件名；外链也不在这里取，只当说明。
    expect(mdToHtml('![](https://x.test/b.png)')).toContain('title="https://x.test/b.png"');
    expect(mdToHtml('![](https://x.test/b.png)')).toContain('>b.png<');
  });
});
