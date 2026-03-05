/* Example that already has // inside block comments.
   The script should preserve this section. */
const values = [1, 2, 3];

// Render
function render(prefix) {
  return values.map((v) => `${prefix}-${v}`).join(", ");
}

// Demo
function demo() {
  const text = render("item");
  console.log(`Output: ${text}`);
  return text;
}
