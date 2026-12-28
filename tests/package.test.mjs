import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
const file = (p) => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const json = (p) => JSON.parse(file(p));
test("marketplace, version, skill and bundled script paths resolve offline", () => {
  const market = json(".agents/plugins/marketplace.json");
  assert.equal(market.name, "project-k-local");
  assert.equal(market.plugins.length, 1);
  const [plugin] = market.plugins;
  assert.deepEqual(plugin.source, {
    source: "local",
    path: "./plugins/project-k",
  });
  const dir = plugin.source.path + "/";
  const manifest = json(dir + ".codex-plugin/plugin.json");
  assert.equal(manifest.name, plugin.name);
  assert.equal(manifest.version, json("package.json").version);
  assert.equal(manifest.version, json("package-lock.json").version);
  const skill = dir + manifest.skills + "project-k/";
  assert.match(
    file(skill + "SKILL.md"),
    /^---\nname: project-k\ndescription: [^\n]+\n---/,
  );
  for (const name of [
    "workflow.md",
    "scripts/k.mjs",
    "scripts/queue.mjs",
    "scripts/demo.mjs",
  ])
    assert.ok(file(skill + name));
  for (const [, href] of file("README.md").matchAll(/\]\(([^)]+)\)/g)) {
    if (!href.startsWith("https://") && !href.startsWith("#"))
      assert.ok(existsSync(new URL("../" + href, import.meta.url)));
  }
});
