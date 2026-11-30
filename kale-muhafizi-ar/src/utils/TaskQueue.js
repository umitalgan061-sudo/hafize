export class TaskQueue {
  constructor(options = {}) {
    this.concurrency = options.concurrency || 4;
    this.queue = [];
    this.running = 0;
    this.isPaused = false;
    this.taskIdCounter = 0;
    this.completedTasks = new Map();
    this.failedTasks = new Map();
  }

  add(taskFn, options = {}) {
    const taskId = ++this.taskIdCounter;
    const task = {
      id: taskId,
      fn: taskFn,
      priority: options.priority || 0,
      retries: options.retries || 0,
      retryCount: 0,
      timeout: options.timeout || 30000,
      onProgress: options.onProgress || null,
      metadata: options.metadata || {}
    };

    this.queue.push(task);
    this.queue.sort((a, b) => b.priority - a.priority);
    this.process();

    return new Promise((resolve, reject) => {
      task.resolve = resolve;
      task.reject = reject;
    });
  }

  async process() {
    if (this.isPaused || this.running >= this.concurrency || this.queue.length === 0) {
      return;
    }

    const task = this.queue.shift();
    this.running++;

    const timeoutPromise = new Promise((_, reject) => {
      task.timeoutHandle = setTimeout(() => {
        reject(new Error(`Task ${task.id} timed out after ${task.timeout}ms`));
      }, task.timeout);
    });

    try {
      const result = await Promise.race([
        task.fn((progress) => {
          if (task.onProgress) task.onProgress(progress);
        }),
        timeoutPromise
      ]);

      clearTimeout(task.timeoutHandle);
      this.completedTasks.set(task.id, result);
      task.resolve(result);
    } catch (error) {
      clearTimeout(task.timeoutHandle);

      if (task.retryCount < task.retries) {
        task.retryCount++;
        this.queue.unshift(task);
      } else {
        this.failedTasks.set(task.id, error);
        task.reject(error);
      }
    } finally {
      this.running--;
      this.process();
    }
  }

  pause() {
    this.isPaused = true;
  }

  resume() {
    this.isPaused = false;
    this.process();
  }

  clear() {
    this.queue = [];
    this.completedTasks.clear();
    this.failedTasks.clear();
  }

  getStats() {
    return {
      pending: this.queue.length,
      running: this.running,
      completed: this.completedTasks.size,
      failed: this.failedTasks.size,
      isPaused: this.isPaused
    };
  }

  getResult(taskId) {
    return this.completedTasks.get(taskId);
  }

  getError(taskId) {
    return this.failedTasks.get(taskId);
  }
}

export const globalTaskQueue = new TaskQueue({ concurrency: 4 });