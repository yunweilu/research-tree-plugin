#!/usr/bin/env python3
"""Set up and check the Research Tree plugin for Obsidian. Standard library only (Python 3.8+), macOS / Linux / Windows.

  research_tree.py vaults                         list the Obsidian vaults this computer knows (and which are open)
  research_tree.py check   --vault DIR            is Research Tree installed / enabled there, and which version
  research_tree.py install --vault DIR [--version X.Y.Z]
                                                  download main.js, manifest.json, styles.css from the GitHub release
                                                  into DIR/.obsidian/plugins/research-tree/ and list the plugin as
                                                  enabled in DIR/.obsidian/community-plugins.json
  research_tree.py sample  --vault DIR [--folder NAME]
                                                  copy the example tree (8 notes, every status) into DIR/NAME
                                                  (default "Research tree example"); refuses to overwrite notes

Obsidian keeps its plugin list in memory while it runs, so `install` works best with Obsidian quit (it warns if not).
With Obsidian running, the reliable route is the in-app page: obsidian://show-plugin?id=research-tree.
"""
import argparse
import json
import os
import platform
import shutil
import subprocess
import sys
import urllib.request

REPO = "yunweilu/research-tree-plugin"
PLUGIN_ID = "research-tree"
ASSETS = ("main.js", "manifest.json", "styles.css")
HERE = os.path.dirname(os.path.abspath(__file__))
SAMPLE = os.path.join(HERE, "..", "examples", "sample-tree")


def obsidian_config_files():
    home = os.path.expanduser("~")
    system = platform.system()
    if system == "Darwin":
        return [os.path.join(home, "Library", "Application Support", "obsidian", "obsidian.json")]
    if system == "Windows":
        return [os.path.join(os.environ.get("APPDATA", ""), "obsidian", "obsidian.json")]
    return [os.path.join(os.environ.get("XDG_CONFIG_HOME", os.path.join(home, ".config")), "obsidian", "obsidian.json"),
            os.path.join(home, ".var", "app", "md.obsidian.Obsidian", "config", "obsidian", "obsidian.json"),
            os.path.join(home, "snap", "obsidian", "current", ".config", "obsidian", "obsidian.json")]


def obsidian_running():
    try:
        if platform.system() == "Windows":
            out = subprocess.run(["tasklist"], capture_output=True, text=True).stdout
            return "Obsidian.exe" in out
        flag = "-x" if platform.system() == "Darwin" else "-f"
        return subprocess.run(["pgrep", flag, "Obsidian" if flag == "-x" else "obsidian"],
                              capture_output=True).returncode == 0
    except OSError:
        return None


def plugin_dir(vault):
    return os.path.join(vault, ".obsidian", "plugins", PLUGIN_ID)


def need_vault(vault):
    vault = os.path.abspath(os.path.expanduser(vault))
    if not os.path.isdir(os.path.join(vault, ".obsidian")):
        sys.exit(f"{vault} is not an Obsidian vault (no .obsidian folder). Open or create it in Obsidian first.")
    return vault


def read_enabled(vault):
    p = os.path.join(vault, ".obsidian", "community-plugins.json")
    try:
        with open(p, encoding="utf-8") as f:
            v = json.load(f)
        return v if isinstance(v, list) else []
    except (OSError, ValueError):
        return []


def cmd_vaults(_):
    found = False
    for cfg in obsidian_config_files():
        if not os.path.isfile(cfg):
            continue
        with open(cfg, encoding="utf-8") as f:
            vaults = json.load(f).get("vaults", {})
        for v in vaults.values():
            found = True
            print(v.get("path"), "(open)" if v.get("open") else "")
    if not found:
        print("no vaults found: is Obsidian installed and has it opened a vault yet?")
    print("Obsidian running:", {True: "yes", False: "no", None: "unknown"}[obsidian_running()])


def cmd_check(a):
    vault = need_vault(a.vault)
    mf = os.path.join(plugin_dir(vault), "manifest.json")
    if os.path.isfile(mf):
        with open(mf, encoding="utf-8") as f:
            print("installed:", json.load(f).get("version"))
        missing = [x for x in ("main.js", "manifest.json") if not os.path.isfile(os.path.join(plugin_dir(vault), x))]
        if missing:
            print("missing files:", ", ".join(missing))
    else:
        print("installed: no")
    print("enabled in community-plugins.json:", "yes" if PLUGIN_ID in read_enabled(vault) else "no")
    try:
        print("latest release:", latest_release()["tag_name"])
    except Exception as e:  # noqa: BLE001 - offline is fine for a check
        print("latest release: unknown (", e, ")")


def latest_release(version=None):
    url = f"https://api.github.com/repos/{REPO}/releases/" + (f"tags/{version}" if version else "latest")
    req = urllib.request.Request(url, headers={"User-Agent": "research-tree-setup", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def cmd_install(a):
    vault = need_vault(a.vault)
    if obsidian_running():
        print("warning: Obsidian is running. The files will be installed, but Obsidian may not list the plugin as enabled")
        print("until you switch it on in Settings > Community plugins (or quit and reopen Obsidian).")
    rel = latest_release(a.version)
    urls = {x["name"]: x["browser_download_url"] for x in rel.get("assets", [])}
    missing = [x for x in ("main.js", "manifest.json") if x not in urls]
    if missing:
        sys.exit(f"release {rel.get('tag_name')} has no {', '.join(missing)}")
    dest = plugin_dir(vault)
    tmp = dest + ".download"
    shutil.rmtree(tmp, ignore_errors=True)
    os.makedirs(tmp)
    for name in ASSETS:
        if name not in urls:
            continue
        req = urllib.request.Request(urls[name], headers={"User-Agent": "research-tree-setup"})
        with urllib.request.urlopen(req, timeout=60) as r, open(os.path.join(tmp, name), "wb") as f:
            shutil.copyfileobj(r, f)
    os.makedirs(dest, exist_ok=True)
    for name in os.listdir(tmp):                      # replace the plugin files, keep anything else (e.g. data.json)
        os.replace(os.path.join(tmp, name), os.path.join(dest, name))
    shutil.rmtree(tmp, ignore_errors=True)
    enabled = read_enabled(vault)
    if PLUGIN_ID not in enabled:
        enabled.append(PLUGIN_ID)
        with open(os.path.join(vault, ".obsidian", "community-plugins.json"), "w", encoding="utf-8") as f:
            json.dump(enabled, f, indent=2)
    print(f"installed Research Tree {rel.get('tag_name')} into {dest}")
    print("next: in Obsidian, Settings > Community plugins: turn on community plugins if asked, and check that")
    print("Research Tree is switched on. Then right-click a folder > Open as research tree.")


def cmd_sample(a):
    vault = need_vault(a.vault)
    dest = os.path.join(vault, a.folder)
    os.makedirs(dest, exist_ok=True)
    clash = [n for n in sorted(os.listdir(SAMPLE)) if os.path.exists(os.path.join(dest, n))]
    if clash:
        sys.exit(f"{dest} already has {', '.join(clash)}; choose another --folder")
    for n in sorted(os.listdir(SAMPLE)):
        if n.endswith(".md"):
            shutil.copy(os.path.join(SAMPLE, n), os.path.join(dest, n))
    print(f"wrote the example tree to {dest}")
    print(f"open it: in Obsidian, right-click the folder '{a.folder}' > Open as research tree")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("vaults").set_defaults(fn=cmd_vaults)
    for name, fn in (("check", cmd_check), ("install", cmd_install), ("sample", cmd_sample)):
        p = sub.add_parser(name)
        p.add_argument("--vault", required=True)
        if name == "install":
            p.add_argument("--version")
        if name == "sample":
            p.add_argument("--folder", default="Research tree example")
        p.set_defaults(fn=fn)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
