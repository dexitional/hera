import { Link } from "@tanstack/react-router";
import {
  Award, BadgeCheck, Briefcase, Building2, FileText, Info, LogIn, Mail, Newspaper,
  ShieldCheck, ThumbsUp, Trophy, UserPlus, Vote, type LucideIcon,
} from "lucide-react";

type FooterLink = { label: string; to: string; icon: LucideIcon };

// Link groups, laid out like a classic site footer: the brand on the left,
// a column per group, and the legal links along the bottom. Each heading
// and link has an icon for what it leads to.
const GROUPS: { title: string; icon: LucideIcon; links: FooterLink[] }[] = [
  {
    title: "Vote",
    icon: ThumbsUp,
    links: [
      { label: "Events voting", to: "/events", icon: Trophy },
      { label: "Elections voting", to: "/elections", icon: Vote },
      { label: "Verify a vote", to: "/vote/verify", icon: BadgeCheck },
    ],
  },
  {
    title: "Organisers",
    icon: Briefcase,
    links: [
      { label: "Create an account", to: "/auth/signup", icon: UserPlus },
      { label: "Sign in", to: "/auth/signin", icon: LogIn },
      { label: "Nominee portal", to: "/nominee-portal", icon: Award },
    ],
  },
  {
    title: "Company",
    icon: Building2,
    links: [
      { label: "About us", to: "/about", icon: Info },
      { label: "Blog", to: "/blog", icon: Newspaper },
      { label: "Contact us", to: "/contact", icon: Mail },
    ],
  },
];

const LEGAL: FooterLink[] = [
  { label: "Privacy Policy", to: "/privacy", icon: ShieldCheck },
  { label: "Terms of Service", to: "/terms", icon: FileText },
];

export default function Footer() {
  return (
    <>
    <footer className="w-full border-t border-white/10 bg-[#0a192a] print:hidden" data-site-footer>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-8 sm:pt-16">
        <div className="grid grid-cols-2 gap-x-6 gap-y-10 md:grid-cols-5 lg:gap-x-12">
          <div className="col-span-2 md:pr-8">
            <Link to="/" aria-label="Heravote home" className="inline-block">
              <img src="/logo512.png" alt="Heravote" className="-ml-2 h-16 sm:h-20" />
            </Link>
            <p className="mt-3 max-w-sm text-sm leading-relaxed text-zinc-300 sm:text-base">
              Secure digital voting for awards, elections and competitions. Run transparent elections and pay-per-vote events, with real-time results, on the web and by USSD.
            </p>
          </div>

          {GROUPS.map((group) => (
            <nav key={group.title} aria-label={group.title}>
              <h2 className="flex items-center gap-2 text-sm font-bold text-white sm:text-base">
                <group.icon className="h-4 w-4 shrink-0 text-purple-400" strokeWidth={2.5} aria-hidden="true" />
                {group.title}
              </h2>
              <ul className="mt-4 space-y-3 sm:mt-5 sm:space-y-4">
                {group.links.map((link) => (
                  <li key={link.to}>
                    <Link to={link.to as any} className="group inline-flex items-center gap-2.5 text-sm text-zinc-400 transition-colors hover:text-white sm:text-base">
                      <link.icon className="h-4 w-4 shrink-0 text-zinc-500 transition-colors group-hover:text-purple-400" strokeWidth={2.5} aria-hidden="true" />
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-12 flex flex-col-reverse gap-3 border-t border-white/10 pt-6 text-sm sm:flex-row sm:items-center sm:justify-between">
          <p className="text-zinc-500">© {new Date().getFullYear()} Heravote. All rights reserved.</p>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {LEGAL.map((link, i) => (
              <span key={link.to} className="flex items-center gap-2">
                {i > 0 && <span aria-hidden="true" className="text-zinc-600">·</span>}
                <Link to={link.to as any} className="group inline-flex items-center gap-1.5 text-zinc-300 transition-colors hover:text-white">
                  <link.icon className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition-colors group-hover:text-purple-400" strokeWidth={2.5} aria-hidden="true" />
                  {link.label}
                </Link>
              </span>
            ))}
          </nav>
        </div>
      </div>
    </footer>
    <button
      className="fixed bottom-6 right-6 z-50 p-4 bg-purple-600 text-white rounded-full shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105"
      tabIndex={0}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="24"
        height="24"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="tabler-icon tabler-icon-message-circle w-6 h-6"
      >
        <path d="M3 20l1.3 -3.9c-2.324 -3.437 -1.426 -7.872 2.1 -10.374c3.526 -2.501 8.59 -2.296 11.845 .48c3.255 2.777 3.695 7.266 1.029 10.501c-2.666 3.235 -7.615 4.215 -11.574 2.293l-4.7 1"></path>
      </svg>
    </button>
    </>
  )
}