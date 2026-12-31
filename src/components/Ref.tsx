/** The code of a requirement, above its text. */
export default function Ref({ code }: { code?: string }) { return code ? <span className='block break-all text-[11px] font-semibold leading-4 tracking-wide tabular-nums text-brand'>{code}</span> : null; }
