/** Marks a booking made on a development or preview site, whose payments are not real money. */
export function TestBookingBadge({ isTest }: { isTest: boolean }) {
  if (!isTest) return null;
  return (
    <span className="ml-2 inline-block rounded-full border border-orange-300/40 bg-orange-500/10 px-2 py-0.5 align-middle text-[10px] font-semibold uppercase text-orange-300">
      Test
    </span>
  );
}
