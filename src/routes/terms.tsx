import { createFileRoute, Link } from "@tanstack/react-router";
import { Ban, Scale, UserCheck, Wallet } from "lucide-react";
import LegalPage, { COMPANY_ADDRESS, type LegalPoint, type LegalSection } from "#/components/LegalPage";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: [
      { title: "Terms of Service | Heravote" },
      { name: "description", content: "The terms for using Heravote to vote, organise events and elections, or take part as a nominee." },
    ],
  }),
  component: Terms,
});

const points: LegalPoint[] = [
  { icon: UserCheck, title: "Organisers in charge", text: "Each organiser runs, and answers for, their own events and elections." },
  { icon: Wallet, title: "Votes count when paid", text: "A paid vote counts once its payment is confirmed while voting is open." },
  { icon: Ban, title: "Fair play only", text: "No fraud, bots, spam or attempts to interfere with votes." },
  { icon: Scale, title: "Ghanaian law", text: "These terms are governed by the laws of Ghana." },
];

const sections: LegalSection[] = [
  {
    id: "agreement",
    title: "Using Heravote",
    body: (
      <p>
        These terms are an agreement between you and Heravote, of {COMPANY_ADDRESS}. They apply when you use Heravote, on the web or by USSD, to vote, to organise an event or election, or to take part as a nominee. By using Heravote you agree to them. If you use Heravote for an organisation, you agree to them on its behalf.
      </p>
    ),
  },
  {
    id: "accounts",
    title: "Accounts",
    body: (
      <ul>
        <li>Give accurate details when you create an account, and keep them up to date.</li>
        <li>Keep your password, and any access codes you receive, private. You are responsible for what happens with your account.</li>
        <li>Tell us straight away at <a href="mailto:support@heravote.com">support@heravote.com</a> if you think someone else has used your account or code.</li>
      </ul>
    ),
  },
  {
    id: "organisers",
    title: "Organisers",
    body: (
      <>
        <p>If you run an event or election on Heravote, you are responsible for it. In particular:</p>
        <ul>
          <li>the event, categories, nominees, candidates and rules you publish must be accurate and lawful;</li>
          <li>you must have permission to add the people you add, such as nominees, candidates and voters, and to use their names, photos and contact details;</li>
          <li>you decide when voting opens and closes, the price of a vote, and whether results are shown;</li>
          <li>you handle questions and complaints from your voters and nominees, with our support where needed;</li>
          <li>messages you send through Heravote, by SMS or email, must be ones the recipients can expect and must not be spam.</li>
        </ul>
      </>
    ),
  },
  {
    id: "voting",
    title: "Voting",
    body: (
      <ul>
        <li>Vote only as allowed by the organiser's rules. In elections, each access code is for the voter it was issued to.</li>
        <li>Don't try to vote more than allowed, use bots or scripts, or interfere with anyone else's vote.</li>
        <li>A vote is counted when it is recorded on Heravote. For paid votes, that is when the payment is confirmed while voting is open. You can check a paid vote at <Link to="/vote/verify">Verify a vote</Link>.</li>
      </ul>
    ),
  },
  {
    id: "payments",
    title: "Payments",
    body: (
      <>
        <p>
          Paid votes are processed by our payment provider (Paystack) by card or mobile money, at the price the organiser set. Votes that have been counted are final, unless the payment is reversed by the payment provider, in which case its votes no longer count.
        </p>
        <p>
          If a payment goes through but its votes can't be counted, for example because voting closed while you were paying, we record it for the organiser, who can count it or refund it. Contact the organiser, or us, with your payment reference.
        </p>
        <p>
          Organisers receive the money from their events, less Heravote's platform fee, as agreed for the event.
        </p>
      </>
    ),
  },
  {
    id: "acceptable-use",
    title: "Acceptable use",
    body: (
      <>
        <p>Don't use Heravote to:</p>
        <ul>
          <li>break the law, or run an event or election that is fraudulent or misleading;</li>
          <li>publish content that is hateful, abusive, sexually explicit, or that infringes someone else's rights;</li>
          <li>send spam or messages people haven't agreed to receive;</li>
          <li>attack, overload, probe or reverse-engineer the platform, or get around its security.</li>
        </ul>
        <p>We may remove content, pause an event or election, or close an account that breaks these terms.</p>
      </>
    ),
  },
  {
    id: "content",
    title: "Your content",
    body: (
      <p>
        You keep ownership of what you upload, such as photos, videos, descriptions and messages. You allow Heravote to store and show it as needed to run your event or election, including on public pages and in flyers you create. Heravote's name, logo and software remain ours.
      </p>
    ),
  },
  {
    id: "privacy",
    title: "Privacy",
    body: (
      <p>
        How we handle personal information is explained in our <Link to="/privacy">Privacy Policy</Link>.
      </p>
    ),
  },
  {
    id: "availability",
    title: "Availability and liability",
    body: (
      <>
        <p>
          We work hard to keep Heravote running, secure and accurate, but we can't promise it will always be available or free of errors. Payment, SMS and network providers outside our control can also fail.
        </p>
        <p>
          As far as the law allows, Heravote is not liable for indirect losses, or for losses caused by an organiser's decisions, by third-party services, or by events beyond our reasonable control. Nothing in these terms limits rights you have under the law that can't be limited.
        </p>
      </>
    ),
  },
  {
    id: "ending",
    title: "Ending your use",
    body: (
      <p>
        You can stop using Heravote at any time, and ask us to close your account. We may suspend or close an account that breaks these terms or puts other users at risk. Records we must keep, such as payment records, are kept as the law requires.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes and governing law",
    body: (
      <p>
        We may update these terms. We will change the date at the top when we do, and tell organisers about important changes. These terms are governed by the laws of Ghana.
      </p>
    ),
  },
];

function Terms() {
  return (
    <LegalPage
      doc="/terms"
      title="Terms of Service"
      updated="11 December 2026"
      intro={<p>These terms set out the rules for using Heravote, so that every vote can be trusted. Please read them with our <Link to="/privacy" className="text-white underline decoration-[#E3F09B]/60 underline-offset-4 hover:decoration-[#E3F09B]">Privacy Policy</Link>.</p>}
      points={points}
      sections={sections}
    />
  );
}
