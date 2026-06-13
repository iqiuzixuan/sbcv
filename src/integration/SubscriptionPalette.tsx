// SINGBOX-UI: a Palette section that lists parsed subscription nodes from the management
// backend and inserts them onto the canvas as outbounds. Mirrors PaletteSection styling.
import { useEffect, useState } from "react";
import { CloudOff, RefreshCw, Wifi } from "lucide-react";
import { useProjectStore } from "../state/useProjectStore";
import { fetchSubscriptionNodes, AuthRequiredError, type SubscriptionNode } from "./singboxUiApi";

function latencyLabel(node: SubscriptionNode): string {
  if (node.online === false) return "离线";
  if (typeof node.latency === "number" && node.latency > 0) return `${node.latency}ms`;
  return node.protocol;
}

export function SubscriptionPalette() {
  const [nodes, setNodes] = useState<SubscriptionNode[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addSubscriptionOutbounds = useProjectStore((s) => s.addSubscriptionOutbounds);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      setNodes(await fetchSubscriptionNodes());
    } catch (e) {
      if (e instanceof AuthRequiredError) return;
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  function addOne(node: SubscriptionNode) {
    const { added, skipped } = addSubscriptionOutbounds([node.outbound]);
    const { pushToast } = useProjectStore.getState();
    if (added > 0) pushToast({ message: `已添加节点：${node.name}`, tone: "success" });
    else if (skipped > 0) pushToast({ message: `节点已存在：${node.name}`, tone: "info" });
  }

  function addAll() {
    const { added, skipped } = addSubscriptionOutbounds(nodes.map((n) => n.outbound));
    useProjectStore.getState().pushToast({
      message: `已添加 ${added} 个节点${skipped ? `，跳过 ${skipped} 个重复` : ""}`,
      tone: added > 0 ? "success" : "info",
    });
  }

  return (
    <section className="palette-group">
      <h2 style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span>订阅节点</span>
        <span style={{ display: "inline-flex", gap: 8 }}>
          {nodes.length > 0 ? (
            <button type="button" className="palette-doc-link" onClick={addAll} title="将全部节点加入画布">
              全部添加
            </button>
          ) : null}
          <button
            type="button"
            className="palette-doc-link"
            onClick={() => void load()}
            title="刷新订阅节点"
            aria-label="刷新订阅节点"
          >
            <RefreshCw size={12} className={loading ? "status-pill__spinner" : undefined} />
          </button>
        </span>
      </h2>
      {error ? (
        <p style={{ padding: "8px 12px", fontSize: 12, opacity: 0.8 }}>{error}</p>
      ) : loading && nodes.length === 0 ? (
        <p style={{ padding: "8px 12px", fontSize: 12, opacity: 0.8 }}>加载中…</p>
      ) : nodes.length === 0 ? (
        <p style={{ padding: "8px 12px", fontSize: 12, opacity: 0.8 }}>
          暂无订阅节点。先在管理台添加并刷新订阅。
        </p>
      ) : (
        <div className="palette-list">
          {nodes.map((node, i) => {
            const online = node.online !== false;
            return (
              <div className="palette-entry" key={`${node.name}-${i}`}>
                <button
                  type="button"
                  className="palette-add palette-add--ready"
                  onClick={() => addOne(node)}
                  title={`${node.protocol} · ${node.address}:${node.port}`}
                  aria-label={`添加节点 ${node.name}`}
                >
                  {online ? <Wifi size={16} /> : <CloudOff size={16} />}
                  <span>{node.name}</span>
                  <small>{latencyLabel(node)}</small>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
