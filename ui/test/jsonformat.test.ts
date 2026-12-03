import { describe, expect, it } from 'vitest';
import { formatJsonText } from '../src/jsonformat';

describe('formatJsonText', () => {
  it('只重排缩进：嵌套 2 空格、冒号后一个空格', () => {
    expect(formatJsonText('{"a":1,"b":[1,2]}')).toBe('{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n}\n');
  });

  it('字面量一个字节都不动：大整数、1.0、1e400、重复键', () => {
    const source = '{"id":12345678901234567890,"price":1.0,"exp":1e400,"dup":1,"dup":2}';
    expect(formatJsonText(source)).toBe(
      '{\n  "id": 12345678901234567890,\n  "price": 1.0,\n  "exp": 1e400,\n  "dup": 1,\n  "dup": 2\n}\n',
    );
  });

  it('字符串里的标点与空白整体保留', () => {
    expect(formatJsonText('{"k":"a, } : \\"b\\"  c"}')).toBe('{\n  "k": "a, } : \\"b\\"  c"\n}\n');
  });

  it('空容器不摊成三行', () => {
    expect(formatJsonText('{"a":{},"b":[]}')).toBe('{\n  "a": {},\n  "b": []\n}\n');
  });

  it('幂等：重排过的再跑一次不变', () => {
    const once = formatJsonText('[{"a":1},{"b":[true,false,null]}]');
    expect(formatJsonText(once)).toBe(once);
  });

  it('空串与纯空白不凭空造出内容', () => {
    expect(formatJsonText('')).toBe('');
    expect(formatJsonText('  \n')).toBe('');
  });
});
