import { describe, expect, it } from 'vitest';
import { mdToHtml } from '../src/md';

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
    expect(mdToHtml('**重点**：看 `0.31%`')).toBe('<p><b>重点</b>：看 <code>0.31%</code></p>');
  });

  it('代码围栏里的内容原样保留，不做行内解析', () => {
    const src = '前文\n\n```python\nfor i in x:\n    **not bold**\n```\n\n后文';
    expect(mdToHtml(src)).toBe(
      '<p>前文</p><pre><code>for i in x:\n    **not bold**</code></pre><p>后文</p>',
    );
  });

  it('标题、无序列表、有序列表、引用各有结构', () => {
    expect(mdToHtml('# 季度报告')).toBe('<h3>季度报告</h3>');
    expect(mdToHtml('###### 太深')).toBe('<h6>太深</h6>');
    expect(mdToHtml('### 三级')).toBe('<h5>三级</h5>');
    expect(mdToHtml('- 甲\n- 乙')).toBe('<ul><li>甲</li><li>乙</li></ul>');
    expect(mdToHtml('1. 甲\n2. 乙')).toBe('<ol><li>甲</li><li>乙</li></ol>');
    expect(mdToHtml('> 一句引用')).toBe('<blockquote>一句引用</blockquote>');
  });

  it('HTML 被转义，agent 的文本带不进标签', () => {
    expect(mdToHtml('<img src=x onerror=alert(1)>')).toBe('<p>&lt;img src=x onerror=alert(1)&gt;</p>');
    expect(mdToHtml('`<b>`')).toBe('<p><code>&lt;b&gt;</code></p>');
  });

  it('列表后面接段落不会被吞进列表', () => {
    expect(mdToHtml('- 甲\n\n收尾')).toBe('<ul><li>甲</li></ul><p>收尾</p>');
  });
});
