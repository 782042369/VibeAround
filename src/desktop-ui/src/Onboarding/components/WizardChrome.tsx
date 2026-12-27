import {
  Bot,
  CheckCircle2,
  Wrench,
} from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { WIZARD_STEPS, type WizardStepId } from "../wizardTypes";

export function ProgressStepper({ activeIndex }: { activeIndex: number }) {
  const { t } = useI18n();
  return (
    <div className="flex w-max items-center justify-center gap-1.5">
      {WIZARD_STEPS.map((step, index) => {
        const active = index === activeIndex;
        const done = index < activeIndex;
        return (
          <div key={step.id} className="flex min-w-0 items-center gap-1.5">
            <div
              className={cn(
                "flex h-7 min-w-0 items-center gap-1.5 rounded-full px-2 text-xs transition-colors",
                active
                  ? "bg-primary/10 text-primary"
                  : done
                    ? "text-emerald-700 dark:text-emerald-300"
                    : "text-muted-foreground",
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px]",
                  active
                    ? "bg-primary text-primary-foreground"
                    : done
                      ? "bg-emerald-500 text-white"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {done ? <CheckCircle2 className="h-3 w-3" /> : index + 1}
              </span>
              <span
                className={cn(
                  "hidden whitespace-nowrap font-medium lg:inline",
                  active && "inline",
                )}
              >
                {t(step.label)}
              </span>
            </div>
            {index < WIZARD_STEPS.length - 1 && (
              <span className="h-px w-4 bg-border" aria-hidden="true" />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function QuestionPane({
  step,
}: {
  step: WizardStepId;
}) {
  const { t } = useI18n();
  const meta = questionCopy(step);

  return (
    <aside className="min-h-0 border-r border-[#e8ecf2] bg-[#fbfcfe] px-6 py-8">
      <div
        key={step}
        className="flex min-h-full flex-col justify-center animate-in fade-in slide-in-from-left-1 duration-300"
      >
        <div className="space-y-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-[#2563eb] shadow-2xs ring-1 ring-[#e2e8f0]">
            {meta.icon}
          </div>
          <h1 className="text-[22px] font-bold leading-snug tracking-tight text-[#0f172a]">
            {t(meta.title)}
          </h1>
          {meta.body && (
            <p className="text-[12.5px] leading-6 text-[#64748b]">
              {t(meta.body)}
            </p>
          )}
          {meta.hint && (
            <p className="text-xs leading-5 text-[#94a3b8]">
              {t(meta.hint)}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}

function questionCopy(step: WizardStepId): {
  title: string;
  body?: string;
  hint?: string;
  icon: ReactNode;
} {
  switch (step) {
    case "agents":
      return {
        title: "Start with your coding agents.",
        body: "Prepare Claude Code, Codex CLI, Claude Desktop, and Codex Desktop without changing their configs.",
        icon: <Bot className="h-5 w-5" />,
      };
    case "install":
      return {
        title: "Install Components.",
        body: "先帮你检查电脑里缺什么，需要的命令行工具会自动准备好。",
        icon: <Wrench className="h-5 w-5" />,
      };
  }
}
