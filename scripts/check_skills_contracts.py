#!/usr/bin/env python3
"""Static contract linter for bundled Codex skills, runtime skills, and repo markdown docs."""

import argparse
import ast
import json
import py_compile
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
CODEX_SKILLS_ROOT = REPO_ROOT / "src" / "resources" / "codex-skills"
RUNTIME_SKILLS_ROOT = REPO_ROOT / "src" / "skills"

BANNED_DOC_TOKENS = [
    "src/core/src/service/snapshot.rs",
    "GPT-Image-2",
    "sub.doysin.com",
    "generate_seedance_video.py",
    "build_storyboard.py",
    "build_adapted_voiceover.py",
    "does not write Claude/Codex config",
    "不写入 Claude / Codex 配置",
]


def iter_markdown_files():
    results = []
    for p in REPO_ROOT.rglob("*.md"):
        parts = set(p.parts)
        if parts & {".git", "node_modules", "target", "dist", ".next", ".turbo", "out"}:
            continue
        results.append(p)
    return sorted(results)


def parse_frontmatter(text: str):
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        return None
    fields = {}
    for line in lines[1:]:
        if line.strip() == "---":
            return fields
        if ":" in line:
            k, v = line.split(":", 1)
            fields[k.strip()] = v.strip()
    return None


def extract_cli_spec(py_path: Path):
    tree = ast.parse(py_path.read_text(encoding="utf-8"), filename=str(py_path))
    flags = set()
    subcommands = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            if node.func.attr == "add_argument":
                for arg in node.args:
                    if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and arg.value.startswith("--"):
                        flags.add(arg.value)
            elif node.func.attr == "add_parser":
                if node.args and isinstance(node.args[0], ast.Constant) and isinstance(node.args[0].value, str):
                    subcommands.add(node.args[0].value)
    if flags or subcommands:
        flags.add("--help")
    return flags, subcommands


def check_code(errors: list[str]):
    if not CODEX_SKILLS_ROOT.is_dir():
        errors.append(f"Missing {CODEX_SKILLS_ROOT}")
        return
    for py_file in sorted(CODEX_SKILLS_ROOT.rglob("*.py")):
        try:
            py_compile.compile(str(py_file), doraise=True)
        except py_compile.PyCompileError as e:
            errors.append(f"Syntax error in {py_file.relative_to(REPO_ROOT)}: {e}")

    for cfg_name in ("config.json", "config.local.json"):
        for cfg_path in sorted(CODEX_SKILLS_ROOT.rglob(cfg_name)):
            rel = cfg_path.relative_to(REPO_ROOT)
            raw = cfg_path.read_text(encoding="utf-8-sig")
            if "sk-" in raw or "在这里填入" in raw or "YOUR_" in raw:
                errors.append(f"Secret/placeholder leak in {rel}")
            try:
                cfg = json.loads(raw)
            except json.JSONDecodeError as e:
                errors.append(f"Invalid JSON in {rel}: {e}")
                continue
            if cfg_name == "config.json":
                for key, expected in [
                    ("video_model", "sdj-2.0-mini"),
                    ("video_resolution", "720p"),
                    ("api_base_url", "https://ai.doysin.com/v1"),
                ]:
                    if cfg.get(key) != expected:
                        errors.append(f"{rel}: expected {key}={expected!r}, got {cfg.get(key)!r}")


# Baseline of pre-existing #[allow(dead_code)] occurrences (path -> max count).
# New #[allow(dead_code)], @ts-ignore, or eslint-disable entries fail CI.
DEAD_CODE_ALLOWLIST = {
    "src/core/src/agent/mcp.rs": 1,
    "src/core/src/agent/mod.rs": 1,
    "src/core/src/agent/skills.rs": 1,
    "src/core/src/tunnels/mod.rs": 1,
    "src/core/src/workspace/manager.rs": 1,
    "src/desktop/src/onboarding/agent_integrations.rs": 2,
    "src/desktop/src/profiles/launcher.rs": 2,
    "src/desktop/src/startkit/mod.rs": 2,
    "src/server/src/web_server/api_bridge/passthrough.rs": 1,
    "src/server/src/web_server/mod.rs": 1,
}


def check_suppression_hygiene(errors: list[str]):
    src_root = REPO_ROOT / "src"
    for p in sorted(src_root.rglob("*")):
        if not p.is_file() or p.suffix not in (".rs", ".ts", ".tsx"):
            continue
        if set(p.parts) & {"node_modules", "target", "dist", "gen"}:
            continue
        rel = str(p.relative_to(REPO_ROOT))
        text = p.read_text(encoding="utf-8", errors="ignore")
        for banned in ("@ts-ignore", "eslint-disable"):
            if banned in text:
                errors.append(f"{rel}: contains banned lint suppression {banned!r}")
        dc_count = text.count("#[allow(dead_code)]")
        allowed = DEAD_CODE_ALLOWLIST.get(rel, 0)
        if dc_count > allowed:
            errors.append(
                f"{rel}: #[allow(dead_code)] count {dc_count} exceeds baseline {allowed} (remove dead code or wire it up instead of suppressing)"
            )


def check_docs(errors: list[str]):
    agents_md = REPO_ROOT / "AGENTS.md"
    if agents_md.is_file():
        line_count = len(agents_md.read_text(encoding="utf-8").splitlines())
        if line_count > 50:
            errors.append(f"AGENTS.md exceeds 50 lines ({line_count})")

    md_files = iter_markdown_files()
    for md in md_files:
        rel = md.relative_to(REPO_ROOT)
        text = md.read_text(encoding="utf-8")
        in_codex_skills = CODEX_SKILLS_ROOT in md.parents

        if md.name == "SKILL.md" and (in_codex_skills or RUNTIME_SKILLS_ROOT in md.parents):
            fm = parse_frontmatter(text)
            if fm is None:
                errors.append(f"{rel}: missing valid YAML frontmatter")
            else:
                expected_name = md.parent.name
                if fm.get("name") != expected_name:
                    errors.append(f"{rel}: frontmatter name {fm.get('name')!r} != {expected_name!r}")
                desc = fm.get("description", "")
                if ": " in desc and not (desc.startswith('"') or desc.startswith("'")):
                    errors.append(f"{rel}: frontmatter description has unquoted YAML mapping colon")

        if in_codex_skills:
            # src/resources/codex-skills/ is intentionally kept untouched;
            # only code syntax, config safety, and SKILL.md frontmatter are checked.
            continue

        for tok in BANNED_DOC_TOKENS:
            if tok in text:
                errors.append(f"{rel}: contains stale/banned token {tok!r}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--code-only", action="store_true", help="Skip prose/markdown lint checks")
    args = ap.parse_args()

    errors: list[str] = []
    check_code(errors)
    check_suppression_hygiene(errors)
    if not args.code_only:
        check_docs(errors)

    if errors:
        for e in errors:
            print(f"[FAIL] {e}", file=sys.stderr)
        sys.exit(1)
    mode = "code-only" if args.code_only else "full"
    print(f"Skill/doc contract checks OK ({mode}).")


if __name__ == "__main__":
    main()
