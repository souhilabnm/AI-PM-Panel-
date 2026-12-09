/** Side drawer (server), console style: white panel from the right, soft shadow, quiet icon buttons: the list stays behind it; » closes, ↓ / ↑ (or j / k) step through the list, Esc closes. */
import Link from "next/link";
import { DrawerKeys, IdChip } from "./drawer-chrome";
import { btn, Icon } from "./ui";

export function Drawer({
  close, prev, next, kind, idLabel = "ID", id, position, nav, status, stats, children,
}: {
  close: string; prev: string | null; next: string | null;
  kind: string; idLabel?: string; id: string; position?: string; nav?: React.ReactNode;
  status?: React.ReactNode; stats?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <>
      <DrawerKeys close={close} prev={prev} next={next} />
      <div className="fixed inset-0 md:left-60 z-40">
        <Link href={close} scroll={false} aria-label="Close" className="absolute inset-0 bg-[#1f1f1d]/10" />
        <aside className="absolute inset-y-0 right-0 left-0 md:left-auto md:w-[min(1180px,calc(100%-2rem))] bg-phx-bg border-l border-phx-line shadow-[0_0_40px_rgba(0,0,0,0.08)] flex flex-col">
          <div className="flex flex-wrap items-center gap-2 px-5 h-14 border-b border-phx-line shrink-0">
            <Link href={close} scroll={false} title="Close (Esc)" className={btn.icon}><Icon name="chevsRight" /></Link>
            <Link href={next ?? "#"} scroll={false} title="Next (j)" aria-disabled={!next} className={btn.icon}><Icon name="down" /></Link>
            <Link href={prev ?? "#"} scroll={false} title="Previous (k)" aria-disabled={!prev} className={btn.icon}><Icon name="up" /></Link>
            <span className="ml-2 text-[15px] text-phx-fg">{kind}</span>
            <IdChip label={idLabel} value={id} />
            {position && <span className="text-xs text-phx-muted tabular-nums">{position}</span>}
            {nav}
            <span className="ml-auto">{status}</span>
          </div>
          {stats && <div className="flex flex-wrap items-end gap-x-10 gap-y-3 px-5 py-4 border-b border-phx-line bg-phx-panel shrink-0">{stats}</div>}
          <div className="flex-1 min-h-0">{children}</div>
        </aside>
      </div>
    </>
  );
}
