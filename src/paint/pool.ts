import { availableParallelism } from "node:os"

import type { Picture } from "./pixels"
import type { Job } from "./worker"

interface Task {
  job: Job
  done: (pictures: Picture[]) => void
  fail: (error: Error) => void
}

/** Paints pictures on several threads. */
export interface Pool {
  paint(job: Job): Promise<Picture[]>
  /**
   * Paints ahead on every thread and hands the pictures over in order. Each one is only good until
   * the next, because its memory is used again.
   */
  sequence(jobs: Job[]): AsyncGenerator<Picture[]>
  close(): void
}

/** Starts the threads. */
export function createPool(threads: number = availableParallelism()): Pool {
  const queue: Task[] = []
  const idle: Worker[] = []
  const busy = new Map<Worker, Task>()
  /** The memory of pictures that nobody needs any more. */
  const spare: ArrayBuffer[] = []

  /** Gives the next picture to a thread that has just become free. */
  function next(worker: Worker): void {
    busy.delete(worker)
    const task = queue.shift()
    if (!task) {
      idle.push(worker)
      return
    }
    busy.set(worker, task)
    const given = spare.splice(0, task.job.formats.length)
    worker.postMessage({ ...task.job, spare: given }, given)
  }

  const workers = Array.from({ length: threads }, () => {
    const worker = new Worker(new URL("./worker.ts", import.meta.url))
    worker.addEventListener("message", ({ data }: MessageEvent<Picture[]>) => {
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
    new Promise<Picture[]>((done, fail) => {
      queue.push({ job, done, fail })
      const worker = idle.pop()
      if (worker) next(worker)
    })

  return {
    paint,
    async *sequence(jobs) {
      const pending: Promise<Picture[]>[] = []
      let started = 0
      while (started < jobs.length || pending.length > 0) {
        while (started < jobs.length && pending.length < threads * 2)
          pending.push(paint(jobs[started++]!))
        const pictures = await pending.shift()!
        yield pictures
        spare.push(...pictures.map((picture) => picture.buffer))
      }
    },
    close: () => workers.forEach((worker) => worker.terminate()),
  }
}
