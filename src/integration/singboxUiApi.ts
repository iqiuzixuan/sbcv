// SINGBOX-UI: bridge between the sbcv canvas and the singbox-ui Go backend.
// The editor is served same-origin under /editor/, so requests are relative and
// carry the session cookie. A 401 means the session expired → bounce to login (/).

const BASE = "/api/singbox";

export class AuthRequiredError extends Error {
  constructor() {
    super("Authentication required");
    this.name = "AuthRequiredError";
  }
}

function redirectToLogin(): never {
  // The management app (and login page) live at the site root.
  window.location.href = "/";
  throw new AuthRequiredError();
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: { ...(init?.headers ?? {}) },
  });
  if (res.status === 401) redirectToLogin();
  return res;
}

/** Load the currently-deployed config.json from the backend (default instance). */
export async function loadConfig(): Promise<string> {
  const res = await request("/config", { method: "GET" });
  if (res.status === 404) {
    // No config saved yet — treat as an empty starting point rather than an error.
    return "{}";
  }
  if (!res.ok) {
    throw new Error(`加载配置失败 (HTTP ${res.status})`);
  }
  return res.text();
}

/** Save the config to the backend (writes config.json; does not restart the container). */
export async function saveConfig(configText: string): Promise<void> {
  const res = await request("/config", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: configText,
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`保存配置失败 (HTTP ${res.status})${msg ? `: ${msg}` : ""}`);
  }
}

/** Restart the sing-box container so the saved config takes effect. */
export async function restartContainer(): Promise<void> {
  const res = await request("/run", { method: "POST" });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(`重启容器失败 (HTTP ${res.status})${msg ? `: ${msg}` : ""}`);
  }
}

// ---- Subscription nodes (bridge into the canvas palette) ----

export type SubscriptionNode = {
  name: string;
  protocol: string;
  address: string;
  port: number;
  outbound: Record<string, unknown>; // ready-to-use sing-box outbound JSON
  latency?: number;
  online?: boolean;
  success_rate?: number;
};

/** Fetch all parsed subscription nodes from the management backend. */
export async function fetchSubscriptionNodes(): Promise<SubscriptionNode[]> {
  const res = await fetch("/api/subscription/nodes", { credentials: "include" });
  if (res.status === 401) redirectToLogin();
  if (!res.ok) {
    throw new Error(`加载订阅节点失败 (HTTP ${res.status})`);
  }
  const data = (await res.json().catch(() => ({}))) as { nodes?: SubscriptionNode[] };
  return data.nodes ?? [];
}
