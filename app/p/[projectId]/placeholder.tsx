import type { PanelModule } from "@/modules";

export function Placeholder({ module }: { module: PanelModule }) {
  return (
    <div>
      <h1 className="text-xl font-semibold">{module.label}</h1>
      <p className="mt-1 text-muted">{module.summary}</p>
      <div className="mt-6 rounded-lg border border-dashed border-line p-6 text-sm text-muted">
        Not built yet — arrives in milestone {module.milestone}.
      </div>
    </div>
  );
}
