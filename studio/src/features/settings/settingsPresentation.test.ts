import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ConfigurationSettings } from "./ConfigurationSettings";
import { GeneralSettings } from "./GeneralSettings";
import { RuntimeSettings } from "./RuntimeSettings";
import { SettingsSidebar } from "./SettingsSidebar";

describe("Settings presentation", () => {
  it("identifies just the selected destination as current and retains Back", () => {
    const html = renderToStaticMarkup(h(SettingsSidebar, { selected: "runtimes", onSelect: vi.fn(), onBack: vi.fn() }));
    expect(html).toContain('aria-label="Back to app"');
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html.match(/<button[^>]*aria-label="Runtimes"[^>]*>/)?.[0]).toContain('aria-current="page"');
  });

  it("presents the configured theme and language, not their defaults", () => {
    const html = renderToStaticMarkup(h(GeneralSettings, { appearance: "dark", language: "fil-PH", onLanguageChange: vi.fn(), onAppearanceChange: vi.fn() }));
    expect(html).toContain("Filipino (Philippines)");
    expect(html).toMatch(/<button[^>]*(?:aria-pressed="true"|aria-checked="true")[^>]*>[\s\S]*?Dark/);
    expect(html).toContain('aria-label="App language"');
  });

  it("exposes a read-only directory and only offers reset when a custom path is active", () => {
    const render = (isDefault: boolean) => renderToStaticMarkup(
      h(ConfigurationSettings, { directory: { path: "D:/models", defaultPath: "C:/models", isDefault }, busy: true, onDirectoryChange: vi.fn(), onReset: vi.fn() })
    );
    expect(render(true)).not.toContain("Use default");
    const html = render(false);
    expect(html).toContain("Use default");
    expect(html).toContain("C:/models");
    expect(html.match(/<input[^>]*>/)?.[0]).toMatch(/readOnly=""[^>]*value="D:\/models"/i);
    expect(html.match(/<button[^>]*disabled=""/g)).toHaveLength(2);
  });

  it("does not advertise runtime actions before detection finishes", () => {
    const html = renderToStaticMarkup(h(RuntimeSettings));
    expect(html).toMatch(/role="status"[^>]*>[\s\S]*?Detecting/);
    expect(html).not.toContain(">Install<");
    expect(html).not.toContain(">Remove<");
  });
});
