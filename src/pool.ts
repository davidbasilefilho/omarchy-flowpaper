import { availableParallelism } from "node:os"

import type { Job, Picture } from "./worker"

interface Task {
  job: Job
  done: (picture: Picture) => void
  fail: (error: Error) => void
}

/** Paints pictures on several threads. */
export interface Pool {
  paint(job: Job): Promise<Picture>
  /** Paints ahead on every thread and hands the pictures over in order. */
  sequence(jobs: Job[]): AsyncGenerator<Picture>
  close(): void
}

/** How many threads to use, leaving a few free so that the desktop stays responsive. */
export const defaultThreads = (): number => Math.max(1, availableParallelism() - 4)

/** Starts the threads. */
export function createPool(threads: number = defaultThreads()): Pool {
  const queue: Task[] = []
  const idle: Worker[] = []
  const busy = new Map<Worker, Task>()

  /** Gives the next picture to a thread that has just become free. */
  function next(worker: Worker): void {
    busy.delete(worker)
    const task = queue.shift()
    if (!task) {
      idle.push(worker)
      return
    }
    busy.set(worker, task)
    worker.postMessage(task.job)
  }

  const workers = Array.from({ length: threads }, () => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url))
    worker.addEventListener("message", ({ data }: MessageEvent<Picture>) => {
      busy.get(worker)?.done(data)
      next(worker)
    })
    worker.addEventListener("error", (event) => {
      busy.get(worker)?.fail(new Error(event.message))
      next(worker)
    })
    idle.push(worker)
    return worker
  })

  const paint = (job: Job) =>
    new Promise<Picture>((done, fail) => {
      queue.push({ job, done, fail })
      const worker = idle.pop()
      if (worker) next(worker)
    })

  return {
    paint,
    async *sequence(jobs) {
      const pending: Promise<Picture>[] = []
      let started = 0
      while (started < jobs.length || pending.length > 0) {
        while (started < jobs.length && pending.length < threads * 2)
          pending.push(paint(jobs[started++]!))
        yield await pending.shift()!
      }
    },
    close: () => workers.forEach((worker) => worker.terminate()),
  }
}
