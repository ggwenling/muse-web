// jsdom exposes the element but leaves its native modal methods unimplemented.
if (!HTMLDialogElement.prototype.showModal) {
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      value(this: HTMLDialogElement) { this.open = true },
    },
    close: {
      value(this: HTMLDialogElement) { this.open = false },
    },
  })
}
