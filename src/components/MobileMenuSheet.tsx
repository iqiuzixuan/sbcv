import { Braces, CloudDownload, CloudUpload, Download, ExternalLink, FolderOpen, Github, LayoutTemplate } from "lucide-react";
import { useRef } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ChangeEvent } from "react";
import { SING_BOX_TARGETS, targetFromVersion } from "../domain/targets";
import type { SingBoxTargetId } from "../domain/types";
import { useTheme, type ThemePreference } from "../state/useTheme";
import { useProjectStore } from "../state/useProjectStore";
import { createConfigExport } from "../domain/serialization";
import { AuthRequiredError, loadConfig, restartContainer, saveConfig } from "../integration/singboxUiApi";
import { GITHUB_REPO_URL } from "./appLinks";
import { BottomSheet } from "./BottomSheet";
import { blockingExportErrors, exportConfigGated } from "./exportConfig";
import { configHasContent } from "./TopBar";

interface MobileMenuSheetProps {
  open: boolean;
  onClose: () => void;
  onOpenTemplates: () => void;
  onOpenJson: () => void;
}

export function MobileMenuSheet({ open, onClose, onOpenTemplates, onOpenJson }: MobileMenuSheetProps) {
  const { preference: themePreference, setPreference: setThemePreference } = useTheme();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { channel, version, setTarget, importJson, diagnostics, runOfficialCheck, officialCheckConfigured } =
    useProjectStore(
      useShallow((state) => ({
        channel: state.channel,
        version: state.version,
        setTarget: state.setTarget,
        importJson: state.importJson,
        diagnostics: state.diagnostics,
        runOfficialCheck: state.runOfficialCheck,
        officialCheckConfigured: state.officialCheckConfigured,
      })),
    );
  const target = targetFromVersion(channel, version);
  // V2 hard gate (parity with desktop): structural errors disable Export entirely.
  const exportBlockers = blockingExportErrors(diagnostics);

  async function exportConfig() {
    // Same hard gate as desktop, incl. W5: gate on the official binary check's structural errors when an
    // endpoint is configured. Only close the sheet when the export actually proceeded.
    if (officialCheckConfigured) await runOfficialCheck();
    const { config, diagnostics: current, officialDiagnostics, pushToast } = useProjectStore.getState();
    const gateDiagnostics = officialCheckConfigured ? [...current, ...officialDiagnostics] : current;
    const outcome = exportConfigGated(config, gateDiagnostics);
    if (outcome.exported) {
      onClose();
    } else if (outcome.reason === "blocked") {
      pushToast({
        message: `Fix ${outcome.errors.length} structural error${outcome.errors.length === 1 ? "" : "s"} before exporting.`,
        tone: "error",
      });
    }
  }

  // SINGBOX-UI: parity with desktop TopBar — load/publish against the Go backend.
  async function handleLoadFromServer() {
    if (
      configHasContent(useProjectStore.getState().config) &&
      !window.confirm("从服务器加载会覆盖当前画布配置，继续？")
    )
      return;
    try {
      const text = await loadConfig();
      const result = importJson(text, { snapshot: true });
      const { pushToast, undo } = useProjectStore.getState();
      if (result.ok) {
        onClose();
        pushToast({ message: "已从服务器加载配置", tone: "success", action: { label: "撤销", onAct: undo } });
      } else {
        pushToast({ message: `加载失败：${result.error}`, tone: "error", durationMs: 8000 });
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) return;
      useProjectStore.getState().pushToast({ message: (error as Error).message, tone: "error", durationMs: 8000 });
    }
  }

  async function handlePublish() {
    if (officialCheckConfigured) await runOfficialCheck();
    const { config, diagnostics: current, officialDiagnostics, pushToast } = useProjectStore.getState();
    const gateDiagnostics = officialCheckConfigured ? [...current, ...officialDiagnostics] : current;
    const blockers = blockingExportErrors(gateDiagnostics);
    if (blockers.length > 0) {
      pushToast({ message: `发布前请先修复 ${blockers.length} 个结构性错误`, tone: "error" });
      return;
    }
    const warnings = gateDiagnostics.filter((d) => d.level === "warning" && d.source === "semantic");
    if (warnings.length > 0 && !window.confirm(`配置有 ${warnings.length} 个警告，仍要发布吗？`)) return;
    try {
      await saveConfig(createConfigExport(config).contents);
      onClose();
      pushToast({ message: "配置已保存到服务器", tone: "success" });
      if (window.confirm("是否重启 sing-box 容器以应用新配置？")) {
        await restartContainer();
        useProjectStore.getState().pushToast({ message: "sing-box 已重启，新配置生效", tone: "success" });
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) return;
      useProjectStore.getState().pushToast({ message: (error as Error).message, tone: "error", durationMs: 8000 });
    }
  }

  async function handleImport(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
    if (file.size > MAX_IMPORT_BYTES) {
      alert(`File too large (${(file.size / 1024 / 1024).toFixed(1)} MB). Maximum import size is 10 MB.`);
      event.target.value = "";
      return;
    }
    // A26: importing replaces the whole config — confirm before clobbering existing work.
    if (configHasContent(useProjectStore.getState().config) && !window.confirm("Import replaces your current configuration. Continue?")) {
      event.target.value = "";
      return;
    }
    const result = importJson(await file.text(), { snapshot: true });
    const { pushToast, undo } = useProjectStore.getState();
    if (result.ok) {
      pushToast({ message: "Configuration imported", tone: "success", action: { label: "Undo", onAct: undo } });
    } else {
      pushToast({ message: `Import failed: ${result.error}`, tone: "error", durationMs: 8000 });
    }
    event.target.value = "";
    onClose();
  }

  return (
    <BottomSheet open={open} onClose={onClose} initialSnap="mid" ariaLabel="Top bar menu" testId="mobile-menu-sheet">
      <div className="mobile-sheet-header">
        <h2>sbcv.app</h2>
        <p className="mobile-sheet-hint">sing-box configuration visualizer</p>
      </div>

      <div className="mobile-menu-section">
        <div className="mobile-menu-field mobile-menu-field--theme">
          <span>Theme</span>
          <div className="mobile-theme-buttons" role="group" aria-label="Theme">
            {(
              [
                ["system", "System"],
                ["dark", "Dark"],
                ["light", "Light"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className={themePreference === value ? "is-active" : undefined}
                aria-pressed={themePreference === value}
                data-testid={`mobile-theme-${value}`}
                onClick={() => setThemePreference(value as ThemePreference)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <label className="mobile-menu-field">
          <span>Target</span>
          <select
            aria-label="Sing-box target"
            value={target.id}
            onChange={(event) => setTarget(event.target.value as SingBoxTargetId)}
          >
            {SING_BOX_TARGETS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ul className="mobile-menu-actions">
        <li>
          <button type="button" className="mobile-row-button" onClick={() => { onClose(); onOpenTemplates(); }}>
            <LayoutTemplate size={18} />
            <span className="mobile-row-button__title">Templates</span>
            <span className="mobile-row-button__meta">Replace config with a preset</span>
          </button>
        </li>
        <li>
          <button type="button" className="mobile-row-button" onClick={() => { onClose(); onOpenJson(); }}>
            <Braces size={18} />
            <span className="mobile-row-button__title">View JSON</span>
            <span className="mobile-row-button__meta">Read-only canonical config</span>
          </button>
        </li>
        <li>
          <button type="button" className="mobile-row-button" onClick={handleLoadFromServer}>
            <CloudDownload size={18} />
            <span className="mobile-row-button__title">从服务器加载</span>
            <span className="mobile-row-button__meta">拉取当前部署的配置到画布</span>
          </button>
        </li>
        <li>
          <button type="button" className="mobile-row-button" onClick={() => fileInputRef.current?.click()}>
            <FolderOpen size={18} />
            <span className="mobile-row-button__title">Import JSON</span>
            <span className="mobile-row-button__meta">Load a sing-box config file</span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className="mobile-row-button"
            onClick={exportConfig}
            disabled={exportBlockers.length > 0}
            aria-disabled={exportBlockers.length > 0}
          >
            <Download size={18} />
            <span className="mobile-row-button__title">Export</span>
            <span className="mobile-row-button__meta">
              {exportBlockers.length > 0
                ? `Fix ${exportBlockers.length} structural error${exportBlockers.length === 1 ? "" : "s"} first`
                : "Normalized .json — empty fields dropped, shorthands expanded"}
            </span>
          </button>
        </li>
        <li>
          <button
            type="button"
            className="mobile-row-button"
            onClick={handlePublish}
            disabled={exportBlockers.length > 0}
            aria-disabled={exportBlockers.length > 0}
          >
            <CloudUpload size={18} />
            <span className="mobile-row-button__title">发布并应用</span>
            <span className="mobile-row-button__meta">
              {exportBlockers.length > 0 ? `先修复 ${exportBlockers.length} 个结构性错误` : "保存到服务器并可重启容器生效"}
            </span>
          </button>
        </li>
        <li>
          <a className="mobile-row-button mobile-row-link" href="/">
            <ExternalLink size={18} />
            <span className="mobile-row-button__title">返回管理台</span>
            <span className="mobile-row-button__meta">订阅、容器、证书等管理</span>
          </a>
        </li>
        <li>
          <a className="mobile-row-button mobile-row-link" href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">
            <Github size={18} />
            <span className="mobile-row-button__title">GitHub</span>
            <span className="mobile-row-button__meta">JegoVPN/sbcv</span>
            <ExternalLink className="mobile-row-button__external" size={14} aria-hidden />
          </a>
        </li>
      </ul>

      <input
        ref={fileInputRef}
        type="file"
        aria-label="Import JSON file"
        accept="application/json,.json"
        className="visually-hidden"
        onChange={handleImport}
      />
    </BottomSheet>
  );
}
