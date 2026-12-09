import { Link } from '@tanstack/react-router'
import { Image as ImageIcon, Link2, ScanQrCode, User, Users } from 'lucide-react'
import { Dialog, DialogTrigger } from '#/components/ui/dialog'
import PayMode from '#/components/PayMode'
import NomineeBackdrop from '#/components/event/NomineeBackdrop'
import { VotingClosedButton } from '#/components/event/VotingClosedNotice'
import { modalPage, useModalPageState, type ModalNominee } from '#/lib/utils'

export type GridNominee = {
  id: string
  name: string
  tagline?: string | null
  imageUrl?: string | null
  flyerUrl?: string | null
  code: string
  categoryId: string
  categoryName: string
}

/**
 * The voter-facing nominee cards with their vote and profile modals. Used by
 * a category page (dinners) and by the event page itself (pageants and
 * reality shows, which have no categories).
 */
export default function NomineeGrid({
  nominees,
  event,
  emptyText = 'There are no nominees here at the moment.',
  backdrop = false,
  votingOpen = true,
}: {
  nominees: GridNominee[]
  event: { id: string; title: string; unitPrice: number | null; imageUrl?: string | null }
  emptyText?: string
  /** Show the flyer / event logo behind each (uncropped) photo; off = photo fills the frame. */
  backdrop?: boolean
  /** False when the organiser has closed voting: "Vote Now" becomes a greyed "Voting closed". */
  votingOpen?: boolean
}) {
  const modal = useModalPageState()

  const modalNominee = (contestant: GridNominee): ModalNominee => ({
    id: contestant.id,
    name: contestant.name,
    tagline: contestant.tagline ?? '',
    imageUrl: contestant.imageUrl ?? null,
    code: contestant.code,
    categoryId: contestant.categoryId,
    categoryName: contestant.categoryName,
    eventId: event.id,
    eventTitle: event.title,
    unitPrice: event.unitPrice,
  } as ModalNominee)
  const openVoteModal = (contestant: GridNominee) =>
    modalPage.setState(() => ({ size: 'lg', page: 'card', open: true, nominee: modalNominee(contestant) }))
  const openProfileModal = (contestant: GridNominee) =>
    modalPage.setState(() => ({ size: '2xl', page: 'profile', open: true, nominee: modalNominee(contestant) }))

  return (
    <Dialog
      open={modal.open}
      onOpenChange={(open) => {
        modalPage.setState((prev) => ({ ...prev, open, ...(!open ? { size: 'lg', page: 'card' } : {}) }))
      }}
    >
        {nominees.length === 0 ? (
          <section className="w-full max-w-7xl mx-auto px-4 sm:px-10 lg:px-12 pb-24 animate-in fade-in duration-500 delay-150 fill-mode-both">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              <div className="col-span-full flex flex-col items-center justify-center py-16 text-center">
                <div className="rounded-3xl bg-slate-600/10 p-8 flex flex-col items-center justify-center gap-4 animate-in fade-in zoom-in-95 duration-300">
                  <Users className="w-12 h-12 text-slate-400" />
                  <h3 className="text-xl font-bold text-white">No Nominees Yet</h3>
                  <p className="text-zinc-400 text-sm">
                    {emptyText}
                  </p>
                </div>
              </div>
            </div>
          </section>
        ) : (
          <section className="w-full max-w-7xl mx-auto px-4 sm:px-10 lg:px-12 pb-24 animate-in fade-in duration-500 delay-150 fill-mode-both">
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {nominees.map((contestant: any, index: number) => (
                <div
                  key={contestant.id}
                  style={{ animationDelay: `${Math.min(index, 8) * 60}ms`, animationDuration: "500ms" }}
                  className="rounded-3xl bg-slate-600/10 backdrop-blur-sm border border-slate-600/20 overflow-hidden hover:border-slate-600/40 transition-all duration-300 group shadow-lg relative animate-in fade-in slide-in-from-bottom-2 fill-mode-both"
                >
                  <div className="relative h-72 w-full overflow-hidden bg-slate-800/40">
                    {/* Background: the nominee's flyer, else the event logo, behind frosted glass; the photo sits on top, whole. */}
                    {backdrop && <NomineeBackdrop flyerUrl={contestant.flyerUrl} eventImageUrl={event.imageUrl} glass />}
                    {contestant.imageUrl ? (
                      <div className="relative w-full h-full">
                        <img
                          alt={contestant.name}
                          loading="lazy"
                          decoding="async"
                          className={`w-full h-full transition-opacity duration-300 opacity-100 ${backdrop && (contestant.flyerUrl || event.imageUrl) ? "object-contain" : "object-cover object-[center_20%]"}`}
                          src={contestant.imageUrl}
                        />
                      </div>
                    ) : (
                      <div className="relative w-full h-full flex items-center justify-center">
                        <User className={`w-16 h-16 ${backdrop ? "text-zinc-400" : "text-zinc-600"}`} />
                      </div>
                    )}
                    <div className="absolute inset-0 bg-linear-to-t from-black/40 to-transparent"></div>
                  </div>
                  <div className="p-6">
                    <div className="mb-4">
                      <div className="flex flex-wrap items-baseline gap-2 mb-2">
                        <h2 className="text-xl font-extrabold text-white group-hover:text-purple-400 transition-colors flex-1 min-w-0">
                          {contestant.name}
                        </h2>
                      </div>
                      {contestant.tagline && (
                        <p className="text-sm text-zinc-300 line-clamp-2">{contestant.tagline}</p>
                      )}
                    </div>
                    <div className="space-y-3 mb-6">
                      <div className="flex items-center gap-2 text-sm text-zinc-300">
                       <ScanQrCode className="w-4 h-4 text-purple-400" />
                        <span>Code: {contestant.code}</span>
                      </div>
                      <Link
                        className="flex items-center gap-2 text-sm text-purple-400 hover:text-purple-300 transition-colors"
                        to="/nominee/$nomineeId"
                        params={{ nomineeId: String(contestant.code) }}
                      >
                        <Link2 className="w-4 h-4" />
                        <span>View Profile</span>
                      </Link>
                    </div>
                    <div className="flex gap-3">
                      {votingOpen ? (
                        <DialogTrigger asChild>
                          <button
                            onClick={() => openVoteModal(contestant)}
                            className="flex-1 px-4 py-3 bg-[#E3F09B] hover:bg-[#c0ff14] text-[#131313] rounded-lg shadow-[5px_5px_10px_rgba(0,0,0,0.116)] transition-all duration-500 active:scale-[0.97] flex items-center justify-center gap-2 group text-sm font-bold"
                          >
                            Vote Now
                          </button>
                        </DialogTrigger>
                      ) : (
                        <VotingClosedButton className="flex-1" />
                      )}
                      <DialogTrigger asChild>
                        <button
                          onClick={() => openProfileModal(contestant)}
                          className="px-4 py-3 bg-slate-600/20 hover:bg-slate-600/30 text-white rounded-2xl transition-all duration-300 flex items-center justify-center gap-2 group text-sm font-medium border border-slate-600/30"
                        >
                          <ImageIcon className="w-4 h-4" />
                        </button>
                      </DialogTrigger>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}
      <PayMode />
    </Dialog>
  )
}
