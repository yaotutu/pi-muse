export const createScheduler = (
  config: { schedulerIntervalMs: number },
  dispatch: () => Promise<void>,
) => {
  let timer: NodeJS.Timeout | undefined;
  let pending: Promise<void> | undefined;
  let closing: Promise<void> | undefined;

  const tick = () => {
    if (pending || closing) return;
    pending = Promise.resolve().then(dispatch)
      .catch(() => { console.warn("[pi-muse] Scheduled tasks could not be dispatched"); })
      .finally(() => { pending = undefined; });
  };

  return {
    start: () => {
      if (timer || closing) return;
      timer = setInterval(tick, config.schedulerIntervalMs);
    },
    close: () => {
      clearInterval(timer);
      return closing ??= pending ?? Promise.resolve();
    },
  };
};

export type Scheduler = ReturnType<typeof createScheduler>;
