import { createFileRoute, Link } from "@tanstack/react-router";
import { CreditCard, LockKeyhole, MailX, ShieldCheck } from "lucide-react";
import LegalPage, { COMPANY_ADDRESS, type LegalPoint, type LegalSection } from "#/components/LegalPage";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy Policy | Heravote" },
      { name: "description", content: "What personal information Heravote collects when you vote, organise an event or election, or take part as a nominee, and how it is used and protected." },
    ],
  }),
  component: Privacy,
});

const points: LegalPoint[] = [
  { icon: ShieldCheck, title: "Never sold", text: "We don't sell your personal information to anyone." },
  { icon: LockKeyhole, title: "Protected codes", text: "Passwords are hashed and access codes are never stored as plain text." },
  { icon: CreditCard, title: "Safe payments", text: "Card and mobile money details stay with Paystack, not us." },
  { icon: MailX, title: "Opt out any time", text: "Stop campaign texts and emails with one link." },
];

const sections: LegalSection[] = [
  {
    id: "who-we-are",
    title: "Who we are",
    body: (
      <p>
        Heravote is an online voting platform for awards, events, competitions and organisation elections, used on the web and by USSD, based in {COMPANY_ADDRESS}. This policy explains what personal information we collect, why, and the choices you have. It applies to everyone who uses Heravote: voters, organisers, nominees and visitors.
      </p>
    ),
  },
  {
    id: "what-we-collect",
    title: "Information we collect",
    body: (
      <>
        <p>We only collect what we need to run votes, take payments and keep the platform secure:</p>
        <ul>
          <li><strong>Organisers:</strong> your name, email address, phone number, organisation and password (stored only as a secure hash), and the events, elections, nominees and voter lists you create.</li>
          <li><strong>Voters in elections:</strong> the name, phone number and email address the organiser registered for you, your access code (stored in protected form, never as plain text) and your ballot.</li>
          <li><strong>Voters in events:</strong> the nominee you voted for, the number of votes, and the payment details needed to record them, such as your phone number or email address and the payment reference. Card and mobile money details are entered with our payment provider; we never see or store your full card number or PIN.</li>
          <li><strong>Nominees:</strong> the name, photo, description and phone number the organiser added for you, and anything you add yourself in the nominee portal, such as videos, flyers and chat messages.</li>
          <li><strong>Technical information:</strong> your IP address, browser or device details, and a record of important account actions, which we use to keep accounts and votes secure.</li>
        </ul>
      </>
    ),
  },
  {
    id: "how-we-use",
    title: "How we use your information",
    body: (
      <ul>
        <li>To run elections and voting events, count votes and show results.</li>
        <li>To take vote payments, confirm them and, where needed, handle refunds.</li>
        <li>To send messages about the votes you are part of, such as access codes, vote confirmations and receipts, by SMS or email.</li>
        <li>To let organisers manage their events and elections, and nominees use the nominee portal.</li>
        <li>To prevent fraud, duplicate voting and abuse, and to keep the platform secure.</li>
        <li>To send news and offers from Heravote or an organiser, if you can receive them. Every such message tells you how to stop them.</li>
        <li>To meet our legal obligations, for example keeping payment records.</li>
      </ul>
    ),
  },
  {
    id: "sharing",
    title: "Who we share it with",
    body: (
      <>
        <p>We do not sell your personal information. We share it only where it is needed to provide the service:</p>
        <ul>
          <li><strong>Organisers</strong> see the information for their own events and elections, such as voter lists, vote payments and results.</li>
          <li><strong>Payment providers</strong> (Paystack) process card and mobile money payments.</li>
          <li><strong>Messaging providers</strong> deliver our SMS and email messages.</li>
          <li><strong>Hosting, storage and security providers</strong> run our servers, store uploaded images and videos, and protect the platform from bots and attacks.</li>
          <li><strong>AI services</strong> may be used, when an organiser or nominee asks, to design campaign flyers from the details and photos they provide.</li>
          <li><strong>Authorities</strong>, when the law requires it.</li>
        </ul>
        <p>Public pages show what organisers choose to publish, such as event names, nominee names, photos and, where enabled, results.</p>
      </>
    ),
  },
  {
    id: "cookies",
    title: "Cookies",
    body: (
      <p>
        We use cookies that are needed for Heravote to work: to keep you signed in, to remember a voter's session while they vote, and to protect forms from abuse. We don't use advertising cookies.
      </p>
    ),
  },
  {
    id: "security",
    title: "How we protect it",
    body: (
      <p>
        Connections to Heravote are encrypted. Passwords are hashed, voter access codes are stored in protected form, and access to organiser data is limited to the organiser and authorised Heravote staff. No system is perfectly secure, but we work to protect your information and will act quickly if something goes wrong.
      </p>
    ),
  },
  {
    id: "retention",
    title: "How long we keep it",
    body: (
      <p>
        We keep information for as long as an account, event or election needs it, and payment records for as long as the law requires. Organisers can delete their events, elections, nominees and voters. When you ask us to delete your information, we will, unless we need to keep it for legal or security reasons.
      </p>
    ),
  },
  {
    id: "your-rights",
    title: "Your choices and rights",
    body: (
      <>
        <p>Under Ghana's Data Protection Act, 2012 (Act 843) and similar laws, you can ask us to:</p>
        <ul>
          <li>tell you what personal information we hold about you and give you a copy;</li>
          <li>correct information that is wrong;</li>
          <li>delete your information, or stop using it for messages.</li>
        </ul>
        <p>
          To stop campaign texts, reply as the message says or visit <Link to="/stop">heravote.com/stop</Link>. Every campaign email has an unsubscribe link. For anything else, email <a href="mailto:support@heravote.com">support@heravote.com</a>. If your information was added by an organiser, such as a voter list, you can also ask them directly.
        </p>
      </>
    ),
  },
  {
    id: "children",
    title: "Children",
    body: (
      <p>
        Organiser accounts are for adults. Where an organiser runs an election or event that involves young people, such as a school election, the organiser is responsible for having the permission needed to add their information.
      </p>
    ),
  },
  {
    id: "changes",
    title: "Changes to this policy",
    body: (
      <p>
        We may update this policy as Heravote changes. We will change the date at the top when we do, and tell organisers about important changes.
      </p>
    ),
  },
];

function Privacy() {
  return (
    <LegalPage
      doc="/privacy"
      title="Privacy Policy"
      updated="11 December 2026"
      intro={<p>Your votes and your personal information matter. Here is, in plain language, what Heravote collects and how we look after it.</p>}
      points={points}
      sections={sections}
    />
  );
}
