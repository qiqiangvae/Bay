import { beforeEach, describe, expect, it, vi } from 'vitest';

// 这个模块只用 `window.setInterval`，给它一个最小宿主：别的都不需要。
vi.stubGlobal('window', { setInterval: () => 1 });

type Queue = typeof import('../src/agentqueue');
let queue: Queue;

beforeEach(async () => {
  vi.resetModules();
  queue = await import('../src/agentqueue');
});

/** 手动拨定时器：`startAgentIdleTimer` 用的是 window.setInterval。 */
function withInterval(): { tick: () => void; restore: () => void } {
  const real = window.setInterval;
  let job: (() => void) | undefined;
  (window as unknown as Record<string, unknown>).setInterval = (fn: () => void) => {
    job = fn;
    return 1;
  };
  return {
    tick: () => job?.(),
    restore: () => {
      (window as unknown as Record<string, unknown>).setInterval = real;
    },
  };
}

describe('agent idle timer', () => {
  it('keeps a connected agent that is on screen, and stops an idle one', () => {
    const timers = withInterval();
    const stop = vi.fn();
    queue.startAgentIdleTimer({
      commands: () => ['claude', 'codex'],
      shown: (command) => command === 'claude',
      stop,
    });
    try {
      // codex 从没被 touch 过：算空闲很久了，第一次对表就收。
      timers.tick();
      expect(stop).toHaveBeenCalledTimes(1);
      expect(stop).toHaveBeenCalledWith('codex');
    } finally {
      timers.restore();
    }
  });

  it('gives a fresh touch a full window before stopping it', () => {
    const timers = withInterval();
    const stop = vi.fn();
    queue.touchAgent('codex');
    queue.startAgentIdleTimer({
      commands: () => ['codex'],
      shown: () => false,
      stop,
    });
    try {
      timers.tick();
      expect(stop).not.toHaveBeenCalled();
      expect(queue.agentIdleFor('codex')).toBeLessThan(queue.AGENT_IDLE_MS);
    } finally {
      timers.restore();
    }
  });
});
