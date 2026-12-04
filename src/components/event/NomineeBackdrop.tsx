/**
 * The background of a nominee's image frame: their campaign flyer when they
 * have one, else the event's logo. Fills the frame behind the nominee photo,
 * dimmed so the photo stays the focus. Renders nothing without either image.
 */
export default function NomineeBackdrop({ flyerUrl, eventImageUrl, blurred = false }: {
  flyerUrl?: string | null
  eventImageUrl?: string | null
  /** Soft-focus the background so it frames the nominee photo instead of competing with it. */
  blurred?: boolean
}) {
  const src = flyerUrl || eventImageUrl
  if (!src) return null
  return (
    <>
      <img
        src={src}
        alt=""
        aria-hidden
        loading="lazy"
        decoding="async"
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${blurred ? "scale-125 blur-2xl saturate-150" : ""}`}
      />
      <div aria-hidden className={`pointer-events-none absolute inset-0 ${blurred ? "bg-gradient-to-b from-[#0a192a]/20 via-[#0a192a]/35 to-[#0a192a]/60" : "bg-[#0a192a]/45"}`} />
    </>
  )
}
