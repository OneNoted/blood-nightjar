"use strict";

globalThis.Nightjar = class Nightjar {
  #library;
  #handle;

  static async open(bytes, files) {
    const { instance } = await WebAssembly.instantiate(bytes);
    return new Nightjar(instance.exports, files);
  }

  constructor(library, files) {
    this.#library = library;
    this.#handle = this.#send(files, (at, size) => library.nightjar_open(at, size));
    if (!this.#handle) throw new Error("Nightjar cannot read this list of files");
  }

  ask(question) {
    return this.#receive(this.#send(question, (at, size) => this.#library.nightjar_ask(this.#handle, at, size)));
  }

  atlas(request) {
    return this.#receive(this.#send(request, (at, size) => this.#library.nightjar_atlas(this.#handle, at, size)));
  }

  close() {
    this.#library.nightjar_close(this.#handle);
  }

  #send(value, call) {
    const bytes = new TextEncoder().encode(JSON.stringify(value));
    return this.#borrow(bytes.length, at => {
      new Uint8Array(this.#library.memory.buffer, at, bytes.length).set(bytes);
      return call(at, bytes.length);
    });
  }

  #receive(length) {
    const size = length >>> 0;
    if (!size) throw new Error("This Nightjar is closed, open it again");
    const answer = this.#borrow(size, at => {
      this.#library.nightjar_reply(this.#handle, at, size);
      return JSON.parse(new TextDecoder().decode(new Uint8Array(this.#library.memory.buffer, at, size)));
    });
    if (answer.error) throw new Error(answer.error);
    return answer;
  }

  #borrow(size, use) {
    const at = this.#library.blood_alloc(size, 1) >>> 0;
    if (!at) throw new Error("Nightjar has no memory left");
    try { return use(at); } finally { this.#library.blood_free(at, size); }
  }
};
