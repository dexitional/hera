/**
 * The background of a nominee's image frame: their campaign flyer when they
 * have one, else the event's logo. Fills the frame behind the nominee photo,
 * dimmed so the photo stays the focus. Renders nothing without either image.
 */
export default function NomineeBackdrop({ flyerUrl, eventImageUrl }: { flyerUrl?: string | null; eventImageUrl?: string | null }) {
  const src = flyerUrl || eventImageUrl
  if (!src) return null
  return (
    <>
      <img src={src} alt="" aria-hidden loading="lazy" decoding="async" className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[#0a192a]/45" />
    </>
  )
}
