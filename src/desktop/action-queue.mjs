/**
 * Serializes UI automation actions for a single desktop client.
 */
export class DesktopActionQueue {
  constructor() {
    this.tail = Promise.resolve()
  }

  enqueue(task) {
    const next = this.tail.then(() => task()).catch((error) => {
      error.queueError = true
      throw error
    })
    this.tail = next.catch(() => {})
    return next
  }
}
