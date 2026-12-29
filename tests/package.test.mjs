import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const file = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const json = (p) => JSON.parse(file(p));
test("marketplace, version, skill and bundled script paths resolve offline", () => {
  const market = json(".agents/plugins/marketplace.json");
  assert.equal(market.name, "beyondcli-local");
  assert.equal(market.interface.displayName, "BeyondCLI");
  assert.equal(market.plugins.length, 1);
  const [plugin] = market.plugins;
  assert.deepEqual(plugin.source, {
    source: "local",
    path: "./plugins/beyondcli",
  });
  const dir = plugin.source.path + "/";
  const manifest = json(dir + ".codex-plugin/plugin.json");
  assert.equal(manifest.name, plugin.name);
  assert.equal(manifest.name, "beyondcli");
  assert.equal(manifest.version, json("package.json").version);
  assert.equal(manifest.version, json("package-lock.json").version);
  const skill = dir + manifest.skills + "beyondcli/";
  assert.match(
    file(skill + "SKILL.md"),
    /^---\nname: beyondcli\ndescription: [^\n]+\n---/,
  );
  for (const name of [
    "workflow.md",
    "scripts/k.mjs",
    "scripts/queue.mjs",
    "scripts/demo.mjs",
    "scripts/storage-paths.mjs",
  ])
    assert.ok(file(skill + name));
  for (const [, href] of file("README.md").matchAll(/\]\(([^)]+)\)/g)) {
    if (!href.startsWith("https://") && !href.startsWith("#"))
      assert.ok(existsSync(new URL("../" + href, import.meta.url)));
  }
});

test("portable and compatibility manifests share a real English setup skill", () => {
  const dir = "plugins/beyondcli/";
  const portable = json(dir + "plugin.json");
  const overlay = json(dir + ".codex-plugin/plugin.json");
  assert.equal(portable.$schema, "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  assert.equal(portable.name, overlay.name);
  assert.equal(portable.name, "beyondcli");
  assert.equal(portable.version, overlay.version);
  assert.equal(portable.license, "MIT");
  for (const ui of [overlay.interface, portable.extensions["com.openai"].interface]) {
    assert.equal(ui.displayName, "BeyondCLI");
    assert.equal(ui.shortDescription, "Coordinate and verify tasks");
    assert.ok(ui.shortDescription.length <= 30);
  }
  assert.deepEqual(portable.extensions["com.openai"], {
    onboardingSkill: overlay.onboardingSkill, interface: overlay.interface,
  });
  assert.equal(overlay.onboardingSkill, "./skills/setup/SKILL.md");
  const setup = file(dir + overlay.onboardingSkill);
  assert.match(setup, /^---\nname: setup\ndescription: [^\n]+\n---/);
  for (const text of ["Set up BeyondCLI", "Start my project", "GitHub",
    "Cloud", "private Space", "consent", "file", "revision", "Stop on denial"])
    assert.ok(setup.includes(text), text);
  for (const s of ["setup", "beyondcli"]) {
    for (const [, path] of file(dir + "skills/" + s + "/SKILL.md").matchAll(/\]\(([^)]+)\)/g))
      if (!path.startsWith("https://")) assert.ok(file(dir + "skills/" + s + "/" + path));
  }
});

test("release text passes selected script and sensitive marker checks", async () => {
  const { readdirSync } = await import("node:fs");
  function scan(dir) {
    for (const item of readdirSync(new URL("../" + dir, import.meta.url), { withFileTypes: true })) {
      if ([".git", "node_modules"].includes(item.name)) continue;
      const name = dir + item.name;
      if (item.isDirectory()) scan(name + "/");
      else {
        assert.ok(item.isFile(), name);
        assert.equal(/[\p{Script=Hangul}\p{Script=Han}\p{Script=Cyrillic}]/u.test(file(name)), false, name);
        assert.equal(/[a-zA-Z]+_[a-f0-9]{32}|github_pat_[a-zA-Z0-9_]{20,}/.test(file(name)), false, name);
      }
    }
  }
  scan("");
});
