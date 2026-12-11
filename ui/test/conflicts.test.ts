import { beforeEach, describe, expect, it, vi } from 'vitest';

const { askConflict, opResolve } = vi.hoisted(() => ({
  askConflict: vi.fn(),
  opResolve: vi.fn(),
}));
vi.mock('../src/dialogs', () => ({ askConflict: (...args: unknown[]) => askConflict(...args) }));
vi.mock('../src/ipc', () => ({ ipc: { opResolve: (...args: unknown[]) => opResolve(...args) } }));

type Conflicts = typeof import('../src/conflicts');
let conflicts: Conflicts;

const conflict = (opId: string, index: number) => ({
  opId,
  source: `/src/${index}.txt`,
  dest: `/dst/${index}.txt`,
  isDir: false,
});

const hooks = () => ({ waiting: vi.fn(), asked: vi.fn() });

const flush = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

beforeEach(async () => {
  vi.resetModules();
  askConflict.mockReset();
  opResolve.mockReset();
  opResolve.mockResolvedValue(true);
  conflicts = await import('../src/conflicts');
});

describe('conflict queue', () => {
  it('asks one conflict at a time and keeps the order', async () => {
    const order: string[] = [];
    askConflict.mockImplementation(async () => {
      order.push('ask');
      return { decision: 'skip', applyToAll: false };
    });
    opResolve.mockImplementation(async (opId: string) => {
      order.push(`resolve:${opId}`);
      return true;
    });

    const h = hooks();
    conflicts.enqueueConflict(conflict('op1', 1), h);
    conflicts.enqueueConflict(conflict('op1', 2), h);
    await flush();

    expect(order).toEqual(['ask', 'resolve:op1', 'ask', 'resolve:op1']);
    expect(h.waiting).toHaveBeenCalledTimes(2);
    expect(h.asked).toHaveBeenCalledTimes(2);
  });

  it('drops the queued conflicts of a finished operation', async () => {
    let release: () => void = () => {};
    askConflict.mockImplementation(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ decision: 'skip', applyToAll: false });
        }),
    );

    const h = hooks();
    conflicts.enqueueConflict(conflict('op1', 1), h);
    conflicts.enqueueConflict(conflict('op1', 2), h);
    conflicts.enqueueConflict(conflict('op2', 3), h);
    await flush();

    // op1 结束了：它后面排着的那条不再问；别的操作的照旧问。
    conflicts.forgetConflicts('op1');
    release();
    await flush();
    expect(opResolve).toHaveBeenCalledTimes(1);

    release();
    await flush();
    expect(opResolve).toHaveBeenCalledTimes(2);
    expect(opResolve.mock.calls[1][0]).toBe('op2');
  });
});
