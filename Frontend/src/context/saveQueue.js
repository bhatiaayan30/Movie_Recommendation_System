// Each resource keeps its own FIFO. A failed head stays in place for retry.
export function createSaveQueue(notify) {
  let active = true;
  const jobs = [];
  let running = null;
  let failed = false;
  const report = status => { if (active) notify(status); };

  function flush() {
    if (running) return running;
    if (!jobs.length || !active) return Promise.resolve(true);
    failed = false;
    report("saving");
    running = Promise.resolve().then(async () => {
      while (active && jobs.length) {
        await jobs[0]();
        jobs.shift();
      }
      report("");
      return true;
    }).catch(error => {
      failed = true;
      report(error.message || "Save failed.");
      return false;
    }).finally(() => { running = null; });
    return running;
  }

  return {
    add(job) {
      if (!active) return;
      jobs.push(job);
      if (!failed) void flush();
    },
    flush,
    pending: () => jobs.length > 0,
    close() { active = false; jobs.length = 0; },
  };
}

export function sortHistory(movies) {
  return [...movies].sort((a, b) => (b.watchedAt || 0) - (a.watchedAt || 0) || Number(a.id) - Number(b.id));
}
