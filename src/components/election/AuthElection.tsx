import { generateTokenCode } from '#/lib/utils';
import { useAuthStore } from '#/lib/voterStore';
import { electionPhase, shortDuration, SUSPENDED_MESSAGE, windowProgress, type ElectionPhase } from '#/lib/election-phase';
import { useNow } from '#/lib/use-now';
import { fetchGoogleProfileFromServer, verifyVoterFn, verifyVoterOtpFn } from '#/server/tenant-elections';
import { useGoogleLogin } from '@react-oauth/google';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, CalendarClock, Eye, EyeOff, FileSignature, KeyRound,
  LoaderCircle, Lock, MessageSquareText, Phone, TimerReset, User, Users2, Vote,
} from 'lucide-react';
import moment from 'moment';
import { useState } from 'react';

type Mode = 'credential' | 'otp' | 'google';

const PHASE_LOOK: Record<ElectionPhase, { label: string; chip: string; dot: string }> = {
  live: { label: 'Voting is open', chip: 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30', dot: 'bg-emerald-400' },
  upcoming: { label: 'Opens soon', chip: 'bg-amber-500/15 text-amber-300 ring-amber-400/30', dot: 'bg-amber-400' },
  waiting: { label: 'Waiting to open', chip: 'bg-sky-500/15 text-sky-300 ring-sky-400/30', dot: 'bg-sky-400' },
  suspended: { label: 'Voting suspended', chip: 'bg-rose-500/15 text-rose-300 ring-rose-400/30', dot: 'bg-rose-400' },
  closed: { label: 'Voting has closed', chip: 'bg-slate-500/20 text-slate-300 ring-slate-400/30', dot: 'bg-slate-400' },
};

export default function AuthElection({ data }: any) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const now = useNow();

  const raw = (data?.authMode || 'credential').toLowerCase();
  const mode: Mode = raw === 'google' ? 'google' : raw === 'otp' || raw === 'aotp' ? 'otp' : 'credential';
  const userLabel: string = data?.placeholder?.username || 'Username';
  const passLabel: string = data?.placeholder?.password || 'Password';

  // Ballots are open only when the organiser has started the election AND the
  // clock is inside its voting window (same rule as the /elections listing).
  const phase = electionPhase(data, now);
  const look = PHASE_LOOK[phase];
  const isElectionUnavailable = phase !== 'live';
  const start = data?.startAt ? new Date(data.startAt) : null;
  const end = data?.endAt ? new Date(data.endAt) : null;
  const progress = windowProgress(data, now);
  const showRegister = mode !== 'google' && data?.showFeed && !['staged', 'ended'].includes(data?.status);

  const [form, setForm] = useState({ username: '', password: '', phone: '', otp: '' });
  const [showPassword, setShowPassword] = useState(false);
  // OTP elections: set once the code has been sent (holds the masked phone).
  // Kept in component state, not the persisted store, so a reload starts over
  // with the username field instead of a code screen that can't succeed.
  const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const set = (name: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => {
    setForm((f) => ({ ...f, [name]: e.target.value }));
    if (msg) setMsg(null);
  };

  const fail = (message: string) => {
    setLoading(false);
    setMsg(message);
  };

  /** Shared by every sign-in method: checks the voter record, then opens the ballot. */
  const finishSignIn = (dt: any, otpStep = false) => {
    if (!dt) return fail(otpStep ? 'That code is not right. Check the SMS and try again.' : 'We could not sign you in. Check your details and try again.');
    const user: any = {
      id: dt?.voters?.id,
      username: dt?.voters?.username,
      name: dt?.voters?.name,
      phoneNumber: dt?.voters?.phoneNumber,
      email: dt?.voters?.email,
      electionId: dt?.voters?.electionId,
      hasVoted: dt?.voters?.hasVoted,
      electionTitle: dt?.elections?.title,
      electionStatus: dt?.elections?.status,
      electionStart: dt?.elections?.startAt,
      electionEnd: dt?.elections?.endAt,
      electionActive: dt?.elections?.isActive,
      electionAutoStart: dt?.elections?.autoStop,
      electionImageUrl: dt?.elections?.imageUrl,
    };
    if (user.electionId != data.id) return fail('You are not on the voters register for this election.');
    if (user.hasVoted) return fail('A ballot has already been cast with these details.');
    const signInPhase = electionPhase({ status: user.electionStatus, startAt: user.electionStart, endAt: user.electionEnd, isActive: user.electionActive }, new Date());
    if (signInPhase === 'suspended') return fail(SUSPENDED_MESSAGE);
    if (signInPhase !== 'live') {
      return fail('Voting is not open for this election right now.');
    }
    useAuthStore.getState().login(user, generateTokenCode());
    useAuthStore.getState().clearOtp();
    navigate({ to: `/vote/cast` });
    queryClient.invalidateQueries({ queryKey: ['voter-page'] });
  };

  const onRequestError = (error: any) => {
    console.error(error?.message);
    fail(error?.message || 'Something went wrong. Please try again.');
  };

  const loginMutation = useMutation({
    mutationFn: verifyVoterFn,
    onSuccess: (resp: any) => {
      // OTP elections: step 1 only sends the code; the voter record arrives
      // from verifyVoterOtpFn once the code has been checked.
      if (resp?.otpRequired) {
        setCodeSentTo(resp?.maskPhone || 'your registered phone');
        setLoading(false);
        return;
      }
      if (!resp?.data && resp?.message) return fail(resp.message);
      finishSignIn(resp?.data);
    },
    onError: onRequestError,
  });

  const verifyMutation = useMutation({
    mutationFn: verifyVoterOtpFn,
    onSuccess: (resp: any) => {
      if (!resp?.data && resp?.message) return fail(resp.message);
      finishSignIn(resp?.data, true);
    },
    onError: onRequestError,
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || isElectionUnavailable) return;
    setLoading(true);
    setMsg(null);
    if (codeSentTo) {
      verifyMutation.mutate({ data: { otp: form.otp.trim(), electionId: data.id, username: form.username } } as any);
      return;
    }
    loginMutation.mutate({
      data: {
        username: form.username,
        ...(mode === 'credential' ? { password: form.password } : {}),
        ...(mode === 'otp' ? { phone: form.phone } : {}),
        electionId: data.id,
        authMode: data?.authMode || 'credential',
        otp: '',
      },
    } as any);
  };

  const googleLogin = useGoogleLogin({
    onSuccess: async (tokenResponse) => {
      const accessToken = tokenResponse?.access_token;
      if (!accessToken) return fail('Google sign-in did not complete. Please try again.');
      try {
        const resp: any = await fetchGoogleProfileFromServer({ data: { accessToken, electionId: data.id } } as any);
        if (!resp?.data && resp?.message) return fail(resp.message);
        finishSignIn(resp?.data);
      } catch (err: any) {
        onRequestError(err);
      }
    },
    onError: (error: any) => fail(error?.error_description || error?.message || 'Google sign-in failed. Please try again.'),
    // Popup closed or blocked: don't leave the button spinning.
    onNonOAuthError: () => setLoading(false),
  });

  const countdown =
    phase === 'live' && end ? `Closes in ${shortDuration(end.getTime() - now.getTime())} · ${moment.utc(end).format('HH:mm [GMT]')}`
    : phase === 'upcoming' && start ? `Opens in ${shortDuration(start.getTime() - now.getTime())} · ${moment.utc(start).format('HH:mm [GMT]')}`
    : phase === 'waiting' ? 'Waiting for the organiser to open voting'
    : phase === 'suspended' ? 'Voting is on hold'
    : phase === 'closed' && end ? `Closed ${moment.utc(end).format('D MMM YYYY, HH:mm [GMT]')}`
    : null;

  const unavailableNote =
    phase === 'upcoming' && start ? `Voting opens ${moment.utc(start).format('dddd D MMM [at] HH:mm [GMT]')}. Come back then to sign in.`
    : phase === 'waiting' ? 'The voting window has started, but the organiser has not opened the election yet. Please check back shortly.'
    : phase === 'suspended' ? SUSPENDED_MESSAGE
    : phase === 'closed' ? 'Election has closed. Thanks to everyone who voted.'
    : null;

  const methodText = {
    credential: `Sign in with the ${userLabel.toLowerCase()} and ${passLabel.toLowerCase()} sent to you.`,
    otp: codeSentTo ? `Enter the code sent by SMS to ${codeSentTo}.` : `Enter your ${userLabel.toLowerCase()} and registered phone number. We'll text you a code.`,
    google: 'Continue with the Google account registered for this election.',
  }[mode];

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0a192a] text-white antialiased">
      {/* Backdrop */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-32 h-[28rem] w-[28rem] rounded-full bg-purple-600/25 blur-3xl" />
        <div className="absolute top-1/3 -right-40 h-[26rem] w-[26rem] rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="absolute inset-0 opacity-30 [background-image:radial-gradient(rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
      </div>

      <div className="relative mx-auto grid w-full max-w-5xl grid-cols-[minmax(0,1fr)] content-center px-4 py-8 sm:px-8 sm:py-14 min-[64rem]:min-h-[calc(100vh-12rem)]">
       <div className="animate-in fade-in slide-in-from-bottom-3 duration-500">
        {/* One card: election details beside the form (stacked on small
            screens, form first). Rotating gradient border from the original
            login card: a gradient bar spins behind it, showing through the 2px gap. */}
        <div className="relative overflow-hidden rounded-[1.75rem] bg-white/10 p-[2px] shadow-2xl shadow-black/40">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 m-auto h-[250%] w-[35%] bg-[linear-gradient(180deg,var(--color-purple-400),var(--color-orange-400))] animate-[rotBGimg_6s_linear_infinite] motion-reduce:animate-none"
          />
          <div className="relative grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-[calc(1.75rem-2px)] bg-[#0c1d33] min-[64rem]:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        {/* Election details */}
        <section className="bg-linear-to-br from-purple-600/15 via-transparent to-emerald-500/[0.06] p-6 [border-top:1px_solid_rgba(255,255,255,0.08)] min-[40rem]:p-8 min-[64rem]:p-10 min-[64rem]:[border-top:0] min-[64rem]:[border-right:1px_solid_rgba(255,255,255,0.08)]">
          {/* Hidden on phones and tablets: the form above already names the election. */}
          <div className="[display:flex] gap-4 text-center [flex-direction:column] [align-items:center] min-[64rem]:gap-5 max-[64rem]:[display:none]">
            <div className="relative shrink-0">
              <div aria-hidden className="absolute -inset-1 rounded-[1.6rem] bg-linear-to-br from-purple-500/60 via-purple-500/10 to-emerald-400/40 blur-sm" />
              {data?.imageUrl ? (
                <img
                  src={data.imageUrl}
                  alt=""
                  className="relative size-[4rem] rounded-3xl bg-white object-contain p-1.5 min-[40rem]:size-[5rem] min-[64rem]:size-[6rem]"
                />
              ) : (
                <div className="relative flex size-[4rem] items-center justify-center rounded-3xl bg-purple-600 text-2xl font-bold min-[40rem]:size-[5rem] min-[64rem]:size-[6rem] min-[64rem]:text-4xl">
                  {data?.title?.charAt(0)?.toUpperCase()}
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-purple-300">{data?.tag?.replaceAll('-', ' ')}</p>
              <h1 style={{ fontFamily: "'Fraunces', serif" }} className="mt-1.5 text-[1.25rem] font-medium leading-snug tracking-tight text-balance min-[40rem]:text-[1.5rem] min-[64rem]:text-[1.375rem]">
                {data?.title}
              </h1>
            </div>
          </div>

          <div className="[margin-top:1.25rem] flex flex-wrap items-center gap-2 [justify-content:space-between] max-[64rem]:[margin-top:0]">
            <span className={`inline-flex items-center gap-[0.375rem] whitespace-nowrap rounded-full px-[0.5rem] py-[0.25rem] text-[0.6875rem] font-semibold ring-1 min-[40rem]:gap-[0.5rem] min-[40rem]:px-[0.75rem] min-[40rem]:py-[0.375rem] min-[40rem]:text-[0.75rem] ${look.chip}`}>
              <span className="relative flex size-[0.375rem] min-[40rem]:size-[0.5rem]">
                {phase === 'live' && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-70 ${look.dot}`} />}
                <span className={`relative inline-flex size-[0.375rem] rounded-full min-[40rem]:size-[0.5rem] ${look.dot}`} />
              </span>
              {look.label}
            </span>
            {countdown && (
              <span className="inline-flex items-center gap-[0.3125rem] whitespace-nowrap rounded-full bg-white/5 px-[0.5rem] py-[0.25rem] text-[0.6875rem] font-medium text-white/75 ring-1 ring-white/10 min-[40rem]:gap-[0.375rem] min-[40rem]:px-[0.75rem] min-[40rem]:py-[0.375rem] min-[40rem]:text-[0.75rem]" suppressHydrationWarning>
                <TimerReset className="size-[0.75rem] min-[40rem]:size-[0.875rem]" /> {countdown}
              </span>
            )}
          </div>

          {/* Voting window */}
          {(start || end) && (
            <div className="mt-6 rounded-2xl bg-black/20 p-4 ring-1 ring-white/10">
              <div className="flex items-center justify-between gap-4 text-xs">
                <div>
                  <p className="font-semibold uppercase tracking-[0.14em] text-white/40">Opens</p>
                  <p className="mt-0.5 whitespace-nowrap text-sm font-semibold">{start ? moment.utc(start).format('D MMM YYYY') : 'Any time'}</p>
                  {start && <p className="text-purple-300">{moment.utc(start).format('HH:mm [GMT]')}</p>}
                </div>
                <CalendarClock className="h-5 w-5 shrink-0 text-purple-300" />
                <div className="text-right">
                  <p className="font-semibold uppercase tracking-[0.14em] text-white/40">Closes</p>
                  <p className="mt-0.5 whitespace-nowrap text-sm font-semibold">{end ? moment.utc(end).format('D MMM YYYY') : 'No end set'}</p>
                  {end && <p className="text-purple-300">{moment.utc(end).format('HH:mm [GMT]')}</p>}
                </div>
              </div>
              {progress !== null && (
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
                  <div
                    className={`h-full rounded-full ${phase === 'live' ? 'bg-linear-to-r from-purple-500 to-emerald-400' : 'bg-white/25'}`}
                    style={{ width: `${Math.max(progress * 100, phase === 'upcoming' ? 0 : 2)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Trust points */}
          <ul className="mt-6 flex flex-wrap gap-x-[0.75rem] gap-y-2 text-[0.6875rem] text-white/55 [justify-content:space-between] min-[40rem]:gap-x-[1.25rem] min-[40rem]:text-[0.75rem]">
            <li className="inline-flex items-center gap-[0.3125rem] whitespace-nowrap min-[40rem]:gap-[0.375rem]"><EyeOff className="size-[0.8125rem] text-purple-300 min-[40rem]:size-[1rem]" /> Choices kept secret</li>
            <li className="inline-flex items-center gap-[0.3125rem] whitespace-nowrap min-[40rem]:gap-[0.375rem]"><FileSignature className="size-[0.8125rem] text-purple-300 min-[40rem]:size-[1rem]" /> Digitally signed ballots</li>
          </ul>
        </section>

        {/* Sign-in form (first on phones and tablets) */}
        <section className="p-6 min-[40rem]:p-8 min-[64rem]:p-10 max-[64rem]:[order:-1]">
            <div>
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  {/* Election name on small screens, where the details sit below the form. */}
                  <p className="mb-3 [display:flex] items-center gap-2.5 min-[64rem]:[display:none]">
                    {data?.imageUrl && <img src={data.imageUrl} alt="" className="size-[2rem] shrink-0 rounded-lg bg-white object-contain p-0.5" />}
                    <span className="truncate text-xs font-semibold uppercase tracking-[0.14em] text-purple-300">{data?.title}</span>
                  </p>
                  <h2 className="text-[1.5rem] font-bold leading-tight tracking-tight min-[64rem]:text-[1.25rem]">{codeSentTo ? 'Enter your code' : 'Voter sign-in'}</h2>
                  <p className="mt-1.5 text-[0.9375rem] leading-relaxed text-white/60 min-[64rem]:text-[0.875rem]">{methodText}</p>
                </div>
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-purple-500/15 text-purple-300 ring-1 ring-purple-400/20">
                  {mode === 'google' ? <Vote className="h-5 w-5" /> : codeSentTo ? <MessageSquareText className="h-5 w-5" /> : <Lock className="h-5 w-5" />}
                </span>
              </div>

              {mode === 'otp' && (
                <ol className="mt-5 grid grid-cols-2 gap-2 text-[11px] font-semibold uppercase tracking-wider" aria-label="Sign-in steps">
                  <li className={`rounded-full px-3 py-1.5 text-center ring-1 ${codeSentTo ? 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/25' : 'bg-purple-500/15 text-purple-200 ring-purple-400/30'}`}>
                    1 · Your details
                  </li>
                  <li className={`rounded-full px-3 py-1.5 text-center ring-1 ${codeSentTo ? 'bg-purple-500/15 text-purple-200 ring-purple-400/30' : 'bg-white/[0.03] text-white/35 ring-white/10'}`} aria-current={codeSentTo ? 'step' : undefined}>
                    2 · SMS code
                  </li>
                </ol>
              )}

              {unavailableNote && (
                <div className="mt-5 flex gap-3 rounded-2xl bg-amber-500/10 p-3.5 text-sm leading-relaxed text-amber-100/90 ring-1 ring-amber-400/25">
                  <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <span>{unavailableNote}</span>
                </div>
              )}

              {mode === 'google' ? (
                <button
                  type="button"
                  disabled={loading || isElectionUnavailable}
                  onClick={() => { setMsg(null); setLoading(true); googleLogin(); }}
                  className="mt-6 flex w-full items-center justify-center gap-3 rounded-2xl bg-white px-4 py-3.5 text-sm font-semibold text-zinc-900 shadow-lg transition-all hover:bg-zinc-100 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {loading ? <LoaderCircle className="h-5 w-5 animate-spin" /> : <GoogleMark />}
                  {loading ? 'Connecting to Google…' : 'Continue with Google'}
                </button>
              ) : (
                <form onSubmit={handleSubmit} className="mt-6 space-y-4" noValidate={false}>
                  {!codeSentTo ? (
                    <>
                      <Field id="voter-username" label={userLabel} icon={User}>
                        <input
                          id="voter-username"
                          type="text"
                          required
                          autoComplete="username"
                          autoCapitalize="none"
                          spellCheck={false}
                          value={form.username}
                          onChange={set('username')}
                          disabled={isElectionUnavailable}
                          placeholder={`Your ${userLabel.toLowerCase()}`}
                          className={INPUT}
                        />
                      </Field>

                      {mode === 'credential' && (
                        <Field id="voter-password" label={passLabel} icon={KeyRound}>
                          <input
                            id="voter-password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            autoComplete="current-password"
                            value={form.password}
                            onChange={set('password')}
                            disabled={isElectionUnavailable}
                            placeholder={`Your ${passLabel.toLowerCase()}`}
                            className={`${INPUT} pr-12`}
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            aria-label={showPassword ? `Hide ${passLabel.toLowerCase()}` : `Show ${passLabel.toLowerCase()}`}
                            className="absolute inset-y-0 right-0 flex w-12 items-center justify-center text-white/40 hover:text-white/80"
                          >
                            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                          </button>
                        </Field>
                      )}

                      {mode === 'otp' && (
                        <Field id="voter-phone" label="Registered phone number" icon={Phone}>
                          <input
                            id="voter-phone"
                            type="tel"
                            inputMode="tel"
                            required
                            autoComplete="tel"
                            value={form.phone}
                            onChange={set('phone')}
                            disabled={isElectionUnavailable}
                            placeholder="e.g. 024 123 4567"
                            className={INPUT}
                          />
                        </Field>
                      )}
                    </>
                  ) : (
                    <Field id="voter-code" label="Code from SMS" icon={MessageSquareText}>
                      <input
                        id="voter-code"
                        type="text"
                        required
                        autoFocus
                        autoComplete="one-time-code"
                        autoCapitalize="characters"
                        spellCheck={false}
                        value={form.otp}
                        onChange={set('otp')}
                        placeholder="Enter your code"
                        className={`${INPUT} font-mono text-[1rem]! tracking-[0.3em] uppercase placeholder:tracking-normal placeholder:normal-case`}
                      />
                    </Field>
                  )}

                  <button
                    type="submit"
                    disabled={loading || isElectionUnavailable}
                    className="group flex w-full items-center justify-center gap-2 rounded-2xl bg-[#E3F09B] px-5 py-3.5 text-[0.9375rem] font-bold min-[64rem]:text-[0.875rem] text-[#131313] shadow-[0_10px_30px_-10px_rgba(227,240,155,0.6)] transition-all hover:bg-[#c0ff14] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
                  >
                    {loading ? (
                      <>
                        <LoaderCircle className="h-4 w-4 animate-spin" /> {codeSentTo ? 'Checking code…' : mode === 'otp' ? 'Sending code…' : 'Signing in…'}
                      </>
                    ) : (
                      <>
                        {codeSentTo ? 'Verify and vote' : mode === 'otp' ? 'Send my code' : 'Sign in to vote'}
                        <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                      </>
                    )}
                  </button>

                  {codeSentTo && (
                    <button
                      type="button"
                      onClick={() => { setCodeSentTo(null); setForm((f) => ({ ...f, otp: '' })); setMsg(null); }}
                      className="mx-auto flex items-center gap-1.5 text-xs font-medium text-white/50 hover:text-white"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" /> Use different details
                    </button>
                  )}
                </form>
              )}

              {msg && (
                <div role="alert" className="mt-4 flex gap-2.5 rounded-2xl bg-rose-500/10 p-3.5 text-sm text-rose-100 ring-1 ring-rose-400/25 animate-in fade-in slide-in-from-top-1 duration-200">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <span>{msg}</span>
                </div>
              )}

              <div className="mt-6 grid gap-2 border-t border-white/10 pt-5">
                <Link
                  to="/vote/instruction/$electionTag"
                  params={{ electionTag: data?.tag }}
                  className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-white/70 ring-1 ring-white/5 transition-colors hover:bg-white/[0.04] hover:text-white"
                >
                  <BookOpen className="h-4 w-4 text-purple-300" />
                  <span className="flex-1">How to vote: step-by-step guide</span>
                  <ArrowRight className="h-3.5 w-3.5 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
                </Link>
                {showRegister && (
                  <Link
                    to="/vote/register/$electionTag"
                    params={{ electionTag: data?.tag }}
                    className="group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm text-white/70 ring-1 ring-white/5 transition-colors hover:bg-white/[0.04] hover:text-white"
                  >
                    <Users2 className="h-4 w-4 text-purple-300" />
                    <span className="flex-1">Forgot your {userLabel.toLowerCase()}? Check the voters register</span>
                    <ArrowRight className="h-3.5 w-3.5 opacity-40 transition-transform group-hover:translate-x-0.5 group-hover:opacity-100" />
                  </Link>
                )}
              </div>
            </div>
        </section>
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-white/40">
          <Lock className="mr-1 inline h-3.5 w-3.5 -translate-y-px" /> Secure voting by Heravote. Never share your details.
        </p>
       </div>
      </div>
    </div>
  );
}

const INPUT =
  'block w-full rounded-2xl border border-white/10 bg-white/[0.05] py-3.5 pl-11 pr-4 text-[1rem] text-white min-[64rem]:text-[0.875rem] placeholder:text-white/30 transition-colors focus:border-purple-400/70 focus:bg-white/[0.07] focus:outline-none focus:ring-4 focus:ring-purple-500/15 disabled:cursor-not-allowed disabled:opacity-50';

function Field({ id, label, icon: Icon, children }: { id: string; label: string; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={id} className="mb-1.5 block text-[0.8125rem] font-semibold text-white/65 min-[64rem]:text-[0.75rem]">{label}</label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
        {children}
      </div>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden>
      <path fill="#4285F4" d="M23.5 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.09 3.57-5.17 3.57-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.29a12 12 0 0 0 0 10.8l4-3.1z" />
      <path fill="#EA4335" d="M12 4.75c1.76 0 3.34.6 4.58 1.79l3.43-3.43A11.5 11.5 0 0 0 12 0 12 12 0 0 0 1.29 6.6l4 3.1C6.23 6.86 8.88 4.75 12 4.75z" />
    </svg>
  );
}
