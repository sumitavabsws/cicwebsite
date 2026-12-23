import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, ExternalLink, Paperclip, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useSiteContent } from "../context/SiteContentContext";
import { openReference } from "../utils/references";
import ReferenceModal from "./ReferenceModal";
import BoldText from "./BoldText";
import RichText from "./RichText";

function CompactNoticeCard({ item, onViewMore }) {
  const descriptionRef = useRef(null);
  const [isTruncated, setIsTruncated] = useState(false);

  useLayoutEffect(() => {
    const description = descriptionRef.current;
    if (!description) return undefined;

    const updateTruncation = () => {
      setIsTruncated(description.scrollHeight > description.clientHeight + 1);
    };

    updateTruncation();

    const observer = new ResizeObserver(updateTruncation);
    observer.observe(description);
    return () => observer.disconnect();
  }, [item.description]);

  return (
    <article className="w-full border-b border-white/10 pb-4 text-left">
      <p className="text-sm text-blue-100/65">{item.date}</p>
      <p className="mt-1 font-semibold text-white">
        <BoldText>{item.title}</BoldText>
      </p>
      <p
        ref={descriptionRef}
        className="mt-2 line-clamp-3 whitespace-pre-wrap break-words text-sm leading-6 text-blue-100/80"
      >
        <RichText linkClassName="font-semibold text-cyan-200 underline underline-offset-2 transition hover:text-white">{item.description}</RichText>
      </p>
      {isTruncated ? (
        <button
          type="button"
          onClick={() => onViewMore(item)}
          className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-cyan-200 transition hover:text-white"
        >
          View More
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </article>
  );
}

function NoticeDetailModal({ notice, onClose, onOpenAttachment }) {
  useEffect(() => {
    if (!notice) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [notice, onClose]);

  if (!notice) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-slate-950/70 p-3 backdrop-blur-sm sm:p-6"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <article
        aria-labelledby="notice-detail-title"
        aria-modal="true"
        className="flex max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl sm:max-h-[calc(100dvh-3rem)]"
        role="dialog"
      >
        <header className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 sm:gap-4 sm:px-6 sm:py-5">
          <div className="min-w-0">
            <p className="text-sm font-medium text-cicBlue">{notice.date}</p>
            <h2
              id="notice-detail-title"
              className="mt-1 break-words text-lg font-bold leading-snug text-slate-900 sm:text-2xl"
            >
              <BoldText>{notice.title}</BoldText>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close notice"
          >
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="min-h-0 overscroll-contain overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <p className="whitespace-pre-wrap break-words text-sm leading-7 text-slate-700 sm:text-base">
            <RichText>{notice.description}</RichText>
          </p>

          {notice.attachment?.url || notice.reference?.url ? (
            <div className="mt-6 flex flex-wrap gap-3 border-t border-slate-200 pt-5">
              {notice.attachment?.url ? (
                <button
                  type="button"
                  onClick={() => onOpenAttachment(notice)}
                  className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 px-4 py-2 text-sm font-semibold text-cicBlue transition hover:border-cicBlue"
                >
                  <Paperclip className="h-4 w-4" />
                  {notice.attachment.label ?? "View attached PDF"}
                </button>
              ) : null}
              {notice.reference?.url ? (
                <button
                  type="button"
                  onClick={() =>
                    window.open(
                      notice.reference.url,
                      "_blank",
                      "noopener,noreferrer",
                    )
                  }
                  className="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-cicBlue transition hover:bg-blue-50"
                >
                  <ExternalLink className="h-4 w-4" />
                  {notice.reference.label ?? "Open reference"}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </article>
    </div>,
    document.body,
  );
}

function UpdatesPanel({ compact = false, title, description }) {
  const { notices, events } = useSiteContent();
  const [tab, setTab] = useState("notices");
  const [activeReference, setActiveReference] = useState(null);
  const [activeNotice, setActiveNotice] = useState(null);
  const tabs = [
    { id: "notices", label: "Notice Board", items: notices },
    // { id: "events", label: "Events", items: events },
  ];

  const activeTab = tabs.find((item) => item.id === tab) ?? tabs[0];
  const visibleItems = compact ? activeTab.items.slice(0, 4) : activeTab.items;

  return (
    <>
      <section className={compact ? "" : "space-y-6"}>
        {title ? (
          <div className="space-y-2">
            <h1 className="text-3xl font-bold text-slate-900">{title}</h1>
            {description ? (
              <p className="text-slate-600">{description}</p>
            ) : null}
          </div>
        ) : null}

        <div
          className={
            compact
              ? "flex h-[690px] flex-col border-t border-white/15 bg-transparent"
              : "overflow-hidden rounded-2xl border bg-white shadow-sm"
          }
        >
          <div
            className={`flex ${compact ? "border-b border-white/15" : "border-b"}`}
          >
            {tabs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex-1 py-4 font-semibold ${
                  compact
                    ? tab === item.id
                      ? "border-b-2 border-cyan-200 text-white"
                      : "text-blue-100/60"
                    : tab === item.id
                      ? "border-t-4 border-cicBlue text-cicBlue"
                      : "text-gray-500"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div
            className={
              compact
                ? "min-h-0 flex-1 space-y-4 overflow-y-auto p-5"
                : "space-y-4 p-6"
            }
          >
            {compact
              ? visibleItems.map((item, index) => (
                  <CompactNoticeCard
                    key={item.id ?? index}
                    item={item}
                    onViewMore={setActiveNotice}
                  />
                ))
              : visibleItems.map((item, index) => (
                  <article
                    key={item.id ?? index}
                    className="w-full rounded-xl border p-5 text-left transition hover:border-cicBlue hover:shadow-md"
                  >
                    <p className="text-sm text-gray-500">{item.date}</p>
                    <p className="mt-1 font-semibold text-slate-900">
                      <BoldText>{item.title}</BoldText>
                    </p>
                    <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-gray-600">
                      <RichText>{item.description}</RichText>
                    </p>
                    {item.attachment?.url || item.reference?.url ? (
                      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
                        {item.attachment?.url ? (
                          <button
                            type="button"
                            onClick={() =>
                              openReference(
                                item.attachment,
                                setActiveReference,
                                item.title,
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-cicBlue transition hover:border-cicBlue"
                          >
                            <Paperclip className="h-3.5 w-3.5" />
                            {item.attachment.label ?? "View attached PDF"}
                          </button>
                        ) : null}
                        {item.reference?.url ? (
                          <button
                            type="button"
                            onClick={() =>
                              window.open(
                                item.reference.url,
                                "_blank",
                                "noopener,noreferrer",
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-cicBlue transition hover:bg-blue-50"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            {item.reference.label ?? "Open reference"}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </article>
                ))}

            {!activeTab.items.length ? (
              <div
                className={`p-5 text-sm ${compact ? "border border-dashed border-white/20 text-blue-100/70" : "rounded-xl border border-dashed border-slate-300 bg-slate-50 text-slate-500"}`}
              >
                No updates published yet.
              </div>
            ) : null}
          </div>

          {compact ? (
            <div className="border-t border-white/15 px-4 pb-6 pt-5 text-center">
              <Link
                to="/notices"
                className="inline-flex items-center gap-2 rounded-full border border-cyan-200/40 px-5 py-2 text-sm font-semibold text-cyan-100 transition hover:border-cyan-100 hover:bg-white/10 hover:text-white"
              >
                View All
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          ) : null}
        </div>
      </section>

      <NoticeDetailModal
        notice={activeNotice}
        onClose={() => setActiveNotice(null)}
        onOpenAttachment={(notice) =>
          openReference(notice.attachment, setActiveReference, notice.title)
        }
      />

      <ReferenceModal
        isOpen={Boolean(activeReference)}
        title={activeReference?.title ?? activeReference?.label ?? "Reference"}
        url={activeReference?.url}
        onClose={() => setActiveReference(null)}
      />
    </>
  );
}

export default UpdatesPanel;
