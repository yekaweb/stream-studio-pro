export class LruMap {
  constructor(maxSize = 300) {
    this.maxSize = Math.max(1, Number(maxSize) || 300);
    this._map = new Map();
  }

  get size() {
    return this._map.size;
  }

  has(key) {
    return this._map.has(key);
  }

  get(key) {
    if (!this._map.has(key)) return undefined;
    const val = this._map.get(key);
    this._map.delete(key);
    this._map.set(key, val);
    return val;
  }

  set(key, value) {
    if (this._map.has(key)) {
      this._map.delete(key);
    }
    this._map.set(key, value);
    while (this._map.size > this.maxSize) {
      const oldestKey = this._map.keys().next().value;
      this._map.delete(oldestKey);
    }
    return this;
  }

  delete(key) {
    return this._map.delete(key);
  }

  values() {
    return this._map.values();
  }

  entries() {
    return this._map.entries();
  }

  clear() {
    this._map.clear();
  }
}
