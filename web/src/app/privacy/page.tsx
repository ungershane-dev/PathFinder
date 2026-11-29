import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Privacy · PathFinder" };

export default function Privacy() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-12 leading-relaxed sm:px-6">
      <Link href="/" className="text-lg font-bold tracking-tight">
        Path<span className="text-lake">Finder</span>
      </Link>
      <h1 className="mb-6 mt-10 text-3xl font-bold tracking-tight">Privacy</h1>

      <div className="space-y-5 text-[17px]">
        <p>
          PathFinder is a free tool built by a Notre Dame student. It isn&apos;t affiliated with or endorsed by the
          University of Notre Dame. Here is exactly what it does with your information.
        </p>

        <h2 className="pt-2 text-lg font-semibold">Your transcript</h2>
        <p>
          If you add your unofficial transcript, it&apos;s read inside your own browser. The file is never uploaded,
          and grades and GPA are ignored. PathFinder keeps only the list of course codes (for example, ECON 10010) in
          your browser. When you build a schedule or check your degree progress, those course codes are sent along
          with the request so PathFinder can skip what you&apos;ve taken. They aren&apos;t stored. Remove the list any
          time with the Remove link. If you add screenshots instead of the PDF, they&apos;re sent to the AI once to
          read the course codes and aren&apos;t saved.
        </p>

        <h2 className="pt-2 text-lg font-semibold">What you type</h2>
        <p>
          Your request (&ldquo;two econ electives and a theology&rdquo;) is sent to PathFinder&apos;s server to build
          schedules. If the AI is turned on, the request is also sent to Anthropic&apos;s Claude API to understand it.
          PathFinder doesn&apos;t store what you type.
        </p>

        <h2 className="pt-2 text-lg font-semibold">If you sign in</h2>
        <p>
          Sign-in uses your Notre Dame Google account. PathFinder stores your email address and the schedules you
          choose to save. It never sees your password, and it doesn&apos;t use your NetID or connect to your ND
          records. Use &ldquo;Delete my data&rdquo; in the account menu to remove your account and saved schedules.
        </p>

        <h2 className="pt-2 text-lg font-semibold">Usage counts</h2>
        <p>
          To see whether PathFinder is useful, it counts actions like &ldquo;a schedule was built&rdquo; or &ldquo;a
          class was opened in PATH&rdquo;, tied to a random ID stored in your browser. These counts don&apos;t include
          what you typed or which courses you&apos;ve taken.
        </p>

        <h2 className="pt-2 text-lg font-semibold">Class information</h2>
        <p>
          Class times, seats and descriptions come from Notre Dame&apos;s public class search and catalog. They can be
          out of date. Always check PATH before registering, and confirm your plans with your advisor.
        </p>
      </div>
    </main>
  );
}
