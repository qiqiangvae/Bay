import agent from './i18n/agent';
import common from './i18n/common';
import editor from './i18n/editor';
import hosts from './i18n/hosts';
import main from './i18n/main';
import settings from './i18n/settings';
import shell from './i18n/shell';
import shelltool from './i18n/shelltool';
import widgets from './i18n/widgets';

/**
 * 英文译文表：键就是源码里的中文源文案（ADR-0014），按区域拆成几份维护，这里只负责合并。
 * 同一句话只在一个分片里定义 —— `ui/test/i18n.test.ts` 会查重。
 */
const EN: Record<string, string | [string, string]> = {
  ...common,
  ...shell,
  ...widgets,
  ...settings,
  ...main,
  ...agent,
  ...editor,
  ...hosts,
  ...shelltool,
};

export default EN;
