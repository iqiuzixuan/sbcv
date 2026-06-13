import {
  Braces,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  CircleX,
  CloudDownload,
  CloudUpload,
  Download,
  ExternalLink,
  FileCheck2,
  FolderOpen,
  Github,
  Home,
  LoaderCircle, Monitor, Moon, Sun, } from "lucide-react";
import { lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useShallow } from "zustand/react/shallow";
import type { ChangeEvent } from "react";
import { blockingExportErrors, exportConfigGated } from "./exportConfig";
import { createConfigExport } from "../domain/serialization";
import { AuthRequiredError, loadConfig, restartContainer, saveConfig } from "../integration/singboxUiApi";
import { LazyLayerBoundary } from "./LazyLayerBoundary";
import { summarizeDiagnostics } from "../domain/diagnostics";
import { nodeIdForDiagnosticPath } from "../domain/diagnosticTargets";
import { SING_BOX_TARGETS, targetFromVersion } from "../domain/targets";
import { useProjectStore } from "../state/useProjectStore";
import type { Diagnostic, SingBoxConfig, SingBoxTargetId } from "../domain/types";
import { GITHUB_REPO_URL } from "./appLinks";
import { DiagnosticsPopover } from "./DiagnosticsPopover";
import { SbcvLogo } from "./SbcvLogo";
import { useTheme, type ThemePreference } from "../state/useTheme";

const ConfigJsonViewerDialog = lazy(() =>
  import("./ConfigJsonViewerDialog").then((module) => ({ default: module.ConfigJsonViewerDialog })),
);

// Whether the current config holds user work worth confirming before an import overwrites it (A26).
export function configHasContent(config: SingBoxConfig): boolean {
  const len = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  const has = (value: unknown) => value !== undefined && value !== null;
  const c = config as Record<string, unknown>;
  return (
    len(config.inbounds) > 0 ||
    len(config.outbounds) > 0 ||
    len(config.endpoints) > 0 ||
    len(config.services) > 0 ||
    len(c.certificate_providers) > 0 ||
    len(c.http_clients) > 0 ||
    len(config.route?.rules) > 0 ||
    len(config.route?.rule_set) > 0 ||
    has(config.route?.final) ||
    len(config.dns?.servers) > 0 ||
    len(config.dns?.rules) > 0 ||
    has(config.dns?.final) ||
    // settings-only nodes (palette-creatable as single-node configs)
    has(c.log) ||
    has(c.ntp) ||
    has(c.certificate) ||
    has(c.experimental)
  );
}

// createSbcvFileName moved to ./exportConfig (shared with the mobile sheet); re-exported for
// back-compat with existing importers (MobileMenuSheet, tests).
export { createSbcvFileName } from "./exportConfig";

export function TopBar() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const brandMenuRef = useRef<HTMLDivElement>(null);
  const {
    channel,
    version,
    setTarget,
    diagnostics,
    officialDiagnostics,
    validateNow,
    runOfficialCheck,
    importJson,
    config,
    focusNode,
    goHome,
    checkNotice,
    isChecking,
    isOfficialChecking,
    officialCheckConfigured,
  } = useProjectStore(
    useShallow((state) => ({
      channel: state.channel,
      version: state.version,
      setTarget: state.setTarget,
      diagnostics: state.diagnostics,
      officialDiagnostics: state.officialDiagnostics,
      validateNow: state.validateNow,
      runOfficialCheck: state.runOfficialCheck,
      importJson: state.importJson,
      config: state.config,
      focusNode: state.focusNode,
      goHome: state.goHome,
      checkNotice: state.checkNotice,
      isChecking: state.isChecking,
      isOfficialChecking: state.isOfficialChecking,
      officialCheckConfigured: state.officialCheckConfigured,
    })),
  );
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [brandMenuOpen, setBrandMenuOpen] = useState(false);
  const { preference: themePreference, setPreference: setThemePreference } = useTheme();
  const [jsonViewerOpen, setJsonViewerOpen] = useState(false);

  const allDiagnostics = useMemo(
    () => [...diagnostics, ...officialDiagnostics],
    [diagnostics, officialDiagnostics],
  );
  // V2 hard gate: structurally-invalid configs disable Export entirely (no bypass).
  const exportBlockers = useMemo(() => blockingExportErrors(diagnostics), [diagnostics]);
  const resolveFocusTarget = useCallback(
    (diagnostic: Diagnostic) => nodeIdForDiagnosticPath(diagnostic.path, useProjectStore.getState().config),
    [],
  );
  const handleDiagnosticFocus = useCallback(
    (nodeId: string) => {
      focusNode(nodeId);
      setPopoverOpen(false);
    },
    [focusNode],
  );
  const status = summarizeDiagnostics(allDiagnostics);
  const busy = isChecking || isOfficialChecking;
  const pillState = busy ? "checking" : status;
  const target = targetFromVersion(channel, version);
  const StatusIcon =
    pillState === "checking" ? LoaderCircle : pillState === "error" ? CircleX : pillState === "warning" ? CircleAlert : CheckCircle2;

  // While checking, the pill cycles through two phases so the user can see
  // which leg is in flight. validateNow lands in ~250ms; the binary call
  // can take a few hundred ms more (the worker forwards to a Cloudflare
  // Container that spawns sing-box).
  const checkingPhase: "both" | "local" | "binary" | null =
    isChecking && isOfficialChecking
      ? "both"
      : isChecking
        ? "local"
        : isOfficialChecking
          ? "binary"
          : null;
  const statusLabel = (() => {
    if (checkingPhase === "both") return "Checking";
    if (checkingPhase === "local") return "Parsing JSON";
    if (checkingPhase === "binary") return `Running sing-box ${target.version}`;
    if (pillState === "error") return "Invalid";
    if (pillState === "warning") return "Warning";
    return "Valid";
  })();
  const statusTitle = (() => {
    if (checkingPhase === "both") return "Running checks...";
    if (checkingPhase === "local") return "Parsing JSON and running the semantic validator.";
    if (checkingPhase === "binary") return `Running sing-box ${target.version} validation...`;
    return checkNotice || statusLabel;
  })();

  const pillInteractive = pillState !== "checking";
  const popoverTone: "valid" | "warning" | "error" =
    pillState === "error" ? "error" : pillState === "warning" ? "warning" : "valid";

  useEffect(() => {
    if (!brandMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!brandMenuRef.current?.contains(event.target as Node)) setBrandMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setBrandMenuOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [brandMenuOpen]);

  function runCheck() {
    validateNow();
    void runOfficialCheck();
  }

  async function exportConfig() {
    // W5 (M1): when the official sing-box binary check is configured, PROVE validity before export —
    // run it and gate on its non-platform (structural) errors too, not just the semantic heuristic.
    // Platform/OS-specific official errors stay advisory (handled in blockingExportErrors), so a config
    // authored for another target OS is never blocked. Without an endpoint, the semantic gate is the only
    // one (and the UX says so). The semantic slice is never cleared mid-flight, so the gate can't be raced.
    let gateDiagnostics = diagnostics;
    if (officialCheckConfigured) {
      await runOfficialCheck();
      gateDiagnostics = [...diagnostics, ...useProjectStore.getState().officialDiagnostics];
    }
    const outcome = exportConfigGated(useProjectStore.getState().config, gateDiagnostics);
    if (!outcome.exported && outcome.reason === "blocked") {
      // Belt-and-suspenders if the disabled button is somehow bypassed: surface why + open the list.
      useProjectStore.getState().pushToast({
        message: `Fix ${outcome.errors.length} structural error${outcome.errors.length === 1 ? "" : "s"} before exporting.`,
        tone: "error",
      });
      setPopoverOpen(true);
    }
  }

  // SINGBOX-UI: pull the live config.json off the backend onto the canvas.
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
        pushToast({ message: "已从服务器加载配置", tone: "success", action: { label: "撤销", onAct: undo } });
      } else {
        pushToast({ message: `加载失败：${result.error}`, tone: "error", durationMs: 8000 });
      }
    } catch (error) {
      if (error instanceof AuthRequiredError) return;
      useProjectStore.getState().pushToast({ message: (error as Error).message, tone: "error", durationMs: 8000 });
    }
  }

  // SINGBOX-UI: gate exactly like Export (structural errors hard-block, warnings confirm),
  // but push the normalized config to the backend and offer to restart the container.
  async function handlePublish() {
    let gateDiagnostics = diagnostics;
    if (officialCheckConfigured) {
      await runOfficialCheck();
      gateDiagnostics = [...diagnostics, ...useProjectStore.getState().officialDiagnostics];
    }
    const blockers = blockingExportErrors(gateDiagnostics);
    const { pushToast } = useProjectStore.getState();
    if (blockers.length > 0) {
      pushToast({
        message: `发布前请先修复 ${blockers.length} 个结构性错误`,
        tone: "error",
      });
      setPopoverOpen(true);
      return;
    }
    const warnings = gateDiagnostics.filter((d) => d.level === "warning" && d.source === "semantic");
    if (warnings.length > 0 && !window.confirm(`配置有 ${warnings.length} 个警告，仍要发布吗？`)) return;

    const configText = createConfigExport(useProjectStore.getState().config).contents;
    try {
      await saveConfig(configText);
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
    if (configHasContent(config) && !window.confirm("Import replaces your current configuration. Continue?")) {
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
  }

  return (
    <header className="topbar">
      <div className="brand-menu-host" ref={brandMenuRef}>
        <div className="brand-bar">
          <button
            type="button"
            className={`brand ${brandMenuOpen ? "brand--open" : ""}`}
            onClick={() => setBrandMenuOpen((open) => !open)}
            aria-label="Open sbcv.app menu"
            aria-haspopup="menu"
            aria-expanded={brandMenuOpen}
            data-testid="brand-menu-toggle"
          >
            <span className="brand-mark" aria-hidden>
              <SbcvLogo />
            </span>
            <span className="brand-title">sbcv</span>
            <ChevronDown className="brand-chevron" size={15} aria-hidden />
          </button>
          {/* Expanded product name as a non-clickable tagline beside the toggle (same pill). */}
          <span className="brand-tagline">sing-box configuration visualizer</span>
        </div>
        {brandMenuOpen ? (
          <div className="brand-menu" role="menu" aria-label="sbcv.app menu">
            <div className="brand-menu__intro">
              <SbcvLogo animated className="brand-menu__logo" />
              <div>
                <strong>sbcv.app</strong>
                <span>sing-box configuration visualizer</span>
              </div>
            </div>
            <a className="brand-menu__item" role="menuitem" href="/">
              <ExternalLink size={17} />
              <span>返回管理台</span>
            </a>
            <button
              type="button"
              className="brand-menu__item"
              role="menuitem"
              onClick={() => {
                goHome();
                setBrandMenuOpen(false);
              }}
            >
              <Home size={17} />
              <span>Reset view</span>
            </button>
            <button
              type="button"
              className="brand-menu__item"
              role="menuitem"
              onClick={() => {
                setBrandMenuOpen(false);
                setJsonViewerOpen(true);
              }}
            >
              <Braces size={17} />
              <span>View JSON</span>
            </button>
            <button
              type="button"
              className="brand-menu__item"
              role="menuitem"
              data-testid="load-from-server"
              onClick={() => {
                setBrandMenuOpen(false);
                void handleLoadFromServer();
              }}
            >
              <CloudDownload size={17} />
              <span>从服务器加载</span>
            </button>
            <button
              type="button"
              className="brand-menu__item"
              role="menuitem"
              onClick={() => {
                setBrandMenuOpen(false);
                fileInputRef.current?.click();
              }}
            >
              <FolderOpen size={17} />
              <span>Import JSON</span>
            </button>
            <button
              type="button"
              className="brand-menu__item"
              role="menuitem"
              data-testid="export-button"
              disabled={exportBlockers.length > 0}
              aria-disabled={exportBlockers.length > 0}
              title={
                exportBlockers.length > 0
                  ? `Fix ${exportBlockers.length} structural error${exportBlockers.length === 1 ? "" : "s"} before exporting — open the status pill to see them.`
                  : "Downloads a normalized config: empty fields are dropped and shorthand values are expanded to sing-box's canonical form, so a re-imported file may differ textually from your original but sing-box reads it identically."
              }
              onClick={() => {
                setBrandMenuOpen(false);
                void exportConfig();
              }}
            >
              <Download size={17} />
              <span>Export JSON</span>
            </button>
            <button
              type="button"
              className="brand-menu__item"
              role="menuitem"
              data-testid="publish-button"
              disabled={exportBlockers.length > 0}
              aria-disabled={exportBlockers.length > 0}
              title={
                exportBlockers.length > 0
                  ? `发布前请先修复 ${exportBlockers.length} 个结构性错误`
                  : "保存配置到服务器并可选择重启 sing-box 容器使其生效"
              }
              onClick={() => {
                setBrandMenuOpen(false);
                void handlePublish();
              }}
            >
              <CloudUpload size={17} />
              <span>发布并应用</span>
            </button>
            <div className="brand-menu__theme" role="group" aria-label="Theme">
              {(
                [
                  ["system", "System", Monitor],
                  ["dark", "Dark", Moon],
                  ["light", "Light", Sun],
                ] as const
              ).map(([value, label, Icon]) => (
                <button
                  key={value}
                  type="button"
                  className={themePreference === value ? "is-active" : undefined}
                  aria-pressed={themePreference === value}
                  data-testid={`theme-${value}`}
                  onClick={() => setThemePreference(value as ThemePreference)}
                >
                  <Icon size={14} aria-hidden />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <a className="brand-menu__item" role="menuitem" href={GITHUB_REPO_URL} target="_blank" rel="noreferrer">
              <Github size={17} />
              <span>GitHub</span>
              <ExternalLink className="brand-menu__external" size={14} aria-hidden />
            </a>
          </div>
        ) : null}
      </div>
      <div className="topbar-actions">
        {SING_BOX_TARGETS.length > 1 ? (
          <label className="channel-select">
            <span>Target</span>
            <select
              aria-label="Sing-box target"
              title="Which sing-box build to validate against."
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
        ) : null}
        <button type="button" onClick={runCheck} disabled={busy}>
          <FileCheck2 size={15} />
          Check
        </button>
        <div className="status-pill-host">
          <button
            key={busy ? `checking-${checkingPhase}` : checkNotice || pillState}
            type="button"
            className={`status-pill status-pill--${pillState} ${checkNotice && !busy && pillState === "valid" ? "status-pill--checked" : ""} ${pillInteractive ? "status-pill--interactive" : ""}`}
            title={statusTitle}
            aria-label={statusLabel}
            aria-haspopup={pillInteractive ? "dialog" : undefined}
            aria-expanded={pillInteractive ? popoverOpen : undefined}
            disabled={!pillInteractive}
            onClick={() => {
              if (pillInteractive) setPopoverOpen((prev) => !prev);
            }}
          >
            <StatusIcon className={pillState === "checking" ? "status-pill__spinner" : undefined} size={14} />
            {statusLabel}
          </button>
          {popoverOpen && pillInteractive ? (
            <DiagnosticsPopover
              diagnostics={allDiagnostics}
              tone={popoverTone}
              onClose={() => setPopoverOpen(false)}
              resolveFocusTarget={resolveFocusTarget}
              onFocus={handleDiagnosticFocus}
            />
          ) : null}
        </div>
      </div>
      <input
        ref={fileInputRef}
        type="file"
        aria-label="Import JSON file"
        accept="application/json,.json"
        className="visually-hidden"
        onChange={handleImport}
      />
      {jsonViewerOpen ? (
        <LazyLayerBoundary onClose={() => setJsonViewerOpen(false)}>
          <ConfigJsonViewerDialog open={jsonViewerOpen} onClose={() => setJsonViewerOpen(false)} />
        </LazyLayerBoundary>
      ) : null}
    </header>
  );
}
