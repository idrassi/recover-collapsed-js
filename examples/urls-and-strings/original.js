// API endpoints
const API = {
  baseUrl: "https://api.example.com/v1",
  docsUrl: "http://docs.example.com/help",
};

function buildUserUrl(id) {
  return `${API.baseUrl}/users/${id}`;
}

// Logging helper
function logFetch(id) {
  console.log("fetching // marker inside string", buildUserUrl(id));
  return buildUserUrl(id);
}
