import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const context = vm.createContext({ URL, Response });
const entry = new vm.SourceTextModule(await readFile(new URL("./worker.mjs", import.meta.url), "utf8"), { context });
await entry.link(async (specifier) => {
  const text = await readFile(new URL(specifier, new URL("./worker.mjs", import.meta.url)), "utf8");
  return new vm.SyntheticModule(["default"], function () { this.setExport("default", text); }, { context });
});
await entry.evaluate();
const worker = entry.namespace.default;
const env = {
  AIRPORT_URL: "https://airport.example/sub?key=sample",
  VPS_NODES: JSON.stringify([
    { name: "VPS-Tokyo", type: "vless", server: "192.0.2.1", port: 443, uuid: "test-only" },
    { name: "VPS-KR", type: "vless", server: "192.0.2.2", port: 443, uuid: "test-only" },
  ]),
};

function parseYaml(text) {
  return JSON.parse(execFileSync("ruby", ["-E", "UTF-8", "-r", "yaml", "-r", "json", "-e",
    "puts JSON.generate(YAML.load(STDIN.read))"], { input: text, encoding: "utf8" }));
}

function request(path = "/clashmi.yaml", method = "GET") {
  return new Request(`https://sub.example${path}`, { method });
}

test("serves complete YAML anonymously with independent providers", async () => {
  const response = await worker.fetch(request(), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.match(response.headers.get("Content-Type"), /application\/yaml/);
  const text = await response.text();
  assert.match(text, /proxy-providers: /);
  assert.match(text, /include-all-providers: true/);
  assert.match(text, /DOMAIN-SUFFIX,sankuai\.com,DIRECT/);
  const directIpRule = text.indexOf("IP-CIDR,43.128.130.57/32,DIRECT,no-resolve");
  assert.ok(directIpRule >= 0 && directIpRule < text.indexOf("RULE-SET,Broker,"));
  assert.match(text, /dns:\n  enable: true/);
  assert.match(text, /enhanced-mode: fake-ip/);
  assert.ok(!text.includes("api.v1.mk") && !text.includes("url.v1.mk"));
  assert.ok(!text.includes("geosite:"));
  assert.ok(!/^tun:|^mixed-port:|^port:|^socks-port:/m.test(text));
  assert.ok(text.includes("VPS-KR") && text.includes(env.AIRPORT_URL));
});

test("routes Zoom domains and native meeting processes directly before remote policies", async () => {
  const response = await worker.fetch(request(), env);
  const text = await response.text();
  const rules = [
    "DOMAIN-SUFFIX,zoom.us",
    "DOMAIN-SUFFIX,zoom.com",
    "DOMAIN-SUFFIX,zoom.com.cn",
    "PROCESS-NAME,zoom.us",
    "PROCESS-NAME,CptHost",
    "PROCESS-NAME,DXMeetingApp_arm",
  ];
  const firstRemoteRule = text.indexOf("  - RULE-SET,");
  assert.ok(firstRemoteRule >= 0);
  for (const rule of rules) {
    const directRule = text.indexOf(`  - ${rule},DIRECT\n`);
    assert.ok(directRule >= 0 && directRule < firstRemoteRule, rule);
  }

  const directList = await readFile(new URL("../rules/Direct.list", import.meta.url), "utf8");
  for (const rule of rules) assert.ok(directList.split(/\r?\n/).includes(rule), rule);

  for (const filename of ["metafenliu.ini", "metafenliu_public.ini", "metafenliu_full.ini"]) {
    const config = await readFile(new URL(`../${filename}`, import.meta.url), "utf8");
    const firstProxyRule = config.indexOf("ruleset=🚀 手动选择,");
    assert.ok(firstProxyRule >= 0);
    for (const rule of rules) {
      const directRule = config.indexOf(`ruleset=DIRECT,[]${rule}\n`);
      assert.ok(directRule >= 0 && directRule < firstProxyRule, `${filename}: ${rule}`);
    }
  }
});

test("serves per-client bases that share the same policy", async () => {
  const ios = await (await worker.fetch(request("/clashmi.yaml"), env)).text();
  const mac = await (await worker.fetch(request("/clashverge.yaml"), env)).text();
  assert.match(ios, /dns:\n  enable: true/);
  assert.match(ios, /enhanced-mode: fake-ip/);
  assert.match(mac, /dns:\n  enable: true/);
  assert.match(mac, /enhanced-mode: redir-host/);
  assert.match(mac, /use-system-hosts: true/);
  assert.match(mac, /RULE-SET,Claude,🧡 Claude/);
  assert.ok(!/^tun:|^mixed-port:|^port:|^socks-port:/m.test(mac));
  const policyOf = (text) => text.slice(text.indexOf("\nrules:")).trim();
  assert.equal(policyOf(mac), policyOf(ios));
});

test("iOS DNS encrypts domestic resolvers, proxies IP-SAN fallbacks, and protects direct services", async () => {
  const config = parseYaml(await (await worker.fetch(request("/clashmi.yaml"), env)).text());
  const { dns } = config;
  assert.equal(config.profile["store-fake-ip"], true);
  assert.equal(config.ipv6, true);
  assert.equal(dns.enable, true);
  assert.equal(dns.ipv6, false);
  assert.equal(dns["prefer-h3"], false);
  assert.equal(dns["cache-algorithm"], "arc");
  assert.equal(dns["enhanced-mode"], "fake-ip");
  assert.equal(dns["fake-ip-filter-mode"], "blacklist");
  assert.equal(dns["direct-nameserver-follow-policy"], true);
  assert.ok(dns["default-nameserver"].every((ip) => /^\d+\.\d+\.\d+\.\d+$/.test(ip)));
  assert.ok(dns.nameserver.length > 0 && dns.nameserver.every((url) => url.startsWith("https://")));
  for (const field of ["direct-nameserver", "proxy-server-nameserver"]) {
    assert.ok(dns[field].some((entry) => /^\d+\.\d+\.\d+\.\d+$/.test(entry)), `${field} fast UDP`);
    assert.ok(dns[field].some((entry) => entry.startsWith("https://")), `${field} encrypted DoH`);
  }
  assert.ok(dns.fallback.length > 0);
  for (const entry of dns.fallback) {
    assert.match(entry, /^(https|tls):\/\/\d+\.\d+\.\d+\.\d+(:\d+)?(\/dns-query)?#🌐 Default$/);
  }
  for (const corp of ["+.sankuai.com", "+.sankuai.info", "+.51ping.com", "captive.apple.com"]) {
    assert.deepEqual(dns["nameserver-policy"][corp], ["system"], corp);
  }
  for (const relay of ["mask.icloud.com", "mask-h2.icloud.com", "mask-api.icloud.com"]) {
    assert.ok(dns["fake-ip-filter"].includes(relay), relay);
    assert.deepEqual(dns["nameserver-policy"][relay], ["rcode://name_error"], relay);
    assert.ok(config.rules.indexOf(`DOMAIN,${relay},REJECT`) < config.rules.indexOf("RULE-SET,Apple,🍎 Apple"), relay);
  }
  for (const directDomain of ["+.apple", "+.apple.com", "+.icloud.com", "+.zoom.us"]) {
    assert.deepEqual(dns["nameserver-policy"][directDomain], dns["direct-nameserver"], directDomain);
  }
  assert.ok(config.rules.indexOf("DOMAIN-SUFFIX,apple,🍎 Apple") >= 0);
  assert.ok(config.rules.indexOf("DOMAIN,accounts.youtube.com,🔎 Google") < config.rules.indexOf("RULE-SET,YouTube,🎬 YouTube"));

  const googleList = (await readFile(new URL("../rules/Google.list", import.meta.url), "utf8")).split(/\r?\n/);
  assert.ok(googleList.includes("DOMAIN-SUFFIX,google"));
  assert.ok(googleList.includes("DOMAIN,accounts.youtube.com"));
  assert.ok(googleList.includes("DOMAIN-SUFFIX,app-measurement.com"));
  assert.ok(googleList.includes("IP-CIDR,8.8.8.8/32,no-resolve"));
  assert.ok(googleList.includes("IP-CIDR,8.8.4.4/32,no-resolve"));
});

test("both clients default proxy rules to an auto url-test VPS-only pool without cycles", async () => {
  const source = parseYaml(await readFile(new URL("../mihomo_common.yaml", import.meta.url), "utf8"));
  const protectedDefaults = new Map([
    ["🍎 Apple", "DIRECT"], ["🎮 Steam", "DIRECT"], ["🪟 Microsoft", "DIRECT"],
    ["🎯 全球直连", "DIRECT"], ["🛑 全球拦截", "REJECT"],
    ["🍃 应用净化", "REJECT"], ["🆎 AdBlock", "REJECT"],
  ]);
  for (const path of ["/clashmi.yaml", "/clashverge.yaml"]) {
    const config = parseYaml(await (await worker.fetch(request(path), env)).text());
    assert.deepEqual(config.rules, source.rules);
    const groups = new Map(config["proxy-groups"].map((group) => [group.name, group]));
    const pool = groups.get("🏠 自建节点");
    assert.equal(pool.type, "url-test");
    assert.deepEqual(pool.proxies, ["VPS-Tokyo", "VPS-KR"]);
    assert.equal(pool.url, "https://www.gstatic.com/generate_204");
    assert.equal(pool.interval, 600);
    assert.equal(pool.tolerance, 50);
    assert.equal(pool.lazy, true);
    assert.equal(pool.use, undefined);
    assert.equal(pool["include-all-providers"], undefined);
    assert.equal(pool["include-all-proxies"], undefined);
    assert.equal(groups.get("🌐 Default").proxies[0], pool.name);
    for (const [name, target] of protectedDefaults) {
      assert.equal(groups.get(name).proxies[0], target, name);
    }
    const proxyTargets = new Set(config.rules.map((rule) => {
      const parts = rule.split(",");
      return parts.at(parts.at(-1) === "no-resolve" ? -2 : -1);
    }).filter((name) => name !== "DIRECT" && name !== "REJECT" && !protectedDefaults.has(name)));
    assert.equal(proxyTargets.size, 25);
    for (const name of proxyTargets) {
      assert.equal(groups.get(name).type, "select", name);
      assert.equal(groups.get(name).proxies[0], name === "🌐 Default" ? pool.name : "🌐 Default", name);
    }
    const visiting = new Set();
    const visited = new Set();
    function visit(name) {
      assert.ok(!visiting.has(name), `Proxy group cycle: ${name}`);
      if (visited.has(name)) return;
      visiting.add(name);
      for (const candidate of groups.get(name).proxies || []) {
        if (groups.has(candidate)) visit(candidate);
      }
      visiting.delete(name);
      visited.add(name);
    }
    for (const name of groups.keys()) visit(name);
    assert.equal(groups.get("🧭 手动选择")["include-all-providers"], true);
  }
});

test("self-built names are YAML-quoted and remain ordered without airport expansion", async () => {
  const nodes = [
    { name: 'VPS: "Tokyo"', type: "vless", server: "192.0.2.1", port: 443 },
    { name: "VPS-KR", type: "vless", server: "192.0.2.2", port: 443 },
  ];
  const config = parseYaml(await (await worker.fetch(request(), { ...env, VPS_NODES: JSON.stringify(nodes) })).text());
  const pool = config["proxy-groups"].find((group) => group.name === "🏠 自建节点");
  assert.deepEqual(pool, {
    name: "🏠 自建节点",
    type: "url-test",
    proxies: nodes.map((node) => node.name),
    url: "https://www.gstatic.com/generate_204",
    interval: 600,
    tolerance: 50,
    lazy: true,
  });
});

test("replacing VPS secrets removes retired nodes from both clients without changing policies", async () => {
  const retiredNodes = JSON.parse(env.VPS_NODES);
  const replacementNodes = [
    { name: "VPS-Taiwan", type: "vless", server: "192.0.2.3", port: 443, uuid: "test-only" },
    retiredNodes[1],
  ];
  const replacementEnv = { ...env, VPS_NODES: JSON.stringify(replacementNodes) };
  for (const path of ["/clashmi.yaml", "/clashverge.yaml"]) {
    const before = parseYaml(await (await worker.fetch(request(path), env)).text());
    const after = parseYaml(await (await worker.fetch(request(path), replacementEnv)).text());
    assert.deepEqual(after.proxies, replacementNodes);
    const pool = after["proxy-groups"].find((group) => group.name === "🏠 自建节点");
    assert.deepEqual(pool.proxies, ["VPS-Taiwan", "VPS-KR"]);
    assert.deepEqual(after.rules, before.rules);
    assert.deepEqual(after.dns, before.dns);
    assert.deepEqual(after["proxy-providers"], before["proxy-providers"]);
    assert.deepEqual(
      after["proxy-groups"].filter((group) => group.name !== pool.name),
      before["proxy-groups"].filter((group) => group.name !== pool.name),
    );
    assert.ok(!JSON.stringify(after).includes(retiredNodes[0].name));
    assert.ok(!JSON.stringify(after).includes(retiredNodes[0].server));
  }
});

test("supports mixed hysteria2 and vless self-built pools and matches US Los Angeles filter", async () => {
  const mixedNodes = [
    { name: "GCP-新加坡-HY2", type: "hysteria2", server: "192.0.2.10", port: 443, password: "sample-password", sni: "bing.com", "skip-cert-verify": true },
    { name: "GCP-香港-HY2", type: "hysteria2", server: "192.0.2.11", port: 443, password: "sample-password", sni: "bing.com", "skip-cert-verify": true },
    { name: "GCP-洛杉矶-HY2", type: "hysteria2", server: "192.0.2.12", port: 443, password: "sample-password", sni: "bing.com", "skip-cert-verify": true },
    { name: "GCP-台湾-REALITY", type: "vless", server: "192.0.2.13", port: 443, uuid: "test-only" },
  ];
  const mixedEnv = { ...env, VPS_NODES: JSON.stringify(mixedNodes) };
  for (const path of ["/clashmi.yaml", "/clashverge.yaml"]) {
    const config = parseYaml(await (await worker.fetch(request(path), mixedEnv)).text());
    assert.deepEqual(config.proxies, mixedNodes);
    const pool = config["proxy-groups"].find((group) => group.name === "🏠 自建节点");
    assert.deepEqual(pool.proxies, mixedNodes.map((node) => node.name));
    const usGroup = config["proxy-groups"].find((group) => group.name === "🇺🇸 US");
    assert.match("GCP-洛杉矶-HY2", new RegExp(usGroup.filter.replace(/^\(\?i\)/, ""), "i"));
  }
});

test("HEAD returns metadata without configuration body", async () => {
  const response = await worker.fetch(request("/", "HEAD"), env);
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

test("rejects unknown paths and write methods", async () => {
  assert.equal((await worker.fetch(request("/secrets"), env)).status, 404);
  assert.equal((await worker.fetch(request("/clashmi.yaml", "POST"), env)).status, 405);
});

test("invalid secrets return a generic failure without credentials", async () => {
  for (const broken of [{}, { ...env, VPS_NODES: "invalid" }, { ...env, AIRPORT_URL: "http://airport.example/sub" }]) {
    const response = await worker.fetch(request(), broken);
    assert.equal(response.status, 503);
    assert.equal(await response.text(), "Configuration unavailable\n");
  }
});
