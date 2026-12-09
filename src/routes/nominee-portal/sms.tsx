import { createFileRoute, redirect } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { getNomineeMeFn } from "#/server/nominee-portal";
import { cancelNomineeSmsRequestFn, getNomineeSmsFn, quoteNomineeSmsFn, requestNomineeSmsBundleFn, sendNomineeSmsFn } from "#/server/bulk-sms";
import { nomineeTemplates } from "#/lib/bulk-sms";
import { BroadcastList, CreditsPanel, SmsComposer, type SmsQuote } from "#/components/sms/SmsParts";
import { PANEL } from "#/components/nominee/NomineeDashboard";
import { Reveal } from "#/components/nominee/Reveal";

const smsQuery = () => queryOptions({
  queryKey: ["nominee-sms"],
  queryFn: () => getNomineeSmsFn(),
  refetchInterval: (q) => ((q.state.data as any)?.broadcasts?.some((b: any) => b.status === "sending") ? 3000 : false),
});

export const Route = createFileRoute("/nominee-portal/sms")({
  loader: async ({ context }: any) => {
    const me = await getNomineeMeFn();
    if (!me) throw redirect({ to: "/nominee-portal", search: { code: undefined } });
    if (!me.activated) throw redirect({ to: "/nominee-portal/profile" });
    await context.queryClient.ensureQueryData(smsQuery());
    return { me };
  },
  head: () => ({ meta: [{ title: "SMS Campaign | Heravote" }, { name: "robots", content: "noindex" }] }),
  component: NomineeSms,
});

function NomineeSms() {
  const { data } = useSuspenseQuery(smsQuery());
  const qc = useQueryClient();
  const refresh = () => qc.invalidateQueries({ queryKey: ["nominee-sms"] });

  const [host, setHost] = useState("");
  useEffect(() => setHost(window.location.host), []);
  const templates = useMemo(
    () => nomineeTemplates({
      eventTitle: data.event.title,
      eventUrl: "",
      endAt: data.event.endAt,
      isActive: data.event.isActive,
      nomineeName: data.nominee.name,
      nomineeCode: data.nominee.code,
      category: data.nominee.category,
      nomineeUrl: `${host}/nominee/${data.nominee.code}`,
    }),
    [data, host],
  );

  return (
    <div className="space-y-6">
      <Reveal>
        <h1 className="flex items-center gap-3 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
          <MessageSquareText className="h-7 w-7 text-purple-300" /> SMS campaign
        </h1>
        <p className="mt-1 text-zinc-300">
          Text your supporters a reminder or campaign message. You can send to the groups your organiser has opened to nominees; the numbers stay private.
        </p>
      </Reveal>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
        <div className="space-y-6">
          <Reveal delay={80}>
            <SmsComposer
              panel={PANEL}
              groups={data.groups}
              templates={templates}
              balance={data.balance}
              smsReady={data.smsReady}
              history={data.broadcasts as any}
              emptyGroups="Your organiser hasn't opened any contact groups to nominees yet. Ask them to allow one (for example, the event's voters)."
              onQuote={(groupIds, message, portions) => quoteNomineeSmsFn({ data: { groupIds, message, portions } } as any) as Promise<SmsQuote>}
              onSend={(groupIds, message, portions) => sendNomineeSmsFn({ data: { groupIds, message, portions } } as any) as Promise<SmsQuote>}
              onSent={refresh}
            />
          </Reveal>
          <Reveal delay={160}><BroadcastList panel={PANEL} broadcasts={data.broadcasts as any} /></Reveal>
        </div>
        <Reveal delay={120} from="right">
          <CreditsPanel
            panel={PANEL}
            balance={data.balance}
            bundles={data.bundles}
            instructions={data.instructions}
            requests={data.requests as any}
            onRequest={async (bundleId, note) => { await requestNomineeSmsBundleFn({ data: { bundleId, note } } as any); await refresh(); }}
            onCancel={async (id) => { await cancelNomineeSmsRequestFn({ data: { id } } as any); await refresh(); }}
          />
        </Reveal>
      </div>
    </div>
  );
}
