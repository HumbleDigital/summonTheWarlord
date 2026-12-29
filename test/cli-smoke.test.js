import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test, expect } from "@jest/globals";

const cli = fileURLToPath(new URL("../summon-cli.js", import.meta.url));

function installGuard() {
  const { registerHooks, syncBuiltinESMExports } = process.getBuiltinModule("node:module");
  const net = process.getBuiltinModule("node:net");
  const dns = process.getBuiltinModule("node:dns");
  const dgram = process.getBuiltinModule("node:dgram");
  const fail = () => {
    process.stderr.write("Unexpected network or Keychain access");
    process.exit(97);
  };
  globalThis.__summonSmokeFail = fail;
  const stub = "data:text/javascript,const fail=()=>globalThis.__summonSmokeFail();export default {getPassword:fail,setPassword:fail,deletePassword:fail,findPassword:fail,findCredentials:fail};";
  registerHooks({
    resolve(specifier, context, next) {
      return specifier === "keytar" ? { url: stub, shortCircuit: true } : next(specifier, context);
    },
  });
  net.Socket.prototype.connect = fail;
  dns.lookup = fail;
  dns.promises.lookup = fail;
  dgram.Socket.prototype.send = fail;
  globalThis.fetch = fail;
  syncBuiltinESMExports();
}

test("CLI --help runs without network or Keychain access", () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "summon-smoke-"));
  try {
    const home = path.join(temp, "home");
    fs.mkdirSync(home);
    const preload = path.join(temp, "guard.mjs");
    fs.writeFileSync(preload, "(" + installGuard.toString() + ")();");
    const result = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, cli, "--help"], {
      cwd: home,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        USERPROFILE: home,
        SUMMON_CONFIG_HOME: home,
        SUMMON_CONFIG_PATH: path.join(home, "config.json"),
      },
      encoding: "utf8",
      timeout: 10000,
    });

    expect(result.error).toBeUndefined();
    expect({ status: result.status, stderr: result.stderr }).toEqual({ status: 0, stderr: "" });
    expect(result.stdout).toContain("Usage: summon [options] [command]");
    expect(result.stdout).toContain("Summon Solana CLI");
    expect(fs.readdirSync(home)).toEqual([]);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
