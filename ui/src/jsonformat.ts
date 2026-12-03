/**
 * JSON 的格式化：只重排缩进与空白，字面量一个字节都不动。
 *
 * 不走 `JSON.parse → JSON.stringify`：那样会把大整数压成 double、`1.0` 变 `1`、`1e400` 变 `null`、
 * 重复键并成一个——格式化不该改内容。这里按字符扫一遍，字符串整体跳过，只认括号、逗号、冒号。
 * 合不合法由调用方先问 `JSON.parse`（错误文案也从那儿来）；这个函数只保证合法输入原样重排。
 */
export function formatJsonText(source: string): string {
  const tokens = tokensOf(source);
  if (!tokens.length) return '';
  let out = '';
  let depth = 0;
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === '{' || token === '[') {
      const close = token === '{' ? '}' : ']';
      // 空容器写成 `{}` / `[]`，不摊成三行。
      if (tokens[i + 1] === close) {
        out += `${token}${close}`;
        i++;
        continue;
      }
      depth++;
      out += `${token}\n${'  '.repeat(depth)}`;
      continue;
    }
    if (token === '}' || token === ']') {
      depth = Math.max(0, depth - 1);
      out += `\n${'  '.repeat(depth)}${token}`;
      continue;
    }
    if (token === ',') {
      out += `,\n${'  '.repeat(depth)}`;
      continue;
    }
    if (token === ':') {
      out += ': ';
      continue;
    }
    out += token;
  }
  return `${out}\n`;
}

/** 切成「字符串 / 标点 / 其余字面量」三类 token：字符串里的标点与空白整体保留。 */
function tokensOf(source: string): string[] {
  const tokens: string[] = [];
  let i = 0;
  while (i < source.length) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '"') {
      const start = i++;
      while (i < source.length) {
        if (source[i] === '\\') i += 2;
        else if (source[i] === '"') {
          i++;
          break;
        } else i++;
      }
      tokens.push(source.slice(start, i));
      continue;
    }
    if ('{}[],:'.includes(ch)) {
      tokens.push(ch);
      i++;
      continue;
    }
    const start = i;
    while (i < source.length && !' \t\n\r{}[],:'.includes(source[i])) i++;
    tokens.push(source.slice(start, i));
  }
  return tokens;
}
