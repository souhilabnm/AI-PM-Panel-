"use client";
/** Settings → Customization (spec §20): what custom/ holds, what is broken, and a way back to the default panel. */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { btn } from "@/ui/ui";

export function RestoreDefault({ projectId, file }: { projectId: string; file?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" disabled={busy} className={file ? btn.small : btn.secondary}
      onClick={async () => {
        if (!confirm(file ? `Remove ${file}?` : "Remove every customization of this project and go back to the standard panel?")) return;
        setBusy(true);
        await fetch(`/api/p/${projectId}/custom${file ? `?path=${encodeURIComponent(file)}` : ""}`, { method: "DELETE" });
        setBusy(false);
        router.refresh();
      }}>
      {file ? "Remove" : "Restore default"}
    </button>
  );
}
