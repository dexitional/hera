/**
 * The background of a nominee's image frame: their campaign flyer when they
 * have one, else the event's logo. Fills the frame behind the nominee photo,
 * dimmed so the photo stays the focus. Renders nothing without either image.
 */
export default function NomineeBackdrop({ flyerUrl, eventImageUrl, glass = false }: {
  flyerUrl?: string | null
  eventImageUrl?: string | null
  /**
   * Frosted glass: the image shows through translucent, behind a light
   * backdrop-filter pane, so it frames the nominee photo without competing.
   */
  glass?: boolean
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
        className={`pointer-events-none absolute inset-0 h-full w-full object-cover ${glass ? "opacity-70" : ""}`}
      />
      {glass ? (
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[#0a192a]/30 backdrop-blur-sm backdrop-saturate-150 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.12)]" />
      ) : (
        <div aria-hidden className="pointer-events-none absolute inset-0 bg-[#0a192a]/45" />
      )}
    </>
  )
}
