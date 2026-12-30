// Vitest runs under Node; the renderer's TS config intentionally omits Node declarations.
// @ts-expect-error Node built-in types are not included in the frontend TypeScript project.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(relativePath: string): string {
  return readFileSync(new URL(relativePath, import.meta.url), "utf8") as string;
}

function surfaceStyles(component: string, filename: string): string {
  return read(`../components/ui/components/${component}/${filename}.module.css`);
}

const css = read("./global.css");
const surfaceTheme = read("./softsurface-theme.css");
const settingsCss = read("./softsurface-settings.css");
const sidebarCss = surfaceStyles("sidebar", "Sidebar");
const dropdownCss = surfaceStyles("dropdown", "Dropdown");
const toggleCss = surfaceStyles("toggle", "Toggle");
const switchCss = surfaceStyles("switch", "Switch");
const badgeCss = surfaceStyles("badge", "Badge");
const progressCss = surfaceStyles("progress", "Progress");
const buttonCss = surfaceStyles("button", "Button");
const dialogCss = surfaceStyles("dialog", "Dialog");
const switchSource = read("../components/ui/Switch.tsx");
const appearanceSource = read("../lib/appearance.ts");
const traySource = read("../tray/menu.ts");
const trayCss = read("../tray/menu.css");
const loadModelDialogSource = read("../features/server/LoadModelDialog.tsx");

function themeTokens(selector: string, source = css): Record<string, string> {
  const start = source.indexOf(`${selector} {`);
  expect(start).toBeGreaterThanOrEqual(0);
  const end = source.indexOf("\n}", start);
  expect(end).toBeGreaterThan(start);

  return Object.fromEntries(
    [...source.slice(start, end).matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g)].map((match) => [
      match[1],
      match[2].trim(),
    ]),
  );
}

const light = themeTokens(":root");
const dark = { ...light, ...themeTokens(':root[data-theme="dark"]') };
const surfaceLight = { ...light, ...themeTokens(":root", surfaceTheme) };
const surfaceDark = { ...dark, ...themeTokens(":root", surfaceTheme), ...themeTokens(':root[data-theme="dark"]', surfaceTheme) };

function token(theme: Record<string, string>, name: string): string {
  let current = theme[name];
  const visited = new Set([name]);
  let alias = current?.match(/^var\((--[a-z0-9-]+)\)$/);
  while (alias) {
    expect(visited.has(alias[1]), `Circular theme alias: ${name}`).toBe(false);
    visited.add(alias[1]);
    current = theme[alias[1]];
    alias = current?.match(/^var\((--[a-z0-9-]+)\)$/);
  }
  expect(current, `Theme token ${name} must resolve`).toBeDefined();
  return current;
}

function luminance(color: string): number {
  expect(color).toMatch(/^#[0-9a-f]{6}$/i);

  const [red, green, blue] = [1, 3, 5]
    .map((offset) => parseInt(color.slice(offset, offset + 2), 16) / 255)
    .map((value) =>
      value <= 0.04045
        ? value / 12.92
        : ((value + 0.055) / 1.055) ** 2.4,
    );

  return red * 0.2126 + green * 0.7152 + blue * 0.0722;
}

function contrast(foreground: string, background: string): number {
  const first = luminance(foreground);
  const second = luminance(background);
  return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
}

describe("TideStudio TideCode theme parity", () => {
  it("uses the same inverse surface and sidebar hierarchy", () => {
    expect(light["--color-background"]).toBe("#f6f7f6");
    expect(light["--color-sidebar"]).toBe("#eef1ef");
    expect(light["--color-surface"]).toBe("#ffffff");
    expect(dark["--color-background"]).toBe("#0f0f10");
    expect(dark["--color-sidebar"]).toBe("#131314");
    expect(dark["--color-surface"]).toBe("#171718");

    expect(luminance(light["--color-surface"])).toBeGreaterThan(
      luminance(light["--color-background"]),
    );
    expect(luminance(light["--color-background"])).toBeGreaterThan(
      luminance(light["--color-surface-muted"]),
    );
    expect(luminance(dark["--color-background"])).toBeLessThan(
      luminance(dark["--color-surface"]),
    );
    expect(luminance(dark["--color-surface"])).toBeLessThan(
      luminance(dark["--color-surface-muted"]),
    );
    expect(luminance(dark["--color-surface-muted"])).toBeLessThan(
      luminance(dark["--color-surface-raised"]),
    );
  });

  it("uses selected-history green for both action palettes", () => {
    expect(light["--color-action"]).toBe("#d9e9e6");
    expect(light["--color-action-hover"]).toBe("#cfe2de");
    expect(light["--color-action-foreground"]).toBe("#000000");
    expect(dark["--color-action"]).toBe("#223630");
    expect(dark["--color-action-hover"]).toBe("#2a443d");
    expect(dark["--color-action-foreground"]).toBe("#ffffff");
    expect(light["--color-brand-soft-foreground"]).toBe("#000000");
    expect(dark["--color-brand-soft-foreground"]).toBe("#ffffff");

    for (const theme of [light, dark]) {
      expect(theme["--color-action"]).toBe(theme["--color-brand-soft"]);
      expect(theme["--button-primary-background"]).toBe("var(--color-action)");
      expect(theme["--button-primary-background-hover"]).toBe(
        "var(--color-action-hover)",
      );
      expect(theme["--button-primary-foreground"]).toBe(
        "var(--color-action-foreground)",
      );
      expect(theme["--segmented-control-active-surface"]).toBe(
        "var(--color-brand-soft)",
      );

      expect(
        contrast(theme["--color-action-foreground"], theme["--color-action"]),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(theme["--color-brand-soft-foreground"], theme["--color-brand-soft"]),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(theme["--color-foreground"], theme["--color-background"]),
      ).toBeGreaterThanOrEqual(4.5);
      expect(
        contrast(theme["--color-muted-foreground"], theme["--color-background"]),
      ).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("uses a theme-specific brand-border palette and keeps the split divider", () => {
    expect(light["--color-brand-border"]).toBe("#789a93");
    expect(light["--selected-item-border"]).not.toBe("transparent");
    expect(dark["--color-brand-border"]).toBe("transparent");
    expect(dark["--selected-item-border"]).toBe("transparent");
    expect(light["--commit-action-divider"]).toBe("var(--selected-item-border)");
    expect(dark["--commit-action-divider"]).toBe("rgb(255 255 255 / 0.26)");
    expect(dark["--color-border"]).not.toBe("transparent");

    expect(settingsCss).toMatch(/\.studio-runtime-split \[aria-haspopup="menu"\]\s*\{[^}]*border-inline-start: 1px solid var\(--commit-action-divider\)/s);
    const runtimeSource = read("../features/settings/RuntimeSettings.tsx");
    expect(runtimeSource).toContain('layout="attached"');
    expect(runtimeSource).toContain('triggerProps={{ variant: "primary"');
  });

  it("uses the application palette in SoftSurfaceUI controls and surfaces", () => {
    for (const theme of [surfaceLight, surfaceDark]) {
      for (const [primitive, semantic] of [
        ["--ss-bg", "--color-background"],
        ["--ss-panel", "--color-surface"],
        ["--ss-panel-2", "--color-surface-muted"],
        ["--ss-hover", "--color-surface-hover"],
        ["--ss-line", "--color-border"],
        ["--ss-text", "--color-foreground"],
        ["--ss-muted", "--color-muted-foreground"],
        ["--ss-selected", "--color-brand-soft"],
        ["--ss-primary", "--color-action"],
        ["--ss-primary-hover", "--color-action-hover"],
        ["--ss-primary-text", "--color-action-foreground"],
        ["--ss-overlay", "--color-overlay-backdrop"],
      ]) {
        expect(token(theme, primitive)).toBe(token(theme, semantic));
      }

      for (const [foreground, background] of [
        ["--ss-text", "--ss-bg"],
        ["--ss-text", "--ss-selected"],
        ["--ss-text", "--ss-panel"],
        ["--ss-muted", "--ss-panel"],
        ["--ss-muted", "--ss-panel-2"],
        ["--ss-primary-text", "--ss-primary"],
        ["--ss-primary-text", "--ss-primary-hover"],
        ["--ss-green", "--ss-green-bg"],
        ["--ss-amber", "--ss-amber-bg"],
      ]) {
        expect(
          contrast(token(theme, foreground), token(theme, background)),
          `${foreground} on ${background}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
    expect(buttonCss).toContain("--button-background: var(--ss-primary, var(--ss-text))");
    expect(buttonCss).toContain("color: var(--ss-primary-text, var(--ss-bg))");
    expect(sidebarCss).toMatch(/\.item\[data-active="true"\]\s*\{[^}]*background: var\(--ss-selected\);[^}]*color: var\(--ss-text\);/s);
    expect(dropdownCss).toMatch(/\.option\[aria-selected="true"\]\s*\{[^}]*background: var\(--ss-selected\)/s);
    expect(toggleCss).toMatch(/\.toggle\[aria-pressed="true"\]\s*\{[^}]*--button-background: var\(--ss-selected\)/s);
    expect(badgeCss).toMatch(/\.neutral\s*\{[^}]*background: var\(--ss-panel-2\);[^}]*color: var\(--ss-muted\)/s);
    expect(dialogCss).toContain("background: var(--ss-overlay)");
  });

  it("styles both checked and unchecked switches using the canonical primitive", () => {
    expect(switchSource).toContain('from "./components/switch/Switch"');
    expect(switchSource).toContain('onCheckedChange={onChange}');
    expect(switchCss).toMatch(/\.surface\s*\{[^}]*fill: var\(--ss-switch-off-track\)/s);
    expect(switchCss).toMatch(/\.thumb\s*\{[^}]*fill: var\(--ss-switch-off-thumb\)/s);
    expect(switchCss).toMatch(/\.track\[aria-checked="true"\] \.surface\s*\{[^}]*fill: var\(--ss-switch-on-track\)/s);
    expect(switchCss).toMatch(/\.track\[aria-checked="true"\] \.thumb\s*\{[^}]*fill: var\(--ss-switch-on-thumb\)/s);
    for (const theme of [surfaceLight, surfaceDark]) {
      expect(token(theme, "--ss-switch-on-track")).toBe(token(theme, "--ss-primary"));
      expect(token(theme, "--ss-switch-on-thumb")).toBe(token(theme, "--ss-primary-text"));
      expect(token(theme, "--ss-switch-off-thumb")).toBe("#ffffff");
      expect(contrast(token(theme, "--ss-switch-on-thumb"), token(theme, "--ss-switch-on-track"))).toBeGreaterThanOrEqual(3);
      expect(contrast(token(theme, "--ss-switch-off-track"), token(theme, "--ss-panel"))).toBeGreaterThanOrEqual(3);
      expect(contrast(token(theme, "--ss-switch-off-thumb"), token(theme, "--ss-switch-off-track"))).toBeGreaterThanOrEqual(3);
    }
  });

  it("keeps semantic status and progress colors separate from the selected-state accent", () => {
    for (const theme of [surfaceLight, surfaceDark]) {
      for (const name of ["--ss-green", "--ss-red", "--ss-green-solid"]) {
        expect(token(theme, name)).not.toBe(token(theme, "--ss-selected"));
      }
      expect(token(theme, "--ss-green-solid")).toBe(token(theme, "--color-progress-fill"));
      expect(contrast(token(theme, "--color-progress-foreground"), token(theme, "--ss-green-solid"))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(theme, "--ss-green"), token(theme, "--ss-panel-2"))).toBeGreaterThanOrEqual(3);
    }
    expect(progressCss).toMatch(/\[data-tone="success"\]\s*\{[^}]*--progress-color: var\(--ss-green\)/s);
    expect(badgeCss).toMatch(/\.success\s*\{[^}]*background: var\(--ss-green-bg\);[^}]*color: var\(--ss-green\)/s);
  });

  it("propagates resolved light/dark/system appearance to the tray and window", () => {
    expect(appearanceSource).toContain('emit("tidestudio:appearance", { appearance, dark })');
    expect(appearanceSource).toContain('meta[name="theme-color"]');
    expect(traySource).toContain('listen<AppearanceChange>("tidestudio:appearance"');
    expect(traySource).toContain('get_ui_preference');
    expect(traySource).toContain('systemDark.addEventListener("change", applyAppearance)');
    expect(trayCss).toContain(':root[data-theme="dark"]');
    expect(trayCss).toContain('#171718');
  });

  it("preserves the original compact model-memory layout", () => {
    expect(css).toMatch(/\.load-model-settings__memory-card\s*\{[^}]*display: flex;/s);
    expect(css).toMatch(/\.load-model-settings__memory-card\s*\{[^}]*justify-content: space-between;/s);
    expect(css).not.toContain(".load-model-settings__memory-breakdown");
    expect(css).not.toContain(".load-model-settings__memory-note");
  });

  it("keeps the Load Model back button's hover identical to the close button", () => {
    expect(loadModelDialogSource).toContain('className="ui-modal__close load-model-settings__back"');
    expect(css).toMatch(/\.load-model-dialog \.ui-modal__close\s*\{[^}]*width: 26px;[^}]*height: 26px;/s);
    expect(loadModelDialogSource).toContain('className="ui-modal__close"');
    expect(buttonCss).toMatch(/\.ghost:hover:not\(:disabled\)\s*\{[^}]*--button-background: var\(--ss-hover\);/s);
    expect(css).not.toContain(".load-model-settings__back.ui-icon-button");
  });
});
