import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Blocks,
  BookOpen,
  CheckCircle2,
  FolderOpen,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Terminal,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  codexDeleteMcpServer,
  codexDeleteSkill,
  codexListMcpAndSkills,
  codexOpenSkillDir,
  codexToggleMcpServer,
  codexToggleSkill,
  codexUpsertMcpServer,
  formatError,
  type McpAndSkillsSnapshot,
} from "@/lib/launcherApi";
import { cn } from "@/lib/utils";

export function McpSkillsDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [tab, setTab] = useState<"mcp" | "skills">("mcp");
  const [snapshot, setSnapshot] = useState<McpAndSkillsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [skillQuery, setSkillQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add MCP form state
  const [addingMcp, setAddingMcp] = useState(false);
  const [newName, setNewName] = useState("");
  const [newTransport, setNewTransport] = useState<"stdio" | "http">("stdio");
  const [newCommand, setNewCommand] = useState("");
  const [newArgsText, setNewArgsText] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newEnvText, setNewEnvText] = useState("");

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await codexListMcpAndSkills();
      setSnapshot(data);
    } catch (err) {
      setError(formatError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setNotice(null);
    setError(null);
    setAddingMcp(false);
    void loadData();
  }, [open, loadData]);

  const filteredSkills = useMemo(() => {
    const list = snapshot?.skills ?? [];
    const q = skillQuery.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        s.source.toLowerCase().includes(q),
    );
  }, [snapshot?.skills, skillQuery]);

  const handleToggleMcp = async (name: string, nextEnabled: boolean) => {
    setBusyKey(`mcp:${name}`);
    setError(null);
    setNotice(null);
    try {
      const msg = await codexToggleMcpServer(name, nextEnabled);
      setNotice(msg);
      await loadData();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteMcp = async (name: string) => {
    setBusyKey(`mcp-del:${name}`);
    setError(null);
    setNotice(null);
    try {
      const msg = await codexDeleteMcpServer(name);
      setNotice(msg);
      await loadData();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddMcp = async () => {
    setBusyKey("mcp-add");
    setError(null);
    setNotice(null);
    try {
      const args = newArgsText
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      const env: Record<string, string> = {};
      for (const line of newEnvText.split("\n")) {
        const idx = line.indexOf("=");
        if (idx > 0) {
          const k = line.slice(0, idx).trim();
          const v = line.slice(idx + 1).trim();
          if (k) env[k] = v;
        }
      }

      const msg = await codexUpsertMcpServer({
        name: newName.trim(),
        transport: newTransport,
        enabled: true,
        command: newTransport === "stdio" ? newCommand.trim() : undefined,
        args: newTransport === "stdio" && args.length > 0 ? args : undefined,
        url: newTransport === "http" ? newUrl.trim() : undefined,
        env: Object.keys(env).length > 0 ? env : undefined,
      });
      setNotice(msg);
      setAddingMcp(false);
      setNewName("");
      setNewCommand("");
      setNewArgsText("");
      setNewUrl("");
      setNewEnvText("");
      await loadData();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleSkill = async (skillMdPath: string, nextEnabled: boolean) => {
    setBusyKey(`skill:${skillMdPath}`);
    setError(null);
    setNotice(null);
    try {
      const msg = await codexToggleSkill(skillMdPath, nextEnabled);
      setNotice(msg);
      await loadData();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleOpenSkillDir = async (dirPath: string) => {
    setError(null);
    try {
      await codexOpenSkillDir(dirPath);
    } catch (err) {
      setError(formatError(err));
    }
  };

  const handleDeleteSkill = async (dirPath: string, name: string) => {
    if (!window.confirm(`确定删除本地技能包「${name}」吗？该操作会移除整个技能目录。`)) {
      return;
    }
    setBusyKey(`skill-del:${dirPath}`);
    setError(null);
    setNotice(null);
    try {
      const msg = await codexDeleteSkill(dirPath);
      setNotice(msg);
      await loadData();
    } catch (err) {
      setError(formatError(err));
    } finally {
      setBusyKey(null);
    }
  };

  const mcpCount = snapshot?.mcpServers.length ?? 0;
  const mcpEnabledCount =
    snapshot?.mcpServers.filter((m) => m.enabled).length ?? 0;
  const skillsCount = snapshot?.skills.length ?? 0;
  const skillsEnabledCount =
    snapshot?.skills.filter((s) => s.enabled).length ?? 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[600px] border-[#e2e8f0] bg-white p-0 shadow-xl">
        <div className="border-b border-[#edf1f7] bg-[#f8fafd] px-6 py-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[15.5px] font-semibold text-[#0f172a]">
              <Blocks className="h-4 w-4 text-[#2563eb]" />
              MCP 服务与 Skills 技能管理
            </DialogTitle>
            <DialogDescription className="text-[12px] text-[#64748b]">
              免手改 TOML，可视化启停与新增 Codex MCP 扩展，并统一管理本机技能包。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="min-w-0 space-y-4 overflow-y-auto px-6 py-5">
          {/* Segmented Tab Switcher */}
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex rounded-lg bg-[#f1f5f9] p-1">
              <button
                type="button"
                onClick={() => setTab("mcp")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-all",
                  tab === "mcp"
                    ? "bg-white text-[#0f172a] shadow-xs"
                    : "text-[#64748b] hover:text-[#0f172a]",
                )}
              >
                <Terminal className="h-3.5 w-3.5" />
                MCP 服务
                <span className="rounded bg-[#eff6ff] px-1.5 py-0.2 font-mono text-[10.5px] text-[#2563eb]">
                  {mcpEnabledCount}/{mcpCount}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab("skills")}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] font-medium transition-all",
                  tab === "skills"
                    ? "bg-white text-[#0f172a] shadow-xs"
                    : "text-[#64748b] hover:text-[#0f172a]",
                )}
              >
                <BookOpen className="h-3.5 w-3.5" />
                Skills 技能包
                <span className="rounded bg-[#eff6ff] px-1.5 py-0.2 font-mono text-[10.5px] text-[#2563eb]">
                  {skillsEnabledCount}/{skillsCount}
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2">
              {tab === "mcp" && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setAddingMcp((v) => !v)}
                  className="h-8 border-[#bfdbfe] bg-[#eff6ff] text-[12px] text-[#2563eb] hover:bg-[#dbeafe]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {addingMcp ? "收起表单" : "新增 MCP"}
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                disabled={loading}
                onClick={() => void loadData()}
                className="h-8 px-2 text-[#64748b] hover:text-[#0f172a]"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
              </Button>
            </div>
          </div>

          {loading ? (
            <div className="flex h-36 items-center justify-center text-[12.5px] text-[#64748b]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#2563eb]" />
              正在读取本机 MCP 与 Skills 配置...
            </div>
          ) : tab === "mcp" ? (
            <div className="space-y-3">
              {/* Add MCP Form */}
              {addingMcp && (
                <div className="space-y-3 rounded-xl border border-[#bfdbfe] bg-[#f8fbff] p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[12.5px] font-semibold text-[#0f172a]">
                      添加 MCP 服务到 config.toml
                    </span>
                    <div className="inline-flex rounded-md bg-white p-0.5 ring-1 ring-[#e2e8f0]">
                      <button
                        type="button"
                        onClick={() => setNewTransport("stdio")}
                        className={cn(
                          "rounded px-2 py-0.5 text-[11px] font-medium",
                          newTransport === "stdio"
                            ? "bg-[#2563eb] text-white"
                            : "text-[#64748b]",
                        )}
                      >
                        本地命令 (Stdio)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewTransport("http")}
                        className={cn(
                          "rounded px-2 py-0.5 text-[11px] font-medium",
                          newTransport === "http"
                            ? "bg-[#2563eb] text-white"
                            : "text-[#64748b]",
                        )}
                      >
                        远程 URL (HTTP)
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[#475569]">
                        服务名称 *
                      </label>
                      <Input
                        value={newName}
                        onChange={(e) => setNewName(e.target.value)}
                        placeholder="如 context7 / fetch"
                        className="h-8.5 bg-white font-mono text-[12px]"
                      />
                    </div>

                    {newTransport === "stdio" ? (
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[#475569]">
                          启动命令 (command) *
                        </label>
                        <Input
                          value={newCommand}
                          onChange={(e) => setNewCommand(e.target.value)}
                          placeholder="如 npx / uvx / python3"
                          className="h-8.5 bg-white font-mono text-[12px]"
                        />
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className="text-[11px] font-medium text-[#475569]">
                          服务地址 (url) *
                        </label>
                        <Input
                          value={newUrl}
                          onChange={(e) => setNewUrl(e.target.value)}
                          placeholder="https://mcp.example.com/mcp"
                          className="h-8.5 bg-white font-mono text-[12px]"
                        />
                      </div>
                    )}
                  </div>

                  {newTransport === "stdio" && (
                    <div className="space-y-1">
                      <label className="text-[11px] font-medium text-[#475569]">
                        命令参数（空格分隔，可选）
                      </label>
                      <Input
                        value={newArgsText}
                        onChange={(e) => setNewArgsText(e.target.value)}
                        placeholder="如 -y @upstash/context7-mcp@latest"
                        className="h-8.5 bg-white font-mono text-[12px]"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-[11px] font-medium text-[#475569]">
                      环境变量（每行 KEY=VALUE，可选）
                    </label>
                    <textarea
                      rows={2}
                      value={newEnvText}
                      onChange={(e) => setNewEnvText(e.target.value)}
                      placeholder="API_KEY=xxx"
                      className="w-full rounded-md border border-[#e2e8f0] bg-white px-2.5 py-1.5 font-mono text-[11.5px] text-[#0f172a] focus:border-[#2563eb] focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setAddingMcp(false)}
                    >
                      取消
                    </Button>
                    <Button
                      size="sm"
                      disabled={busyKey === "mcp-add" || !newName.trim()}
                      onClick={() => void handleAddMcp()}
                      className="bg-[#2563eb] text-white hover:bg-[#1d4ed8]"
                    >
                      {busyKey === "mcp-add" && (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      )}
                      保存并写入
                    </Button>
                  </div>
                </div>
              )}

              {/* MCP List */}
              {mcpCount === 0 ? (
                <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] py-8 text-center text-[12.5px] text-[#64748b]">
                  当前 config.toml 中尚未配置任何 MCP 服务
                </div>
              ) : (
                <div className="space-y-2">
                  {snapshot?.mcpServers.map((srv) => {
                    const busy =
                      busyKey === `mcp:${srv.name}` ||
                      busyKey === `mcp-del:${srv.name}`;
                    return (
                      <div
                        key={srv.name}
                        className={cn(
                          "flex items-start justify-between gap-3 rounded-xl border px-3.5 py-3 transition-colors",
                          srv.enabled
                            ? "border-[#e5eaf2] bg-white"
                            : "border-[#e5eaf2] bg-[#f8fafc] opacity-80",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[13px] font-semibold text-[#0f172a]">
                              {srv.name}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded bg-[#f1f5f9] px-1.5 py-0.5 font-mono text-[10px] text-[#475569]">
                              {srv.transport === "http" ? (
                                <Globe className="h-2.5 w-2.5" />
                              ) : (
                                <Terminal className="h-2.5 w-2.5" />
                              )}
                              {srv.transport}
                            </span>
                            {srv.envKeys.length > 0 && (
                              <span className="rounded bg-[#eff6ff] px-1.5 py-0.5 text-[10px] text-[#1d4ed8]">
                                {srv.envKeys.length} 个环境变量
                              </span>
                            )}
                          </div>
                          <div className="mt-1 truncate font-mono text-[11px] text-[#64748b]">
                            {srv.transport === "http"
                              ? srv.url
                              : [srv.command, ...srv.args].filter(Boolean).join(" ")}
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleMcp(srv.name, !srv.enabled)}
                            className={cn(
                              "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors",
                              srv.enabled ? "bg-[#2563eb]" : "bg-[#cbd5e1]",
                            )}
                            title={srv.enabled ? "点击停用" : "点击启用"}
                          >
                            <span
                              className={cn(
                                "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform",
                                srv.enabled ? "translate-x-4.5" : "translate-x-0.5",
                              )}
                            />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteMcp(srv.name)}
                            className="rounded-md p-1.5 text-[#94a3b8] transition-colors hover:bg-[#fef2f2] hover:text-[#dc2626]"
                            title="删除该 MCP 配置"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Skills Search */}
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#94a3b8]" />
                <Input
                  value={skillQuery}
                  onChange={(e) => setSkillQuery(e.target.value)}
                  placeholder="搜索技能包名称或说明..."
                  className="h-8.5 pl-8.5 text-[12px]"
                />
              </div>

              {filteredSkills.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[#cbd5e1] bg-[#f8fafc] py-8 text-center text-[12.5px] text-[#64748b]">
                  未找到匹配的本地技能包（扫描目录：~/.codex/skills 与 ~/.agents/skills）
                </div>
              ) : (
                <div className="max-h-[320px] space-y-2 overflow-y-auto pr-1">
                  {filteredSkills.map((skill) => {
                    const busy =
                      busyKey === `skill:${skill.skillMdPath}` ||
                      busyKey === `skill-del:${skill.dirPath}`;
                    return (
                      <div
                        key={skill.id}
                        className={cn(
                          "flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors",
                          skill.enabled
                            ? "border-[#e5eaf2] bg-white"
                            : "border-[#e5eaf2] bg-[#f8fafc] opacity-80",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[12.5px] font-semibold text-[#0f172a]">
                              {skill.name}
                            </span>
                            <span
                              className={cn(
                                "rounded px-1.5 py-0.5 font-mono text-[10px]",
                                skill.source === "codex"
                                  ? "bg-[#eff6ff] text-[#1d4ed8]"
                                  : "bg-[#f1f5f9] text-[#475569]",
                              )}
                            >
                              {skill.source === "codex" ? "~/.codex" : "~/.agents"}
                            </span>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11.5px] text-[#64748b]">
                            {skill.description}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() =>
                              void handleToggleSkill(skill.skillMdPath, !skill.enabled)
                            }
                            className={cn(
                              "relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full transition-colors",
                              skill.enabled ? "bg-[#2563eb]" : "bg-[#cbd5e1]",
                            )}
                            title={skill.enabled ? "点击停用" : "点击启用"}
                          >
                            <span
                              className={cn(
                                "inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform",
                                skill.enabled ? "translate-x-4.5" : "translate-x-0.5",
                              )}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleOpenSkillDir(skill.dirPath)}
                            className="rounded-md p-1.5 text-[#94a3b8] transition-colors hover:bg-[#f1f5f9] hover:text-[#0f172a]"
                            title="在访达中打开目录"
                          >
                            <FolderOpen className="h-3.5 w-3.5" />
                          </button>
                          {!skill.isSystem && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleDeleteSkill(skill.dirPath, skill.name)
                              }
                              className="rounded-md p-1.5 text-[#94a3b8] transition-colors hover:bg-[#fef2f2] hover:text-[#dc2626]"
                              title="删除该技能包"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="rounded-lg border border-[#fecaca] bg-[#fef2f2] px-3 py-2 text-[12px] text-[#b91c1c]">
              {error}
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-1.5 rounded-lg border border-[#bbf7d0] bg-[#f0fdf4] px-3 py-2 text-[12px] text-[#166534]">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#16a34a]" />
              {notice}
            </div>
          )}

          <div className="flex justify-end pt-1">
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
