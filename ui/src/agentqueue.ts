//! Agent 的「上一次来往时刻」与空闲断开。
//!
//! 一轮的排队与发送（`queueTurn` / `takeTurn`）本来就在 `agent.ts` 里，这里只补
//! 「多久没人用这条命令」这一本账，以及按这本账收进程的定时器。
//! 决定「要不要断开」需要的面板状态由调用方给回调——这个模块不碰界面。

/** 10 分钟没有对话、且用着这条命令的 Agent 面板不在眼前，就把进程放掉——存档还在，重连能接回上文。 */
export const AGENT_IDLE_MS = 10 * 60_000;

const lastUse = new Map<string, number>();

/** 跟这条命令的 agent 有过来往：建会话、发消息、正在看它的面板都算。 */
export function touchAgent(command: string): void {
  if (command) lastUse.set(command, Date.now());
}

export function agentIdleFor(command: string, now = Date.now()): number {
  return now - (lastUse.get(command) ?? 0);
}

export type IdleHooks = {
  /** 现在连着（或正准备连）的命令。 */
  commands: () => string[];
  /** 用着这条命令的 Agent 面板是否在眼前：在眼前就不算空闲。 */
  shown: (command: string) => boolean;
  /** 断开这条命令的进程。 */
  stop: (command: string) => void;
};

/**
 * 每分钟对一次表。面板在眼前就不算空闲——用户可能正在读，断开会把
 * 「正看着的那份对话」换成未连接。断过之后 `touchAgent` 一次，下一条消息会自动重连。
 */
export function startAgentIdleTimer(hooks: IdleHooks): void {
  window.setInterval(() => {
    const now = Date.now();
    for (const command of hooks.commands()) {
      if (hooks.shown(command)) {
        touchAgent(command);
        continue;
      }
      if (now - (lastUse.get(command) ?? 0) < AGENT_IDLE_MS) continue;
      touchAgent(command);
      hooks.stop(command);
    }
  }, 60_000);
}
