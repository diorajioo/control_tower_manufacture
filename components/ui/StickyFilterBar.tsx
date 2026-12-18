// Keeps a page's filter card pinned under the Header while <main> scrolls (user request 2026-12-18:
// filter without scrolling back up). Used on Lead Time and Output.
// Looks like a second Header row (white band, hairline below, full width), not a floating card — content
// scrolling under it is hidden (user feedback 2026-12-18: a gap / card edge over the charts looked broken).
// Assumes the parent <main> has px-5 py-4: -mx-5 / -mt-4 make the band full-bleed and flush with the Header;
// -top-4 because a sticky element stops at the scroll container's padding edge (16px), not at its top.

export function StickyFilterBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky -top-4 z-30 -mx-5 -mt-4 px-5 pt-2 pb-2.5 bg-white border-b border-gray-100 shadow-[0_1px_0_rgba(0,0,0,0.03)]">
      {children}
    </div>
  );
}
