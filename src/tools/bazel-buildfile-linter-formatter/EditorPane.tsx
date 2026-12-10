import { useEffect, useRef } from "react";
import type { FileKind } from "./types";
import { highlight } from "./highlight";

const MAX_BYTES = 2 * 1024 * 1024;

export interface EditorPaneProps {
  value: string;
  onChange: (next: string) => void;
  fileKind: FileKind;
  onFileKindChange: (next: FileKind) => void;
  truncated: boolean;
}

export default function EditorPane({
  value,
  onChange,
  fileKind,
  onFileKindChange,
  truncated,
}: EditorPaneProps) {
  const taRef = useRef<HTMLTextAreaElement | null>(null);
  const preRef = useRef<HTMLPreElement | null>(null);

  // keep highlight overlay scrolled with the textarea
  useEffect(() => {
    const ta = taRef.current;
    const pre = preRef.current;
    if (!ta || !pre) return;
    const onScroll = (): void => {
      pre.scrollTop = ta.scrollTop;
      pre.scrollLeft = ta.scrollLeft;
    };
    ta.addEventListener("scroll", onScroll);
    return () => ta.removeEventListener("scroll", onScroll);
  }, []);

  const sizeKb = Math.ceil(new Blob([value]).size / 1024);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="bzl-filekind" className="text-sm font-medium text-slate-700">
          File kind
        </label>
        <select
          id="bzl-filekind"
          className="rounded border border-slate-300 bg-white px-2 py-1 text-sm"
          value={fileKind}
          onChange={(e) => onFileKindChange(e.target.value as FileKind)}
        >
          <option value="build">BUILD / BUILD.bazel</option>
          <option value="workspace">WORKSPACE</option>
          <option value="bzl">.bzl</option>
        </select>
        <span className="text-xs text-slate-500">{sizeKb} KB</span>
      </div>

      {truncated ? (
        <div
          role="status"
          className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900"
        >
          Input exceeds 2&nbsp;MB. Only the first portion is analyzed.
        </div>
      ) : null}

      <div className="relative h-80 overflow-hidden rounded border border-slate-300 font-mono text-sm leading-6">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre-wrap break-words bg-slate-900 p-3 text-slate-100"
          dangerouslySetInnerHTML={{ __html: highlight(value + "\n", "bazel") }}
        />
        <textarea
          ref={taRef}
          aria-label="Bazel BUILD file input"
          spellCheck={false}
          wrap="soft"
          className="absolute inset-0 h-full w-full resize-none overflow-auto bg-transparent p-3 font-mono text-sm leading-6 text-transparent caret-white outline-none"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Tab") {
              e.preventDefault();
              const ta = e.currentTarget;
              const start = ta.selectionStart;
              const end = ta.selectionEnd;
              const next = value.slice(0, start) + "    " + value.slice(end);
              onChange(next);
              requestAnimationFrame(() => {
                ta.selectionStart = start + 4;
                ta.selectionEnd = start + 4;
              });
            }
          }}
        />
      </div>
      <p className="text-xs text-slate-500">
        Press Tab to insert 4 spaces. All processing runs in your browser.
      </p>
    </div>
  );
}

export { MAX_BYTES };