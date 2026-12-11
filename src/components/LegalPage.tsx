import { Link } from "@tanstack/react-router";
import { ArrowUp, ChevronDown, MapPin, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export type LegalSection = { id: string; title: string; body: ReactNode };
export type LegalPoint = { icon: LucideIcon; title: string; text: string };

const DOCS = [
  { to: "/privacy", label: "Privacy" },
  { to: "/terms", label: "Terms" },
] as const;

const pad = (n: number) => String(n).padStart(2, "0");

/** Where Heravote is based, as on the Contact page. */
export const COMPANY_ADDRESS = "Cape Coast, Ghana";

/**
 * The Privacy Policy and Terms of Service layout: a quiet header with a
 * switch between the two, a few points "at a glance", then a single reading
 * column with numbered sections. A contents rail follows the reader (a
 * dropdown on phones) and a thin bar at the top shows reading progress.
 */
export default function LegalPage({ doc, title, updated, intro, points, sections }: {
  doc: "/privacy" | "/terms"; title: string; updated: string; intro: ReactNode; points: LegalPoint[]; sections: LegalSection[];
}) {
  const bodyRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(sections[0]?.id);
  const [progress, setProgress] = useState(0);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const words = bodyRef.current?.innerText.split(/\s+/).filter(Boolean).length ?? 0;
    setMinutes(Math.max(1, Math.round(words / 220)));

    const onScroll = () => {
      const el = bodyRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      const span = r.height - window.innerHeight * 0.5;
      setProgress(Math.min(1, Math.max(0, (window.innerHeight * 0.25 - r.top) / Math.max(span, 1))));
      // Above the first section (back at the top), the first one is current.
      if (r.top > window.innerHeight * 0.25 && sections[0]) setActive(sections[0].id);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);

    // The section crossing the upper part of the screen is the current one.
    const io = new IntersectionObserver(
      (entries) => {
        const hit = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (hit) setActive(hit.target.id);
      },
      { rootMargin: "-25% 0px -65% 0px" },
    );
    sections.forEach((s) => { const el = document.getElementById(s.id); if (el) io.observe(el); });
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); io.disconnect(); };
  }, [sections]);

  const contents = (onPick?: () => void) => (
    <ol className="space-y-0.5 text-sm">
      {sections.map((s, i) => {
        const on = active === s.id;
        return (
          <li key={s.id}>
            <a
              href={`#${s.id}`}
              onClick={onPick}
              aria-current={on ? "location" : undefined}
              className={`group flex items-baseline gap-3 border-l-2 py-1.5 pl-3 transition-colors ${on ? "border-[#E3F09B] text-white" : "border-white/10 text-zinc-500 hover:border-white/30 hover:text-zinc-200"}`}
            >
              <span className={`font-mono text-[11px] tabular-nums ${on ? "text-[#E3F09B]" : "text-zinc-600 group-hover:text-zinc-400"}`}>{pad(i + 1)}</span>
              <span>{s.title}</span>
            </a>
          </li>
        );
      })}
    </ol>
  );
  const activeIndex = Math.max(0, sections.findIndex((s) => s.id === active));
  const link = "text-white underline decoration-[#E3F09B]/60 decoration-1 underline-offset-4 transition-colors hover:decoration-[#E3F09B]";

  return (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased">
      {/* Reading progress */}
      <div aria-hidden="true" className="fixed inset-x-0 top-0 z-[60] h-0.5">
        <div className="h-full origin-left bg-[#E3F09B] transition-transform duration-150 ease-out" style={{ transform: `scaleX(${progress})` }} data-reading-progress />
      </div>

      <main className="mx-auto w-full max-w-6xl px-4 pb-28 pt-10 sm:px-8 sm:pt-16 lg:px-12" data-legal-page={doc}>
        {/* Header */}
        <header className="mx-auto max-w-3xl text-center">
          <nav aria-label="Legal documents" className="inline-flex rounded-full border border-white/10 bg-white/[0.03] p-1 text-sm">
            {DOCS.map((d) => (
              <Link
                key={d.to}
                to={d.to}
                aria-current={d.to === doc ? "page" : undefined}
                className={`rounded-full px-5 py-1.5 font-medium transition-colors ${d.to === doc ? "bg-white text-[#0d1f36]" : "text-zinc-400 hover:text-white"}`}
              >
                {d.label}
              </Link>
            ))}
          </nav>
          <h1 className="mt-8 text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
          <div className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">{intro}</div>
          <p className="mt-6 text-xs uppercase tracking-[0.18em] text-zinc-500" data-legal-meta>
            Updated {updated}
            {minutes !== null && <><span aria-hidden="true" className="px-2 text-zinc-700">/</span>{minutes} min read</>}
          </p>
        </header>

        {/* At a glance */}
        <section aria-labelledby="glance" className="mx-auto mt-14 max-w-5xl">
          <h2 id="glance" className="sr-only">At a glance</h2>
          <ul className="grid gap-px overflow-hidden rounded-2xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
            {points.map((p) => (
              <li key={p.title} className="bg-[#0d1f36] p-6">
                <p.icon className="h-5 w-5 text-[#E3F09B]" strokeWidth={1.75} aria-hidden="true" />
                <h3 className="mt-4 text-sm font-semibold text-white">{p.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-zinc-400">{p.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <div className="mt-16 grid gap-10 lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-16">
          {/* Contents: a rail on wide screens, a dropdown on phones */}
          <aside className="lg:sticky lg:top-28 lg:self-start">
            <nav aria-label="Contents" className="hidden lg:block">
              <p className="mb-3 text-xs uppercase tracking-[0.18em] text-zinc-500">Contents</p>
              {contents()}
            </nav>
            <div className="lg:hidden">
              <button
                type="button"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((o) => !o)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-left text-sm"
              >
                <span className="truncate">
                  <span className="mr-2 font-mono text-[11px] text-[#E3F09B]">{pad(activeIndex + 1)}</span>
                  {sections[activeIndex]?.title}
                </span>
                <ChevronDown className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${menuOpen ? "rotate-180" : ""}`} />
              </button>
              {menuOpen && <nav aria-label="Contents" className="mt-2 rounded-xl border border-white/10 bg-[#0a192a] p-2">{contents(() => setMenuOpen(false))}</nav>}
            </div>
          </aside>

          {/* Reading column */}
          <div ref={bodyRef} className="min-w-0 max-w-[68ch]">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="scroll-mt-28 border-t border-white/10 py-10 first:border-t-0 first:pt-0">
                <p className="font-mono text-xs tabular-nums text-zinc-600">{pad(i + 1)}</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white">{s.title}</h2>
                <div className="mt-4 space-y-4 text-[15px] leading-7 text-zinc-300 sm:text-base sm:leading-8 [&_a]:text-white [&_a]:underline [&_a]:decoration-[#E3F09B]/60 [&_a]:decoration-1 [&_a]:underline-offset-4 [&_a:hover]:decoration-[#E3F09B] [&_li]:pl-1.5 [&_li::marker]:text-zinc-600 [&_strong]:font-medium [&_strong]:text-white [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
                  {s.body}
                </div>
              </section>
            ))}

            <div className="mt-6 flex flex-col gap-6 rounded-2xl border border-white/10 bg-white/[0.03] p-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-medium text-white">Still have a question?</p>
                <p className="mt-1 text-sm text-zinc-400">
                  Email <a href="mailto:support@heravote.com" className={link}>support@heravote.com</a> or <Link to="/contact" className={link}>contact us</Link>.
                </p>
                <address className="mt-3 flex items-center gap-2 text-sm not-italic text-zinc-400" data-company-address>
                  <MapPin className="h-4 w-4 shrink-0 text-[#E3F09B]" strokeWidth={1.75} aria-hidden="true" />
                  <span><span className="text-white">Heravote</span>, {COMPANY_ADDRESS}</span>
                </address>
              </div>
              <button type="button" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} className="inline-flex items-center gap-2 self-start text-sm text-zinc-400 transition-colors hover:text-white sm:self-auto">
                <ArrowUp className="h-4 w-4" /> Back to top
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
