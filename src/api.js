const API_BASE = import.meta.env.VITE_API_URL || "";
let token = localStorage.getItem("lifelink-token") || "";

export function setToken(value) {
  token = value || "";
  if (token) localStorage.setItem("lifelink-token", token);
  else localStorage.removeItem("lifelink-token");
}

export async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json", ...options.headers };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response;
  try {
    response = await fetch(`${API_BASE}/api${path}`, {
      ...options,
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error("Couldn't reach the LifeLine API. Check that the server is running and try again.");
  }
  const isJson = response.headers.get("content-type")?.includes("application/json");
  let data = {};
  if (isJson) {
    try { data = await response.json(); }
    catch { throw new Error("The LifeLine API returned an invalid response."); }
  }
  if (!response.ok) {
    if (response.status === 401 && path !== "/auth/login") setToken("");
    throw new Error(data.error || (response.status >= 500
      ? "The LifeLine API is temporarily unavailable. Please try again."
      : `The request failed (${response.status}).`));
  }
  if (!isJson) throw new Error("The LifeLine API returned an unexpected response.");
  return data;
}
