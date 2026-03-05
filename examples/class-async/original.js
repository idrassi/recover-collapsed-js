// In-memory store
class Store {
  constructor() {
    this.items = [];
  }

  // Add item
  add(item) {
    this.items.push(item);
    return this.items.length;
  }

  // Async save
  async saveAll() {
    return this.items.map((item, idx) => ({ id: idx + 1, ...item }));
  }
}

async function main() {
  const store = new Store();
  store.add({ title: "A" });
  store.add({ title: "B" });
  return store.saveAll();
}
