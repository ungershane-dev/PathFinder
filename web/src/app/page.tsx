import Link from "next/link";
import { AccountMenu } from "@/components/AccountMenu";
import { Planner } from "@/components/Planner";
import { loadDataset, termName } from "@/lib/data";

export default function Home() {
  const data = loadDataset();
  const collected = new Date(data.collected_at);

  return (
    <div className="mx-auto max-w-6xl px-4 sm:px-6">
      <header className="flex items-center justify-between pt-6">
        <Link href="/" className="text-lg font-bold tracking-tight">
          Path<span className="text-lake">Finder</span>
        </Link>
        <div className="flex items-center gap-5">
          <Link href="/plan" className="text-sm text-muted hover:text-ink">
            My degree plan
          </Link>
          <AccountMenu />
        </div>
      </header>

      <Planner term={termName(data.term)} sample={data.source.startsWith("DEV SAMPLE")} />

      <footer className="pb-36 pt-4 text-center text-xs text-muted">
        <p>
          Student-built, not affiliated with Notre Dame. Classes updated{" "}
          {collected.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Indiana/Indianapolis" })}
          . Confirm plans with your advisor.{" "}
          <Link href="/privacy" className="underline hover:text-ink">
            Privacy
          </Link>
        </p>
      </footer>
    </div>
  );
}
