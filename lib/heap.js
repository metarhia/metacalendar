'use strict';

// The first item is the least one, push and pop take logarithmic time
class Heap {
  #items = [];
  #compare = null;

  constructor(compare) {
    this.#compare = compare;
  }

  get size() {
    return this.#items.length;
  }

  get first() {
    return this.#items[0];
  }

  push(item) {
    const items = this.#items;
    let index = items.length;
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (this.#compare(item, items[parent]) >= 0) break;
      items[index] = items[parent];
      index = parent;
    }
    items[index] = item;
  }

  pop() {
    const [first] = this.#items;
    const last = this.#items.pop();
    if (this.#items.length > 0) this.replaceFirst(last);
    return first;
  }

  replaceFirst(item) {
    const items = this.#items;
    const { length } = items;
    let index = 0;
    while (true) {
      let child = index * 2 + 1;
      if (child >= length) break;
      const right = child + 1;
      if (right < length && this.#compare(items[right], items[child]) < 0) {
        child = right;
      }
      if (this.#compare(item, items[child]) <= 0) break;
      items[index] = items[child];
      index = child;
    }
    items[index] = item;
  }
}

module.exports = { Heap };
