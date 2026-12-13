import { MatrixMemberPage } from "@/components/matrix-member-pages";
import { readRunTotals, scriptMarket } from "@/lib/matrix-script-market";
import { statisticsPath } from "@/lib/matrix-web/auth";

export const dynamic = "force-dynamic";
export const metadata = { title: "Statistics", robots: { index: false, follow: false } };

const count = new Intl.NumberFormat("en-GB");

function duration(value: string) {
  const seconds = BigInt(value);
  const hours = count.format(seconds / BigInt(3600));
  const minutes = ((seconds / BigInt(60)) % BigInt(60)).toString().padStart(2, "0");
  const remainder = (seconds % BigInt(60)).toString().padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

async function statistics(account: string) {
  try {
    const totals = await readRunTotals(scriptMarket(), account);
    const groups = [
      { title: "Personal totals", seconds: totals.personalSeconds, xp: totals.personalXp },
      { title: "Global totals", seconds: totals.globalSeconds, xp: totals.globalXp },
    ];
    return (
      <>
        <div className="grid gap-4 md:grid-cols-2">
          {groups.map(group => (
            <section key={group.title} className="rounded-xl border border-white/12 bg-surface p-5">
              <h2 className="text-xl font-semibold">{group.title}</h2>
              <dl className="mt-4 grid grid-cols-2 gap-4">
                <div><dt className="text-sm text-muted">Active runtime</dt><dd className="mt-1 break-words text-2xl tabular-nums">{duration(group.seconds)}</dd></div>
                <div><dt className="text-sm text-muted">XP gained</dt><dd className="mt-1 break-words text-2xl tabular-nums">{count.format(BigInt(group.xp))}</dd></div>
              </dl>
            </section>
          ))}
        </div>
        <p className="mt-5 text-sm text-muted">Totals include completed runs synced by Matrix clients.</p>
      </>
    );
  } catch {
    return <p role="status" className="text-muted">Online statistics are temporarily unavailable.</p>;
  }
}

export default function MatrixStatistics() {
  return <MatrixMemberPage path={statisticsPath} title="Statistics">{statistics}</MatrixMemberPage>;
}
