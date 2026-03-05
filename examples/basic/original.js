// Configuration
const config = { retries: 3, timeoutMs: 1500 };

function runTask(name) {
  if (!name) {
    throw new Error("name is required");
  }
  return `${name}:${config.retries}:${config.timeoutMs}`;
}

// Export for tests
if (typeof module !== "undefined") {
  module.exports = { runTask };
}
