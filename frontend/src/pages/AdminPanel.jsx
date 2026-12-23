import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCcw,
  Search,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAdminAuth } from "../context/AdminAuthContext";
import { useSiteContent } from "../context/SiteContentContext";
import { serviceIconOptions } from "../data/services";
import { apiRequest, uploadFile } from "../lib/api";
import SoftwareManager from "../components/SoftwareManager";
import DescriptionFormatToolbar from "../components/DescriptionFormatToolbar";

const MAX_TEAM_PHOTO_SIZE_BYTES = Number(
  import.meta.env.VITE_MAX_TEAM_PHOTO_SIZE_BYTES ?? 200 * 1024,
);

function createId(prefix = "entry") {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function slugify(value = "") {
  return value
    .toString()
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function formatJson(value) {
  return JSON.stringify(value ?? [], null, 2);
}

function createEmptyUpdateDraft(type = "pdf") {
  return {
    id: "",
    title: "",
    date: "",
    description: "",
    reference: {
      type,
      url: "",
      label: "",
    },
    attachment: {
      type: "pdf",
      url: "",
      label: "View attached PDF",
    },
  };
}

function formatNoticeDateFromIso(value) {
  const [year, month, day] = value.split("-");
  return year && month && day ? `${day}-${month}-${year}` : "";
}

function formatNoticeDateToIso(value) {
  const match = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value.trim());
  if (!match) return "";

  const [, day, month, year] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00`);
  return date.getFullYear() === Number(year) &&
    date.getMonth() + 1 === Number(month) &&
    date.getDate() === Number(day)
    ? `${year}-${month}-${day}`
    : "";
}

const tenderMonthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function parseTenderDateTime(value = "") {
  const match =
    /^(\d{1,2}) ([A-Za-z]{3}) (\d{4}) (\d{1,2}):(\d{2}) (AM|PM)$/i.exec(
      value.trim(),
    );
  if (!match) return { date: "", time: "" };

  const [, dayText, monthText, year, hourText, minute, periodText] = match;
  const monthIndex = tenderMonthNames.findIndex(
    (month) => month.toLowerCase() === monthText.toLowerCase(),
  );
  const day = Number(dayText);
  let hour = Number(hourText);
  const period = periodText.toUpperCase();

  if (
    monthIndex < 0 ||
    day < 1 ||
    day > new Date(Number(year), monthIndex + 1, 0).getDate() ||
    hour < 1 ||
    hour > 12 ||
    Number(minute) > 59
  ) {
    return { date: "", time: "" };
  }

  if (period === "AM" && hour === 12) hour = 0;
  if (period === "PM" && hour !== 12) hour += 12;

  return {
    date: `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    time: `${String(hour).padStart(2, "0")}:${minute}`,
  };
}

function formatTenderDateTime(dateValue, timeValue) {
  if (!dateValue || !timeValue) return "";

  const [year, monthText, dayText] = dateValue.split("-");
  const [hourText, minute] = timeValue.split(":");
  const monthIndex = Number(monthText) - 1;
  const hour = Number(hourText);

  if (!year || !tenderMonthNames[monthIndex] || Number.isNaN(hour) || !minute) {
    return "";
  }

  const period = hour >= 12 ? "PM" : "AM";
  const twelveHour = hour % 12 || 12;
  return `${Number(dayText)} ${tenderMonthNames[monthIndex]} ${year} ${String(twelveHour).padStart(2, "0")}:${minute} ${period}`;
}

function formatTenderTime12(timeValue) {
  if (!timeValue) return "";

  const [hourText, minute] = timeValue.split(":");
  const hour = Number(hourText);
  if (Number.isNaN(hour) || !minute) return "";

  return `${String(hour % 12 || 12).padStart(2, "0")}:${minute} ${hour >= 12 ? "PM" : "AM"}`;
}

function parseTenderTime12(value) {
  const match = /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i.exec(value.trim());
  if (!match) return "";

  const [, hourText, minute, periodText] = match;
  let hour = Number(hourText);
  if (hour < 1 || hour > 12 || Number(minute) > 59) return "";

  const period = periodText.toUpperCase();
  if (period === "AM" && hour === 12) hour = 0;
  if (period === "PM" && hour !== 12) hour += 12;
  return `${String(hour).padStart(2, "0")}:${minute}`;
}

const tenderTimeSuggestions = Array.from({ length: 48 }, (_, index) => {
  const hour = Math.floor(index / 2);
  const minute = index % 2 === 0 ? "00" : "30";
  return formatTenderTime12(`${String(hour).padStart(2, "0")}:${minute}`);
});

function TenderDateTimeField({ id, label, value, onChange }) {
  const timeInputRef = useRef(null);
  const calendarRef = useRef(null);
  const parsedValue = parseTenderDateTime(value);
  const initialMonth = parsedValue.date
    ? new Date(`${parsedValue.date}T00:00:00`)
    : new Date();
  const [timeText, setTimeText] = useState(() =>
    formatTenderTime12(parsedValue.time),
  );
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [visibleMonth, setVisibleMonth] = useState(
    () => new Date(initialMonth.getFullYear(), initialMonth.getMonth(), 1),
  );

  useEffect(() => {
    if (document.activeElement !== timeInputRef.current) {
      setTimeText(formatTenderTime12(parsedValue.time));
    }
  }, [parsedValue.time]);

  useEffect(() => {
    if (!isCalendarOpen) return undefined;

    const closeCalendar = (event) => {
      if (!calendarRef.current?.contains(event.target)) {
        setIsCalendarOpen(false);
      }
    };
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setIsCalendarOpen(false);
    };

    document.addEventListener("mousedown", closeCalendar);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("mousedown", closeCalendar);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isCalendarOpen]);

  const handleDateChange = (date) => {
    if (!date) {
      setTimeText("");
      onChange("");
      return;
    }

    const time = parsedValue.time || "12:00";
    setTimeText(formatTenderTime12(time));
    onChange(formatTenderDateTime(date, time));
    setIsCalendarOpen(false);
    window.requestAnimationFrame(() => timeInputRef.current?.focus());
  };

  const firstWeekday = visibleMonth.getDay();
  const daysInMonth = new Date(
    visibleMonth.getFullYear(),
    visibleMonth.getMonth() + 1,
    0,
  ).getDate();
  const calendarDays = [
    ...Array.from({ length: firstWeekday }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  const today = new Date();

  const openCalendar = () => {
    if (parsedValue.date) {
      const selectedDate = new Date(`${parsedValue.date}T00:00:00`);
      setVisibleMonth(
        new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1),
      );
    }
    setIsCalendarOpen((currentValue) => !currentValue);
  };

  return (
    <fieldset
      className={`grid gap-3 rounded-2xl border border-slate-200 p-3 ${isCalendarOpen ? "relative z-20" : ""}`}
    >
      <legend className="px-1 text-sm font-semibold text-slate-700">
        {label}
      </legend>

      <div
        ref={calendarRef}
        className="relative grid gap-1.5 text-xs font-medium text-slate-600"
      >
        <span>Select date</span>
        <button
          id={`${id}-date`}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isCalendarOpen}
          onClick={openCalendar}
          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-slate-300 px-3 py-2.5 text-left text-sm font-normal text-slate-700 outline-none transition hover:border-cicBlue focus:border-cicBlue"
        >
          <span>{parsedValue.date || "Select from calendar"}</span>
          <CalendarDays className="h-4 w-4 shrink-0 text-cicBlue" />
        </button>

        {isCalendarOpen ? (
          <div
            role="dialog"
            aria-label={`${label} calendar`}
            className="absolute left-0 top-[calc(100%+0.4rem)] z-30 w-[min(18rem,calc(100vw-3rem))] rounded-2xl border border-slate-200 bg-white p-3 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() =>
                  setVisibleMonth(
                    (month) =>
                      new Date(month.getFullYear(), month.getMonth() - 1, 1),
                  )
                }
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="text-sm font-semibold text-slate-900">
                {tenderMonthNames[visibleMonth.getMonth()]}{" "}
                {visibleMonth.getFullYear()}
              </span>
              <button
                type="button"
                aria-label="Next month"
                onClick={() =>
                  setVisibleMonth(
                    (month) =>
                      new Date(month.getFullYear(), month.getMonth() + 1, 1),
                  )
                }
                className="flex h-9 w-9 items-center justify-center rounded-full text-slate-600 hover:bg-slate-100"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-2 grid grid-cols-7 text-center text-[11px] font-semibold text-slate-400">
              {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((day) => (
                <span key={day} className="py-1.5">
                  {day}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {calendarDays.map((day, index) => {
                if (!day) return <span key={`empty-${index}`} />;

                const date = `${visibleMonth.getFullYear()}-${String(visibleMonth.getMonth() + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                const isSelected = date === parsedValue.date;
                const isToday =
                  day === today.getDate() &&
                  visibleMonth.getMonth() === today.getMonth() &&
                  visibleMonth.getFullYear() === today.getFullYear();

                return (
                  <button
                    key={date}
                    type="button"
                    onClick={() => handleDateChange(date)}
                    className={`aspect-square rounded-lg text-xs font-medium transition ${isSelected ? "bg-cicBlue text-white" : isToday ? "bg-blue-50 text-cicBlue ring-1 ring-blue-200" : "text-slate-700 hover:bg-slate-100"}`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {parsedValue.date ? (
        <label className="grid gap-1.5 text-xs font-medium text-slate-600">
          Select or enter time
          <input
            ref={timeInputRef}
            id={`${id}-time`}
            type="text"
            inputMode="text"
            list={`${id}-time-suggestions`}
            value={timeText}
            placeholder="02:00 PM"
            onChange={(event) => {
              const nextTimeText = event.target.value.toUpperCase();
              const parsedTime = parseTenderTime12(nextTimeText);
              setTimeText(nextTimeText);
              if (parsedTime) {
                onChange(formatTenderDateTime(parsedValue.date, parsedTime));
              }
            }}
            onBlur={() => setTimeText(formatTenderTime12(parsedValue.time))}
            aria-describedby={`${id}-time-help`}
            className="min-w-0 rounded-xl border border-slate-300 px-3 py-2.5 text-sm outline-none transition focus:border-cicBlue"
          />
          <datalist id={`${id}-time-suggestions`}>
            {tenderTimeSuggestions.map((time) => (
              <option key={time} value={time} />
            ))}
          </datalist>
          <span
            id={`${id}-time-help`}
            className={`text-xs font-normal ${timeText && !parseTenderTime12(timeText) ? "text-red-600" : "text-slate-500"}`}
          >
            {timeText && !parseTenderTime12(timeText)
              ? "Enter time as hh:mm AM or hh:mm PM."
              : "Use 12-hour time, for example 02:00 PM."}
          </span>
        </label>
      ) : null}

      <p className="min-h-5 text-xs font-normal text-slate-500">
        {value || "Format: 12 Aug 2026 02:00 PM"}
      </p>
    </fieldset>
  );
}

function createServiceDraft() {
  return {
    id: "",
    slug: "",
    title: "",
    description: "",
    linkLabel: "Explore service",
    cardLink: "",
    iconKey: serviceIconOptions[0],
    eyebrow: "CIC Service",
    summary: "",
    detailsJson: "[]",
    instructionsJson: "[]",
    documentsJson: "[]",
    importantNotesText: "",
    contact: {
      name: "",
      role: "",
      email: "",
      phone: "",
      note: "",
    },
  };
}

function createEmptyTeamDraft() {
  return {
    id: "",
    name: "",
    role: "",
    phone: "",
    email: "",
    photo: "",
    category: "current",
    formerDate: "",
    showContact: true,
  };
}

function createEmptyTenderDraft() {
  return {
    id: "",
    title: "",
    refNo: "",
    startDate: "",
    endDate: "",
    bidOpeningDate: "",
    corrigendumDetails: "",
    pdfUrl: "",
    pdfFileName: "",
    pdfLabel: "View Tender PDF",
    pdfFile: null,
    corrigenda: [],
    newCorrigenda: [],
    fileInputKey: createId("tender-files"),
  };
}

function createServiceDraftFromService(service) {
  return {
    id: service.id,
    slug: service.slug,
    title: service.title,
    description: service.description,
    linkLabel: service.linkLabel,
    cardLink: service.cardLink ?? "",
    iconKey: service.iconKey,
    eyebrow: service.eyebrow,
    summary: service.summary,
    detailsJson: formatJson(service.details),
    instructionsJson: formatJson(service.instructions),
    documentsJson: formatJson(service.documents),
    importantNotesText: service.importantNotes.join("\n"),
    contact: {
      name: service.contact.name,
      role: service.contact.role,
      email: service.contact.email,
      phone: service.contact.phone,
      note: service.contact.note,
    },
  };
}

function createTeamDraftFromItem(team) {
  return {
    id: team.id,
    name: team.name,
    role: team.role,
    phone: team.phone,
    email: team.email,
    photo: team.photo ?? "",
    category: team.category ?? "current",
    formerDate: team.formerDate ?? "",
    showContact: team.showContact !== false,
  };
}

function createTenderDraftFromItem(tender) {
  const corrigenda = Array.isArray(tender.corrigenda)
    ? tender.corrigenda
    : tender.corrigendumUrl
      ? [
          {
            id: `corrigendum-${getFileNameFromUrl(tender.corrigendumUrl) || "1"}`,
            url: tender.corrigendumUrl,
            fileName:
              tender.corrigendumFileName ??
              getFileNameFromUrl(tender.corrigendumUrl),
            label: tender.corrigendumLabel ?? "View Corrigendum 1",
          },
        ]
      : [];

  return {
    id: tender.id ?? "",
    title: tender.title ?? "",
    refNo: tender.refNo ?? "",
    startDate: tender.startDate ?? "",
    endDate: tender.endDate ?? "",
    bidOpeningDate: tender.bidOpeningDate ?? "",
    corrigendumDetails: tender.corrigendumDetails ?? "",
    pdfUrl: tender.pdfUrl ?? "",
    pdfFileName: tender.pdfFileName ?? getFileNameFromUrl(tender.pdfUrl),
    pdfLabel: tender.pdfLabel ?? "View Tender PDF",
    pdfFile: null,
    corrigenda: corrigenda.map((item, index) => ({
      id: item.id ?? `corrigendum-${index + 1}`,
      url: item.url ?? "",
      fileName: item.fileName ?? getFileNameFromUrl(item.url),
      label: item.label ?? `View Corrigendum ${index + 1}`,
    })),
    newCorrigenda: [],
    fileInputKey: createId("tender-files"),
  };
}

function getFileNameFromUrl(url = "") {
  if (!url) return "";

  try {
    return decodeURIComponent(url.split("?")[0].split("/").pop() || "");
  } catch {
    return url.split("?")[0].split("/").pop() || "";
  }
}

function getNextCorrigendumNumber(...collections) {
  const labels = collections.flat().map((item) => item.label ?? "");
  const usedNumbers = labels
    .map((label) => label.match(/(\d+)\s*$/)?.[1])
    .filter(Boolean)
    .map(Number);
  return Math.max(labels.length, ...usedNumbers, 0) + 1;
}

function createUpdateDraftFromItem(item) {
  return {
    id: item.id,
    title: item.title,
    date: item.date,
    description: item.description,
    reference: {
      type: item.reference?.type ?? "pdf",
      url: item.reference?.url ?? "",
      label: item.reference?.label ?? "",
    },
    attachment: {
      type: "pdf",
      url: item.attachment?.url ?? "",
      label:
        !item.attachment?.label || item.attachment.label === "Open reference"
          ? "View attached PDF"
          : item.attachment.label,
    },
  };
}

function parseJsonField(value, label) {
  try {
    const parsedValue = JSON.parse(value || "[]");

    if (!Array.isArray(parsedValue)) {
      throw new Error(`${label} must be an array.`);
    }

    return parsedValue;
  } catch {
    throw new Error(`${label} must be valid JSON array content.`);
  }
}

function AdminShell({ title, description, children }) {
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="mb-6 space-y-2">
        <h2 className="text-2xl font-bold text-slate-900">{title}</h2>
        {description ? (
          <p className="text-sm leading-6 text-slate-600">{description}</p>
        ) : null}
      </div>

      {children}
    </section>
  );
}

function ContentList({
  title,
  description,
  items,
  getMeta,
  onCreate,
  onEdit,
  onDelete,
  searchValue,
  onSearchChange,
  searchPlaceholder = "Search directory",
  scrollable = false,
  matchSiblingHeight = false,
  emptyMessage = "No items yet.",
}) {
  return (
    <div
      className={
        matchSiblingHeight
          ? "flex h-[36rem] min-h-0 min-w-0 flex-col overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 p-5 xl:h-auto xl:[contain:size]"
          : scrollable
            ? "flex min-h-0 flex-col rounded-3xl border border-slate-200 bg-slate-50 p-5 xl:h-[calc(100vh-12rem)]"
            : "rounded-3xl border border-slate-200 bg-slate-50 p-5"
      }
    >
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <h3 className="text-lg font-semibold text-slate-900">{title}</h3>
          {description ? (
            <p className="mt-1 text-sm text-slate-600">{description}</p>
          ) : null}
        </div>

        <button
          type="button"
          onClick={onCreate}
          className="inline-flex items-center gap-2 rounded-xl bg-cicBlue px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-900"
        >
          <Plus className="h-4 w-4" />
          New
        </button>
      </div>

      {onSearchChange ? (
        <label className="relative mb-4 block">
          <span className="sr-only">{searchPlaceholder}</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={searchValue}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={searchPlaceholder}
            className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pl-10 pr-3 text-sm outline-none transition placeholder:text-slate-400 focus:border-cicBlue focus:ring-4 focus:ring-blue-100"
          />
        </label>
      ) : null}

      <div
        className={
          scrollable
            ? "min-h-0 flex-1 space-y-3 overflow-y-auto pr-2"
            : "space-y-3"
        }
      >
        {items.length ? (
          items.map((item) => {
            const meta = getMeta(item);

            return (
              <article
                key={item.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h4 className="font-semibold text-slate-900">
                      {meta.title}
                    </h4>
                    {meta.subtitle ? (
                      <p className="mt-1 text-sm text-slate-500">
                        {meta.subtitle}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onEdit(item)}
                      className="rounded-lg border border-slate-200 p-2 text-slate-600 transition hover:border-cicBlue hover:text-cicBlue"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>

                    <button
                      type="button"
                      onClick={() => onDelete(item)}
                      className="rounded-lg border border-red-200 p-2 text-red-600 transition hover:bg-red-50"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {meta.body ? (
                  <p className="mt-3 text-sm leading-6 text-slate-600">
                    {meta.body}
                  </p>
                ) : null}
              </article>
            );
          })
        ) : (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
            {emptyMessage}
          </div>
        )}
      </div>
    </div>
  );
}

function NoticeEventManager({
  label,
  items,
  setItems,
  draft,
  setDraft,
  setMessage,
  adminToken,
}) {
  const [uploading, setUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const descriptionRef = useRef(null);
  const isNotice = label === "Notice";
  const visibleItems = useMemo(() => {
    if (!isNotice) return items;
    const terms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      const text = [item.title, item.date, item.description]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return terms.every((term) => text.includes(term));
    });
  }, [items, isNotice, searchQuery]);

  const handleNoticePdfUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) return;
    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setMessage({ type: "error", text: "Please upload a valid PDF file." });
      return;
    }

    setUploading(true);
    setMessage(null);
    try {
      const uploadedFile = await uploadFile(
        "/uploads/notice-pdf",
        file,
        adminToken,
      );
      setDraft((currentDraft) => ({
        ...currentDraft,
        attachment: {
          ...currentDraft.attachment,
          type: "pdf",
          url: uploadedFile.url,
          label: "View attached PDF",
        },
      }));
      setMessage({
        type: "success",
        text: "Notice PDF uploaded. Complete the notice details and publish it.",
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();

    if (
      !draft.title.trim() ||
      !draft.date.trim() ||
      (label !== "Notice" && !draft.reference.url.trim())
    ) {
      setMessage({
        type: "error",
        text:
          label === "Notice"
            ? "Notice requires a title and date."
            : `${label} requires a title, date, and reference URL.`,
      });
      return;
    }

    if (label === "Notice" && !formatNoticeDateToIso(draft.date)) {
      setMessage({
        type: "error",
        text: "Notice date must be a valid date in dd-mm-yyyy format.",
      });
      return;
    }

    const nextEntry = {
      id: draft.id || createId(label.toLowerCase()),
      title: draft.title.trim(),
      date: draft.date.trim(),
      description: draft.description.trim(),
      reference: {
        type: draft.reference.type === "html" ? "html" : "pdf",
        url: draft.reference.url.trim(),
        label: draft.reference.label.trim() || "Open reference",
      },
      attachment: {
        type: "pdf",
        url: draft.attachment.url.trim(),
        label: draft.attachment.label.trim() || "View attached PDF",
      },
    };

    try {
      await setItems((previousItems) => {
        const existingIndex = previousItems.findIndex(
          (item) => item.id === nextEntry.id,
        );

        if (existingIndex >= 0) {
          const nextItems = [...previousItems];
          nextItems[existingIndex] = nextEntry;
          return nextItems;
        }

        return [nextEntry, ...previousItems];
      });

      setDraft(createEmptyUpdateDraft());
      setMessage({
        type: "success",
        text: `${label} saved successfully.`,
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    }
  };

  const handleEdit = (item) => {
    setDraft(createUpdateDraftFromItem(item));
    setMessage(null);
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete "${item.title}"?`)) {
      return;
    }

    try {
      await setItems((previousItems) =>
        previousItems.filter((entry) => entry.id !== item.id),
      );
      setDraft((currentDraft) =>
        currentDraft.id === item.id ? createEmptyUpdateDraft() : currentDraft,
      );
      setMessage({
        type: "success",
        text: `${label} deleted.`,
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.2fr]">
      <ContentList
        title={`${label} Entries`}
        description={`Edit existing ${label.toLowerCase()} items or publish a new one.`}
        items={visibleItems}
        searchValue={searchQuery}
        onSearchChange={isNotice ? setSearchQuery : undefined}
        searchPlaceholder="Search notices by title, date or description"
        scrollable={isNotice}
        matchSiblingHeight={isNotice}
        emptyMessage={
          isNotice && searchQuery.trim()
            ? "No notices match your search."
            : "No items yet."
        }
        getMeta={(item) => ({
          title: item.title,
          subtitle: item.date,
          body: item.description,
        })}
        onCreate={() => {
          setDraft(createEmptyUpdateDraft());
          setMessage(null);
        }}
        onEdit={handleEdit}
        onDelete={handleDelete}
      />

      <form
        onSubmit={handleSave}
        className={`grid gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm ${isNotice ? "self-start" : ""}`}
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-900">
            {draft.id ? `Update ${label}` : `Publish ${label}`}
          </h3>

          {draft.id ? (
            <button
              type="button"
              onClick={() => setDraft(createEmptyUpdateDraft())}
              className="text-sm font-semibold text-cicBlue"
            >
              Clear form
            </button>
          ) : null}
        </div>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Title
          <input
            value={draft.title}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                title: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <div className="grid gap-2 text-sm font-medium text-slate-700">
          <label htmlFor={`update-${label.toLowerCase()}-date`}>Date</label>
          {label === "Notice" ? (
            <div className="flex gap-2">
              <input
                id={`update-${label.toLowerCase()}-date`}
                type="text"
                inputMode="numeric"
                value={draft.date}
                placeholder="dd-mm-yyyy"
                maxLength={10}
                onChange={(event) =>
                  setDraft((currentDraft) => ({
                    ...currentDraft,
                    date: event.target.value.replace(/[^\d-]/g, ""),
                  }))
                }
                className="min-w-0 flex-1 rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
                aria-label="Notice date in dd-mm-yyyy format"
              />
              <label className="relative inline-flex cursor-pointer items-center justify-center rounded-xl border border-slate-300 bg-white px-4 text-cicBlue transition hover:border-cicBlue hover:bg-blue-50">
                <CalendarDays className="h-5 w-5" />
                <span className="sr-only">
                  Select notice date from calendar
                </span>
                <input
                  type="date"
                  onClick={(event) => {
                    const input = event.currentTarget;
                    if (typeof input.showPicker === "function") {
                      try {
                        input.showPicker();
                      } catch {
                        input.focus();
                      }
                    }
                  }}
                  value={formatNoticeDateToIso(draft.date)}
                  onChange={(event) =>
                    setDraft((currentDraft) => ({
                      ...currentDraft,
                      date: formatNoticeDateFromIso(event.target.value),
                    }))
                  }
                  className="absolute inset-0 cursor-pointer opacity-0"
                  aria-label="Select notice date from calendar"
                />
              </label>
            </div>
          ) : (
            <input
              id={`update-${label.toLowerCase()}-date`}
              value={draft.date}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  date: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          )}
          {label === "Notice" ? (
            <span className="text-xs font-normal text-slate-500">
              Type the date as dd-mm-yyyy or select it from the calendar.
            </span>
          ) : null}
        </div>

        <div className="grid gap-2 text-sm font-medium text-slate-700">
          <label htmlFor={`update-${label.toLowerCase()}-description`}>
            Description
          </label>
          <textarea
            id={`update-${label.toLowerCase()}-description`}
            ref={descriptionRef}
            rows="4"
            value={draft.description}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                description: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
          {isNotice ? (
            <DescriptionFormatToolbar
              textareaRef={descriptionRef}
              value={draft.description}
              onChange={(description) =>
                setDraft((currentDraft) => ({ ...currentDraft, description }))
              }
            />
          ) : null}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Reference type
            <select
              value={draft.reference.type}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  reference: {
                    ...currentDraft.reference,
                    type: event.target.value,
                  },
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            >
              <option value="pdf">PDF</option>
              <option value="html">HTML</option>
            </select>
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Reference label
            <input
              value={draft.reference.label}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  reference: {
                    ...currentDraft.reference,
                    label: event.target.value,
                  },
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
        </div>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Reference URL {label === "Notice" ? "(optional)" : ""}
          <input
            value={draft.reference.url}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                reference: {
                  ...currentDraft.reference,
                  url: event.target.value,
                },
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        {label === "Notice" ? (
          <div className="grid gap-2 text-sm font-medium text-slate-700">
            <label htmlFor="notice-pdf-upload">PDF attachment (optional)</label>
            <input
              id="notice-pdf-upload"
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleNoticePdfUpload}
              disabled={uploading}
              className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-sm file:mr-4 file:rounded-lg file:border-0 file:bg-cicBlue file:px-4 file:py-2 file:font-semibold file:text-white hover:border-cicBlue disabled:cursor-wait disabled:opacity-60"
            />
            <div className="flex items-center justify-between gap-3 text-xs font-normal text-slate-500">
              <span>
                {uploading
                  ? "Uploading PDF..."
                  : draft.attachment.url
                    ? `Current attachment: ${draft.attachment.url.split("/").pop()}`
                    : "PDF files up to 25 MB are supported."}
              </span>
              {draft.attachment.url ? (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((currentDraft) => ({
                      ...currentDraft,
                      attachment: {
                        ...currentDraft.attachment,
                        url: "",
                      },
                    }))
                  }
                  className="font-semibold text-red-600 hover:text-red-700"
                >
                  Remove attachment
                </button>
              ) : null}
            </div>
          </div>
        ) : null}

        <button
          type="submit"
          disabled={uploading}
          className="inline-flex items-center justify-center rounded-xl bg-cicBlue px-5 py-3 font-semibold text-white transition hover:bg-blue-900 disabled:cursor-wait disabled:opacity-60"
        >
          {draft.id ? "Update entry" : "Publish entry"}
        </button>
      </form>
    </div>
  );
}

function ServiceManager({
  services,
  setServices,
  draft,
  setDraft,
  setMessage,
}) {
  const handleSave = async (event) => {
    event.preventDefault();

    const title = draft.title.trim();
    const slug = slugify(draft.slug || title);

    if (!title || !slug) {
      setMessage({
        type: "error",
        text: "Service title and slug are required.",
      });
      return;
    }

    let details;
    let instructions;
    let documents;

    try {
      details = parseJsonField(draft.detailsJson, "Details");
      instructions = parseJsonField(draft.instructionsJson, "Instructions");
      documents = parseJsonField(draft.documentsJson, "Documents");
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
      return;
    }

    const nextService = {
      id: draft.id || createId("service"),
      slug,
      title,
      description: draft.description.trim(),
      linkLabel: draft.linkLabel.trim() || "Explore service",
      cardLink: draft.cardLink?.trim() ?? "",
      iconKey: draft.iconKey,
      eyebrow: draft.eyebrow.trim() || "CIC Service",
      summary: draft.summary.trim(),
      details,
      instructions,
      documents,
      importantNotes: draft.importantNotesText
        .split(/\r?\n/)
        .map((note) => note.trim())
        .filter(Boolean),
      contact: {
        name: draft.contact.name.trim(),
        role: draft.contact.role.trim(),
        email: draft.contact.email.trim(),
        phone: draft.contact.phone.trim(),
        note: draft.contact.note.trim(),
      },
    };

    const duplicateSlug = services.find(
      (service) =>
        service.slug === nextService.slug && service.id !== nextService.id,
    );

    if (duplicateSlug) {
      setMessage({
        type: "error",
        text: "Another service already uses that slug.",
      });
      return;
    }

    try {
      await setServices((previousServices) => {
        const existingIndex = previousServices.findIndex(
          (service) => service.id === nextService.id,
        );

        if (existingIndex >= 0) {
          const nextServices = [...previousServices];
          nextServices[existingIndex] = nextService;
          return nextServices;
        }

        return [...previousServices, nextService];
      });

      setDraft(createServiceDraft());
      setMessage({
        type: "success",
        text: "Service saved successfully.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    }
  };

  const handleDelete = async (service) => {
    if (!window.confirm(`Delete the "${service.title}" service?`)) {
      return;
    }

    try {
      await setServices((previousServices) =>
        previousServices.filter((entry) => entry.id !== service.id),
      );
      setDraft((currentDraft) =>
        currentDraft.id === service.id ? createServiceDraft() : currentDraft,
      );
      setMessage({
        type: "success",
        text: "Service deleted.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.25fr]">
      <ContentList
        title="Services"
        description="Manage existing services or create a brand new one."
        items={services}
        getMeta={(service) => ({
          title: service.title,
          subtitle: `/services/${service.slug}`,
          body: service.description,
        })}
        onCreate={() => {
          setDraft(createServiceDraft());
          setMessage(null);
        }}
        onEdit={(service) => {
          setDraft(createServiceDraftFromService(service));
          setMessage(null);
        }}
        onDelete={handleDelete}
      />

      <form
        onSubmit={handleSave}
        className="grid gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-900">
            {draft.id ? "Update Service" : "Add Service"}
          </h3>

          {draft.id ? (
            <button
              type="button"
              onClick={() => setDraft(createServiceDraft())}
              className="text-sm font-semibold text-cicBlue"
            >
              Clear form
            </button>
          ) : null}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Title
            <input
              value={draft.title}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  title: event.target.value,
                  slug: currentDraft.id
                    ? currentDraft.slug
                    : slugify(event.target.value),
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Slug
            <input
              value={draft.slug}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  slug: slugify(event.target.value),
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="grid gap-2 text-sm font-medium text-slate-700 md:col-span-2">
            Short description
            <input
              value={draft.description}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  description: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Icon
            <select
              value={draft.iconKey}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  iconKey: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            >
              {serviceIconOptions.map((iconKey) => (
                <option key={iconKey} value={iconKey}>
                  {iconKey}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Eyebrow
            <input
              value={draft.eyebrow}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  eyebrow: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Card link label
            <input
              value={draft.linkLabel}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  linkLabel: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
        </div>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Summary
          <textarea
            rows="4"
            value={draft.summary}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                summary: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Details JSON
          <textarea
            rows="8"
            value={draft.detailsJson}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                detailsJson: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 font-mono text-sm outline-none transition focus:border-cicBlue"
          />
        </label>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Instructions JSON
          <textarea
            rows="8"
            value={draft.instructionsJson}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                instructionsJson: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 font-mono text-sm outline-none transition focus:border-cicBlue"
          />
        </label>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Documents JSON
          <textarea
            rows="8"
            value={draft.documentsJson}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                documentsJson: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 font-mono text-sm outline-none transition focus:border-cicBlue"
          />
        </label>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Important notes
          <textarea
            rows="5"
            value={draft.importantNotesText}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                importantNotesText: event.target.value,
              }))
            }
            placeholder="One note per line"
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Contact name
            <input
              value={draft.contact.name}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  contact: {
                    ...currentDraft.contact,
                    name: event.target.value,
                  },
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Contact role
            <input
              value={draft.contact.role}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  contact: {
                    ...currentDraft.contact,
                    role: event.target.value,
                  },
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Contact email
            <input
              value={draft.contact.email}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  contact: {
                    ...currentDraft.contact,
                    email: event.target.value,
                  },
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Contact phone
            <input
              value={draft.contact.phone}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  contact: {
                    ...currentDraft.contact,
                    phone: event.target.value,
                  },
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
        </div>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Contact note
          <textarea
            rows="4"
            value={draft.contact.note}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                contact: {
                  ...currentDraft.contact,
                  note: event.target.value,
                },
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <button
          type="submit"
          className="inline-flex items-center justify-center rounded-xl bg-cicBlue px-5 py-3 font-semibold text-white transition hover:bg-blue-900"
        >
          {draft.id ? "Update service" : "Add service"}
        </button>
      </form>
    </div>
  );
}

function TeamManager({
  teams,
  setTeams,
  draft,
  setDraft,
  setMessage,
  adminToken,
}) {
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [teamSearch, setTeamSearch] = useState("");
  const normalizedTeamSearch = teamSearch.trim().toLowerCase();
  const visibleTeams = normalizedTeamSearch
    ? teams.filter((teamMember) =>
        [
          teamMember.name,
          teamMember.role,
          teamMember.phone,
          teamMember.email,
          teamMember.category,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(normalizedTeamSearch),
      )
    : teams;
  const handlePhotoChange = async (event) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (!file.type.startsWith("image/")) {
      setMessage({
        type: "error",
        text: "Please upload a valid image file for the team photo.",
      });
      event.target.value = "";
      return;
    }

    if (file.size > MAX_TEAM_PHOTO_SIZE_BYTES) {
      setMessage({
        type: "error",
        text: `Team photo must be ${MAX_TEAM_PHOTO_SIZE_BYTES / 1024} KB or smaller.`,
      });
      event.target.value = "";
      return;
    }

    try {
      setUploading(true);
      const response = await uploadFile(
        "/uploads/team-photo",
        file,
        adminToken,
      );
      setDraft((currentDraft) => ({
        ...currentDraft,
        photo: response.url,
      }));
      setMessage(null);
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  };

  const handleSave = async (event) => {
    event.preventDefault();

    if (!draft.name.trim() || !draft.role.trim()) {
      setMessage({
        type: "error",
        text: "Team member name and role are required.",
      });
      return;
    }

    const nextTeamMember = {
      id: draft.id || createId("team"),
      name: draft.name.trim(),
      role: draft.role.trim(),
      phone: draft.phone.trim(),
      email: draft.email.trim(),
      photo: draft.photo ?? "",
      category: draft.category,
      formerDate: draft.category === "former" ? draft.formerDate : "",
      showContact: draft.showContact,
    };

    try {
      setSaving(true);
      await setTeams((previousTeams) => {
        const existingIndex = previousTeams.findIndex(
          (teamMember) => teamMember.id === nextTeamMember.id,
        );

        if (existingIndex >= 0) {
          const nextTeams = [...previousTeams];
          nextTeams[existingIndex] = nextTeamMember;
          return nextTeams;
        }

        return [...previousTeams, nextTeamMember];
      });

      setDraft(createEmptyTeamDraft());
      setMessage({
        type: "success",
        text: "Team member saved successfully.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (teamMember) => {
    if (!window.confirm(`Delete "${teamMember.name}" from the team list?`)) {
      return;
    }

    try {
      await setTeams((previousTeams) =>
        previousTeams.filter((entry) => entry.id !== teamMember.id),
      );
      setDraft((currentDraft) =>
        currentDraft.id === teamMember.id
          ? createEmptyTeamDraft()
          : currentDraft,
      );
      setMessage({
        type: "success",
        text: "Team member deleted.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.05fr]">
      <ContentList
        title="Team directory"
        description="Add people, update their details, or move them between the public directory groups."
        items={visibleTeams}
        searchValue={teamSearch}
        onSearchChange={setTeamSearch}
        searchPlaceholder="Search name, role, contact, or status"
        scrollable
        getMeta={(teamMember) => ({
          title: teamMember.name,
          subtitle: `${teamMember.role} · ${
            teamMember.category === "former"
              ? "Former employee"
              : teamMember.category === "helpdesk"
                ? "Helpdesk team"
                : "Current team"
          }`,
          body: [
            teamMember.showContact ? teamMember.phone : "",
            teamMember.showContact ? teamMember.email : "",
          ]
            .filter(Boolean)
            .join(" | "),
        })}
        onCreate={() => {
          setDraft(createEmptyTeamDraft());
          setMessage(null);
        }}
        onEdit={(teamMember) => {
          setDraft(createTeamDraftFromItem(teamMember));
          setMessage(null);
        }}
        onDelete={handleDelete}
      />

      <form
        onSubmit={handleSave}
        className="grid h-fit self-start content-start gap-6 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm xl:sticky xl:top-6"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-900">
            {draft.id ? "Update Team Member" : "Add Team Member"}
          </h3>

          <button
            type="button"
            onClick={() => setDraft(createEmptyTeamDraft())}
            className="text-sm font-semibold text-cicBlue"
          >
            Clear form
          </button>
        </div>

        <p className="-mt-3 text-sm leading-6 text-slate-600">
          A member remains in the same record when moved to another directory
          group.
        </p>

        <fieldset className="grid gap-4 rounded-2xl border border-slate-200 p-4">
          <legend className="px-2 text-sm font-bold text-slate-900">
            Profile
          </legend>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Name
            <input
              required
              autoComplete="name"
              value={draft.name}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  name: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Role
            <input
              required
              value={draft.role}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  role: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
        </fieldset>

        <fieldset className="grid gap-4 rounded-2xl border border-slate-200 p-4">
          <legend className="px-2 text-sm font-bold text-slate-900">
            Directory placement
          </legend>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Directory status
            <select
              value={draft.category}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  category: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            >
              <option value="current">Current team member</option>
              <option value="former">Former employee</option>
              <option value="helpdesk">Helpdesk team</option>
            </select>
          </label>

          {draft.category === "former" ? (
            <label className="grid gap-2 text-sm font-medium text-slate-700">
              Date relieved
              <input
                type="date"
                value={draft.formerDate}
                onChange={(event) =>
                  setDraft((currentDraft) => ({
                    ...currentDraft,
                    formerDate: event.target.value,
                  }))
                }
                className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
              />
            </label>
          ) : null}
        </fieldset>

        <fieldset className="grid gap-4 rounded-2xl border border-slate-200 p-4">
          <legend className="px-2 text-sm font-bold text-slate-900">
            Public contact details
          </legend>
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Phone
            <input
              type="tel"
              autoComplete="tel"
              value={draft.phone}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  phone: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            Email
            <input
              type="email"
              autoComplete="email"
              value={draft.email}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  email: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>
          <label className="flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={draft.showContact}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  showContact: event.target.checked,
                }))
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-cicBlue focus:ring-cicBlue"
            />
            <span>
              <span className="block font-semibold">
                Show contact details publicly
              </span>
              Hide the phone number and email address while retaining them in
              the directory record.
            </span>
          </label>
        </fieldset>

        <fieldset className="grid gap-3 rounded-2xl border border-slate-200 p-4 text-sm font-medium text-slate-700">
          <legend className="px-2 text-sm font-bold text-slate-900">
            Photo
          </legend>

          {draft.photo ? (
            <img
              src={draft.photo}
              alt={draft.name || "Team member preview"}
              className="h-28 w-28 rounded-2xl border border-slate-200 object-cover shadow-sm"
            />
          ) : (
            <div className="flex h-28 w-28 items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 text-xs text-slate-500">
              No photo
            </div>
          )}

          <input
            type="file"
            accept="image/*"
            disabled={uploading}
            onChange={handlePhotoChange}
            className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition file:mr-3 file:rounded-lg file:border-0 file:bg-blue-100 file:px-3 file:py-2 file:font-semibold file:text-cicBlue hover:file:bg-blue-200 focus:border-cicBlue"
          />

          <p className="text-xs leading-5 text-slate-500">
            Upload JPG, PNG, or WebP. Maximum file size:{" "}
            {MAX_TEAM_PHOTO_SIZE_BYTES / 1024} KB.
          </p>

          {uploading ? (
            <p className="text-sm text-cicBlue">Uploading photo…</p>
          ) : null}

          {draft.photo ? (
            <button
              type="button"
              onClick={() =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  photo: "",
                }))
              }
              className="w-fit text-sm font-semibold text-cicBlue"
            >
              Remove photo
            </button>
          ) : null}
        </fieldset>

        <button
          type="submit"
          disabled={saving || uploading}
          className="inline-flex items-center justify-center rounded-xl bg-cicBlue px-5 py-3 font-semibold text-white transition hover:bg-blue-900"
        >
          {saving ? "Saving…" : draft.id ? "Save changes" : "Add team member"}
        </button>
      </form>
    </div>
  );
}

function TenderManager({
  tenders,
  setTenders,
  draft,
  setDraft,
  setMessage,
  adminToken,
}) {
  const [saving, setSaving] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const visibleTenders = useMemo(() => {
    const terms = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tenders.filter((tender) => {
      const searchableText = [
        tender.title,
        tender.refNo,
        tender.startDate,
        tender.endDate,
        tender.bidOpeningDate,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return terms.every((term) => searchableText.includes(term));
    });
  }, [tenders, searchQuery]);

  const handlePdfChange = (event) => {
    const file = event.target.files?.[0];

    if (!file) {
      return;
    }

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      event.target.value = "";
      setDraft((currentDraft) => ({ ...currentDraft, pdfFile: null }));
      setMessage({
        type: "error",
        text: "Please upload a valid PDF file.",
      });
      return;
    }

    setDraft((currentDraft) => ({
      ...currentDraft,
      pdfFile: file,
    }));
    setMessage(null);
  };

  const handleCorrigendumChange = (event) => {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;

    const invalidFile = files.find(
      (file) =>
        file.type !== "application/pdf" &&
        !file.name.toLowerCase().endsWith(".pdf"),
    );
    if (invalidFile) {
      event.target.value = "";
      setMessage({
        type: "error",
        text: `${invalidFile.name} is not a valid corrigendum PDF file.`,
      });
      return;
    }

    setDraft((currentDraft) => ({
      ...currentDraft,
      newCorrigenda: [
        ...currentDraft.newCorrigenda,
        ...files.map((file, index) => ({
          id: createId("new-corrigendum"),
          file,
          label: `View Corrigendum ${
            getNextCorrigendumNumber(
              currentDraft.corrigenda,
              currentDraft.newCorrigenda,
            ) + index
          }`,
        })),
      ],
      fileInputKey: createId("tender-files"),
    }));
    setMessage(null);
  };

  const handleSave = async (event) => {
    event.preventDefault();

    const title = draft.title.trim();

    if (!title || (!draft.pdfUrl.trim() && !draft.pdfFile)) {
      setMessage({
        type: "error",
        text: "Tender title and PDF upload are required.",
      });
      return;
    }

    const tenderData = {
      title,
      refNo: draft.refNo.trim(),
      startDate: draft.startDate.trim(),
      endDate: draft.endDate.trim(),
      bidOpeningDate: draft.bidOpeningDate.trim(),
      corrigendumDetails: draft.corrigendumDetails.trim(),
      pdfLabel: draft.pdfLabel.trim() || "View Tender PDF",
      corrigenda: draft.corrigenda.map((item, index) => ({
        id: item.id,
        label: item.label.trim() || `View Corrigendum ${index + 1}`,
      })),
      newCorrigenda: draft.newCorrigenda.map((item, index) => ({
        label:
          item.label.trim() ||
          `View Corrigendum ${draft.corrigenda.length + index + 1}`,
      })),
    };

    const formData = new FormData();
    formData.append("data", JSON.stringify(tenderData));
    if (draft.pdfFile) formData.append("tenderPdf", draft.pdfFile);
    draft.newCorrigenda.forEach((item) =>
      formData.append("corrigendaPdf", item.file),
    );

    setSaving(true);

    try {
      const savedTenders = await apiRequest(
        draft.id ? `/tenders/${encodeURIComponent(draft.id)}` : "/tenders",
        {
          method: draft.id ? "PUT" : "POST",
          token: adminToken,
          body: formData,
        },
      );
      setTenders(savedTenders);
      setDraft(createEmptyTenderDraft());
      setMessage({
        type: "success",
        text: draft.id
          ? "Tender updated successfully."
          : "New tender floated successfully.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item) => {
    if (!window.confirm(`Delete "${item.title}"?`)) {
      return;
    }

    try {
      const savedTenders = await apiRequest(
        `/tenders/${encodeURIComponent(item.id)}`,
        {
          method: "DELETE",
          token: adminToken,
        },
      );
      setTenders(savedTenders);
      setDraft((currentDraft) =>
        currentDraft.id === item.id ? createEmptyTenderDraft() : currentDraft,
      );
      setMessage({
        type: "success",
        text: "Tender deleted.",
      });
    } catch (error) {
      setMessage({
        type: "error",
        text: error.message,
      });
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.2fr]">
      <ContentList
        title="Tender Entries"
        description="Edit published tenders or float a new tender."
        items={visibleTenders}
        searchValue={searchQuery}
        onSearchChange={setSearchQuery}
        searchPlaceholder="Search tenders by title, reference or date"
        scrollable
        matchSiblingHeight
        emptyMessage={
          searchQuery.trim() ? "No tenders match your search." : "No tenders yet."
        }
        getMeta={(item) => ({
          title: item.title,
          subtitle: item.refNo ? `Ref No: ${item.refNo}` : "Ref No pending",
          body: item.pdfUrl,
        })}
        onCreate={() => {
          setDraft(createEmptyTenderDraft());
          setMessage(null);
        }}
        onEdit={(item) => {
          setDraft(createTenderDraftFromItem(item));
          setMessage(null);
        }}
        onDelete={handleDelete}
      />

      <form
        onSubmit={handleSave}
        className="grid self-start gap-4 rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-lg font-semibold text-slate-900">
            {draft.id ? "Update Tender" : "Float New Tender"}
          </h3>

          {draft.id ? (
            <button
              type="button"
              onClick={() => setDraft(createEmptyTenderDraft())}
              className="text-sm font-semibold text-cicBlue"
            >
              Clear form
            </button>
          ) : null}
        </div>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Title
          <input
            value={draft.title}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                title: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Ref No
          <input
            value={draft.refNo}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                refNo: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <div className="grid gap-4 md:grid-cols-3">
          <TenderDateTimeField
            id="tender-start"
            label="Start Date"
            value={draft.startDate}
            onChange={(startDate) =>
              setDraft((currentDraft) => ({ ...currentDraft, startDate }))
            }
          />

          <TenderDateTimeField
            id="tender-end"
            label="End Date"
            value={draft.endDate}
            onChange={(endDate) =>
              setDraft((currentDraft) => ({ ...currentDraft, endDate }))
            }
          />

          <TenderDateTimeField
            id="tender-bid-opening"
            label="Bid Opening Date"
            value={draft.bidOpeningDate}
            onChange={(bidOpeningDate) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                bidOpeningDate,
              }))
            }
          />
        </div>

        <label className="grid gap-2 text-sm font-medium text-slate-700">
          Corrigendum Details
          <textarea
            rows="4"
            value={draft.corrigendumDetails}
            onChange={(event) =>
              setDraft((currentDraft) => ({
                ...currentDraft,
                corrigendumDetails: event.target.value,
              }))
            }
            className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
          />
        </label>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium text-slate-700">
            PDF Label
            <input
              value={draft.pdfLabel}
              onChange={(event) =>
                setDraft((currentDraft) => ({
                  ...currentDraft,
                  pdfLabel: event.target.value,
                }))
              }
              className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
            />
          </label>

          <label className="grid gap-2 text-sm font-medium text-slate-700">
            {draft.pdfUrl ? "Replace Tender PDF" : "Tender PDF"}
            <input
              key={`${draft.fileInputKey}-tender`}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handlePdfChange}
              className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition file:mr-3 file:rounded-lg file:border-0 file:bg-blue-100 file:px-3 file:py-2 file:font-semibold file:text-cicBlue hover:file:bg-blue-200 focus:border-cicBlue"
            />
          </label>
        </div>

        {draft.pdfFile ? (
          <p className="rounded-xl bg-blue-50 px-4 py-3 text-sm text-slate-700">
            Selected tender PDF: <strong>{draft.pdfFile.name}</strong>. It will
            be uploaded only when you save the tender.
          </p>
        ) : null}

        {draft.pdfUrl ? (
          <a
            href={draft.pdfUrl}
            target="_blank"
            rel="noreferrer"
            className="text-sm font-semibold text-cicBlue underline-offset-4 hover:underline"
          >
            Current PDF: {draft.pdfFileName || getFileNameFromUrl(draft.pdfUrl)}
          </a>
        ) : null}

        <fieldset className="grid gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <legend className="px-2 text-sm font-semibold text-slate-800">
            Corrigendum documents
          </legend>

          {draft.corrigenda.length ? (
            <div className="grid gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Published corrigenda
              </p>
              {draft.corrigenda.map((item, index) => (
                <div
                  key={item.id}
                  className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"
                >
                  <div className="grid min-w-0 gap-3">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      className="truncate text-sm font-semibold text-cicBlue underline-offset-4 hover:underline"
                    >
                      Corrigendum {index + 1}: {item.fileName || "View PDF"}
                    </a>
                    <label className="grid gap-2 text-sm font-medium text-slate-700">
                      Public Button Label
                      <input
                        value={item.label}
                        onChange={(event) =>
                          setDraft((currentDraft) => ({
                            ...currentDraft,
                            corrigenda: currentDraft.corrigenda.map(
                              (corrigendum) =>
                                corrigendum.id === item.id
                                  ? {
                                      ...corrigendum,
                                      label: event.target.value,
                                    }
                                  : corrigendum,
                            ),
                          }))
                        }
                        className="rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none transition focus:border-cicBlue"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((currentDraft) => ({
                        ...currentDraft,
                        corrigenda: currentDraft.corrigenda.filter(
                          (corrigendum) => corrigendum.id !== item.id,
                        ),
                      }))
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 px-4 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    Remove
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          {draft.newCorrigenda.length ? (
            <div className="grid gap-3">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
                Ready to upload
              </p>
              {draft.newCorrigenda.map((item, index) => (
                <div
                  key={item.id}
                  className="grid gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end"
                >
                  <div className="grid min-w-0 gap-3">
                    <p className="truncate text-sm text-slate-700">
                      New corrigendum {draft.corrigenda.length + index + 1}:{" "}
                      <strong>{item.file.name}</strong>
                    </p>
                    <label className="grid gap-2 text-sm font-medium text-slate-700">
                      Public Button Label
                      <input
                        value={item.label}
                        onChange={(event) =>
                          setDraft((currentDraft) => ({
                            ...currentDraft,
                            newCorrigenda: currentDraft.newCorrigenda.map(
                              (corrigendum) =>
                                corrigendum.id === item.id
                                  ? {
                                      ...corrigendum,
                                      label: event.target.value,
                                    }
                                  : corrigendum,
                            ),
                          }))
                        }
                        className="rounded-xl border border-slate-300 bg-white px-4 py-3 outline-none transition focus:border-cicBlue"
                      />
                    </label>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((currentDraft) => ({
                        ...currentDraft,
                        newCorrigenda: currentDraft.newCorrigenda.filter(
                          (corrigendum) => corrigendum.id !== item.id,
                        ),
                      }))
                    }
                    className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-white px-4 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" />
                    Clear
                  </button>
                </div>
              ))}
            </div>
          ) : null}

          <label className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-[#2e207f] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[#17107a]">
            <Plus className="mr-2 h-4 w-4" />
            Add Corrigendum PDF(s)
            <input
              key={`${draft.fileInputKey}-corrigenda`}
              type="file"
              accept="application/pdf,.pdf"
              multiple
              onChange={handleCorrigendumChange}
              className="sr-only"
            />
          </label>

          <p className="text-xs leading-5 text-slate-500">
            You may select one or several PDFs. Additions, label changes, and
            removals affect the live website only after you save the tender.
          </p>
        </fieldset>

        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center justify-center rounded-xl bg-cicBlue px-5 py-3 font-semibold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:bg-slate-400"
        >
          {saving
            ? "Saving..."
            : draft.id
              ? "Update Tender"
              : "Float New Tender"}
        </button>
      </form>
    </div>
  );
}

function formatResourceSize(size = 0) {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function ResourcesManager({ adminToken, setMessage }) {
  const [resources, setResources] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchText, setSearchText] = useState("");
  const [selectedKey, setSelectedKey] = useState("");
  const [replacementFile, setReplacementFile] = useState(null);
  const [displayName, setDisplayName] = useState("");
  const [saving, setSaving] = useState(false);
  const [inputKey, setInputKey] = useState(() => createId("resource-file"));

  const loadResources = useCallback(async () => {
    setLoading(true);
    try {
      const items = await apiRequest("/admin/resources", { token: adminToken });
      setResources(Array.isArray(items) ? items : []);
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setLoading(false);
    }
  }, [adminToken, setMessage]);

  useEffect(() => {
    loadResources();
  }, [loadResources]);

  const filteredResources = useMemo(() => {
    const query = searchText.trim().toLowerCase();
    if (!query) return resources;
    return resources.filter((resource) =>
      `${resource.displayName} ${resource.key} ${resource.mediaType}`
        .toLowerCase()
        .includes(query),
    );
  }, [resources, searchText]);

  const selectedResource = resources.find(
    (resource) => resource.key === selectedKey,
  );

  const selectResource = (resource) => {
    setSelectedKey(resource.key);
    setDisplayName(resource.displayName);
    setReplacementFile(null);
    setInputKey(createId("resource-file"));
    setMessage(null);
  };

  const handleReplace = async (event) => {
    event.preventDefault();
    if (!selectedResource || !replacementFile) {
      setMessage({
        type: "error",
        text: "Select a managed resource and its replacement file.",
      });
      return;
    }

    const formData = new FormData();
    formData.append("file", replacementFile);
    formData.append("displayName", displayName.trim() || replacementFile.name);
    setSaving(true);
    setMessage(null);
    try {
      const updated = await apiRequest(
        `/admin/resources/${encodeURIComponent(selectedResource.key)}`,
        {
          method: "PUT",
          token: adminToken,
          body: formData,
        },
      );
      setResources((currentResources) =>
        currentResources.map((resource) =>
          resource.key === updated.key ? updated : resource,
        ),
      );
      setReplacementFile(null);
      setDisplayName(updated.displayName);
      setInputKey(createId("resource-file"));
      setMessage({
        type: "success",
        text: `Resource replaced safely. Its public URL is unchanged and it is now version ${updated.version}.`,
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setSaving(false);
    }
  };

  const expectedExtension = selectedResource?.displayName
    ?.split(".")
    .pop()
    ?.toLowerCase();

  return (
    <div className="grid gap-6 xl:grid-cols-[0.95fr_1.2fr]">
      <section className="rounded-3xl border border-slate-200 bg-slate-50 p-6">
        <h3 className="text-xl font-bold text-slate-900">Managed Resources</h3>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Find an existing PDF, image, video, or reference by its readable name
          or developer key. Tender documents are managed in the Tenders tab.
        </p>
        <input
          type="search"
          value={searchText}
          onChange={(event) => setSearchText(event.target.value)}
          placeholder="Search by filename or key"
          className="mt-5 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition focus:border-cicBlue"
        />

        {loading ? (
          <p className="mt-5 text-sm text-slate-500">Loading resources...</p>
        ) : (
          <div className="mt-5 max-h-[560px] space-y-2 overflow-y-auto pr-1">
            {filteredResources.map((resource) => (
              <button
                key={resource.key}
                type="button"
                onClick={() => selectResource(resource)}
                className={`w-full rounded-xl border p-3 text-left transition ${
                  resource.key === selectedKey
                    ? "border-cicBlue bg-blue-50"
                    : "border-slate-200 bg-white hover:border-blue-300"
                }`}
              >
                <span className="block break-words text-sm font-semibold text-slate-900">
                  {resource.displayName}
                </span>
                <span className="mt-1 block break-all text-xs text-slate-500">
                  {resource.key}
                </span>
              </button>
            ))}
            {!filteredResources.length ? (
              <p className="py-8 text-center text-sm text-slate-500">
                No matching resources.
              </p>
            ) : null}
          </div>
        )}
      </section>

      <form
        onSubmit={handleReplace}
        className="h-fit rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <h3 className="text-xl font-bold text-slate-900">Replace Resource</h3>
        {!selectedResource ? (
          <p className="mt-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
            Select a resource from the list to replace it.
          </p>
        ) : (
          <div className="mt-5 grid gap-4">
            <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-700">
              <p className="font-semibold text-slate-900">
                {selectedResource.displayName}
              </p>
              <p className="mt-1 break-all text-xs text-slate-500">
                {selectedResource.key}
              </p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="rounded-full bg-white px-3 py-1">
                  Version {selectedResource.version}
                </span>
                <span className="rounded-full bg-white px-3 py-1">
                  {formatResourceSize(selectedResource.size)}
                </span>
                <span className="rounded-full bg-white px-3 py-1">
                  {selectedResource.mediaType}
                </span>
              </div>
            </div>

            <label className="grid gap-2 text-sm font-medium text-slate-700">
              Display filename
              <input
                value={displayName}
                onChange={(event) => setDisplayName(event.target.value)}
                className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
              />
            </label>

            <label className="grid gap-2 text-sm font-medium text-slate-700">
              Replacement file
              <input
                key={inputKey}
                type="file"
                accept={expectedExtension ? `.${expectedExtension}` : undefined}
                onChange={(event) =>
                  setReplacementFile(event.target.files?.[0] ?? null)
                }
                className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition file:mr-3 file:rounded-lg file:border-0 file:bg-blue-100 file:px-3 file:py-2 file:font-semibold file:text-cicBlue hover:file:bg-blue-200 focus:border-cicBlue"
              />
            </label>

            <p className="text-xs leading-5 text-slate-500">
              The replacement must use the same file format. The old bytes are
              retained until the new file and registry metadata are ready. The
              opaque public URL will not change.
            </p>

            <button
              type="submit"
              disabled={saving || !replacementFile}
              className="inline-flex items-center justify-center rounded-xl bg-cicBlue px-5 py-3 font-semibold text-white transition hover:bg-blue-900 disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              {saving ? "Replacing..." : "Replace Resource Safely"}
            </button>
          </div>
        )}
      </form>
    </div>
  );
}

function CyberSecurityLibraryManager({ adminToken, setMessage, library = "safeguards" }) {
  const singular = { guidelines: "Guideline", awareness: "Awareness", safeguards: "Safeguard" }[library];
  const label = { guidelines: "Guidelines", awareness: "Awareness", safeguards: "Safeguards" }[library];
  const endpoint = `/cyber-security-${library}`;
  const uploadEndpoint = `/uploads/cyber-security-${singular.toLowerCase()}`;
  const [files, setFiles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [deletingName, setDeletingName] = useState("");

  const loadFiles = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiRequest(endpoint);
      setFiles(Array.isArray(response) ? response : []);
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setLoading(false);
    }
  }, [setMessage, endpoint]);

  useEffect(() => {
    loadFiles();
  }, [loadFiles]);

  const handleUpload = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (
      file.type !== "application/pdf" &&
      !file.name.toLowerCase().endsWith(".pdf")
    ) {
      setMessage({ type: "error", text: "Please upload a valid PDF file." });
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setMessage({ type: "error", text: "PDF must be 25 MB or smaller." });
      return;
    }

    setUploading(true);
    setMessage(null);
    try {
      await uploadFile(uploadEndpoint, file, adminToken);
      await loadFiles();
      setMessage({
        type: "success",
        text: `${singular} PDF uploaded and published successfully.`,
      });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (file) => {
    if (!window.confirm(`Delete "${file.name}"?`)) return;

    setDeletingName(file.name);
    setMessage(null);
    try {
      await apiRequest(
        `${endpoint}?filename=${encodeURIComponent(file.name)}`,
        { method: "DELETE", token: adminToken },
      );
      setFiles((currentFiles) =>
        currentFiles.filter((item) => item.name !== file.name),
      );
      setMessage({ type: "success", text: `${singular} document deleted.` });
    } catch (error) {
      setMessage({ type: "error", text: error.message });
    } finally {
      setDeletingName("");
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[0.8fr_1.2fr]">
      <section className="rounded-3xl border border-slate-200 bg-slate-50 p-6">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-100 text-cicBlue">
          <ShieldCheck className="h-6 w-6" />
        </div>
        <h3 className="mt-5 text-xl font-bold text-slate-900">
          Upload {singular} PDF
        </h3>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          Uploaded PDFs are published immediately under Cyber Security →
          {library === "guidelines" ? "Guideline" : label}. Maximum file size: 25 MB.
        </p>
        <label className="mt-6 grid gap-2 text-sm font-medium text-slate-700">
          Select PDF
          <input
            type="file"
            accept="application/pdf,.pdf"
            onChange={handleUpload}
            disabled={uploading}
            className="rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm outline-none transition file:mr-3 file:rounded-lg file:border-0 file:bg-blue-100 file:px-3 file:py-2 file:font-semibold file:text-cicBlue hover:file:bg-blue-200 focus:border-cicBlue"
          />
        </label>
        {uploading ? (
          <p className="mt-3 text-sm font-medium text-cicBlue">
            Uploading PDF...
          </p>
        ) : null}
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-xl font-bold text-slate-900">
              Published {label}
            </h3>
            <p className="mt-1 text-sm text-slate-600">
              Manage the documents currently visible on the public page.
            </p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-sm font-semibold text-slate-600">
            {files.length} {files.length === 1 ? "file" : "files"}
          </span>
        </div>

        {loading ? (
          <p className="mt-6 text-sm text-slate-500">Loading {label.toLowerCase()}...</p>
        ) : files.length ? (
          <div className="mt-6 divide-y divide-slate-200 rounded-2xl border border-slate-200">
            {files.map((file) => (
              <div
                key={file.url}
                className="flex items-center justify-between gap-4 px-4 py-4"
              >
                <a
                  href={file.url}
                  target="_blank"
                  rel="noreferrer"
                  className="min-w-0 truncate font-semibold text-cicBlue hover:underline"
                >
                  {file.name.replace(/\.[^/.]+$/, "")}
                </a>
                <button
                  type="button"
                  onClick={() => handleDelete(file)}
                  disabled={deletingName === file.name}
                  className="inline-flex flex-none items-center gap-2 rounded-xl border border-red-200 px-3 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {deletingName === file.name ? "Deleting..." : "Delete"}
                </button>
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
            No {singular.toLowerCase()} PDFs have been uploaded yet.
          </p>
        )}
      </section>
    </div>
  );
}

function AdminPanel() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    notices,
    events,
    services,
    teams,
    setNotices,
    setEvents,
    setServices,
    setTeams,
    resetContent,
    resetTeams,
    loading: contentLoading,
    error: contentError,
  } = useSiteContent();
  const {
    isAuthenticated,
    login,
    adminUser,
    loading: authLoading,
    sessionWarning,
  } = useAdminAuth();

  const [activeTab, setActiveTab] = useState("notices");
  const [cyberLibrary, setCyberLibrary] = useState("guidelines");
  const [message, setMessage] = useState(null);
  const [loginDraft, setLoginDraft] = useState({ username: "", password: "" });
  const [loginLoading, setLoginLoading] = useState(false);
  const [noticeDraft, setNoticeDraft] = useState(createEmptyUpdateDraft());
  const [eventDraft, setEventDraft] = useState(createEmptyUpdateDraft());
  const [serviceDraft, setServiceDraft] = useState(createServiceDraft());
  const [teamDraft, setTeamDraft] = useState(createEmptyTeamDraft());
  const [tenders, setTenders] = useState([]);
  const [tenderDraft, setTenderDraft] = useState(createEmptyTenderDraft());
  const [tendersLoading, setTendersLoading] = useState(false);
  const [tendersError, setTendersError] = useState("");

  const tabs = useMemo(
    () => [
      { id: "notices", label: "Notices" },
      { id: "events", label: "Events" },
      { id: "services", label: "Services" },
      { id: "software", label: "Software Manager" },
      { id: "teams", label: "Teams" },
      { id: "tenders", label: "Tenders" },
      { id: "resources", label: "Resources" },
      { id: "safeguards", label: "Safeguards" },
      { id: "guidelines", label: "Guidelines & Awareness" },
    ],
    [],
  );

  useEffect(() => {
    if (authLoading) return;

    if (isAuthenticated && location.pathname === "/admin/login") {
      navigate("/admin", { replace: true });
    } else if (!isAuthenticated && location.pathname === "/admin") {
      navigate("/admin/login", { replace: true });
    }
  }, [authLoading, isAuthenticated, location.pathname, navigate]);

  useEffect(() => {
    if (!isAuthenticated) {
      return;
    }

    let isMounted = true;
    setTendersLoading(true);

    async function loadTenders() {
      try {
        const tenderItems = await apiRequest("/tenders");
        if (isMounted) {
          setTenders(Array.isArray(tenderItems) ? tenderItems : []);
          setTendersError("");
        }
      } catch (error) {
        if (isMounted) {
          setTendersError(error.message);
        }
      } finally {
        if (isMounted) {
          setTendersLoading(false);
        }
      }
    }

    loadTenders();

    return () => {
      isMounted = false;
    };
  }, [isAuthenticated]);

  if (authLoading) {
    return (
      <div className="bg-white py-10 sm:py-16 lg:py-24">
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6 2xl:px-10">
          <div className="max-w-xl border-t border-slate-200 pt-8 text-center">
            <p className="text-slate-600">Checking admin session...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const handleAdminLogin = async (event) => {
      event.preventDefault();
      setLoginLoading(true);
      setMessage(null);

      try {
        await login(loginDraft);
        setLoginDraft({ username: "", password: "" });
        navigate("/admin", { replace: true });
      } catch (error) {
        setMessage({
          type: "error",
          text: error.message,
        });
      } finally {
        setLoginLoading(false);
      }
    };

    return (
      <div className="bg-white py-10 sm:py-16 lg:py-24">
        <div className="mx-auto max-w-[1640px] px-4 sm:px-6 2xl:px-10">
          <form
            onSubmit={handleAdminLogin}
            className="max-w-xl border-t border-slate-200 pt-8"
          >
            <div className="mb-6 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-900 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>

            <h1 className="text-3xl font-black text-slate-900">Admin Login</h1>
            <p className="mt-3 leading-7 text-slate-600">
              Sign in with your Ananta credentials to manage notices, events,
              and service content for the CIC website.
            </p>

            <div className="mt-6 grid gap-4">
              <label className="grid gap-2 text-sm font-medium text-slate-700">
                Username
                <input
                  value={loginDraft.username}
                  onChange={(event) =>
                    setLoginDraft((currentDraft) => ({
                      ...currentDraft,
                      username: event.target.value,
                    }))
                  }
                  autoComplete="username"
                  required
                  className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
                />
              </label>

              <label className="grid gap-2 text-sm font-medium text-slate-700">
                Password
                <input
                  type="password"
                  value={loginDraft.password}
                  onChange={(event) =>
                    setLoginDraft((currentDraft) => ({
                      ...currentDraft,
                      password: event.target.value,
                    }))
                  }
                  autoComplete="current-password"
                  required
                  className="rounded-xl border border-slate-300 px-4 py-3 outline-none transition focus:border-cicBlue"
                />
              </label>
            </div>

            {message ? (
              <div
                className={`mt-6 rounded-2xl px-4 py-3 text-sm ${
                  message.type === "error"
                    ? "border border-red-200 bg-red-50 text-red-700"
                    : "border border-emerald-200 bg-emerald-50 text-emerald-700"
                }`}
              >
                {message.text}
              </div>
            ) : null}

            <button
              type="submit"
              disabled={loginLoading}
              className="mt-6 inline-flex items-center justify-center rounded-xl bg-cicBlue px-5 py-3 font-semibold text-white transition hover:bg-blue-900"
            >
              {loginLoading ? "Signing in..." : "Sign in"}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white py-10 sm:py-16 lg:py-24">
      <div className="mx-auto max-w-[1640px] px-4 sm:px-6 2xl:px-10">
        <div className="mb-10 grid gap-8 border-b border-slate-200 pb-10 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-cicBlue">
              Content Administration
            </p>
            <h1 className="mt-2 text-3xl font-black text-slate-900">
              Manage website content
            </h1>
            <p className="mt-3 max-w-3xl leading-7 text-slate-600">
              Publish notices, update events, manage tenders, and safely replace
              website resources from one place.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600">
              Signed in as{" "}
              <span className="font-semibold text-slate-900">
                {adminUser?.username}
              </span>
            </div>

            <button
              type="button"
              onClick={async () => {
                if (
                  !window.confirm(
                    "Reset all notices, events, and services to their default seed data?",
                  )
                ) {
                  return;
                }

                try {
                  await Promise.all([resetContent(), resetTeams()]);
                  setNoticeDraft(createEmptyUpdateDraft());
                  setEventDraft(createEmptyUpdateDraft());
                  setServiceDraft(createServiceDraft());
                  setTeamDraft(createEmptyTeamDraft());
                  setMessage({
                    type: "success",
                    text: "All CMS content was reset to the default project data.",
                  });
                } catch (error) {
                  setMessage({
                    type: "error",
                    text: error.message,
                  });
                }
              }}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 transition hover:border-cicBlue hover:text-cicBlue"
            >
              <RefreshCcw className="h-4 w-4" />
              Reset defaults
            </button>
          </div>
        </div>

        {message ? (
          <div
            className={`mb-6 rounded-2xl px-4 py-3 text-sm ${
              message.type === "error"
                ? "border border-red-200 bg-red-50 text-red-700"
                : "border border-emerald-200 bg-emerald-50 text-emerald-700"
            }`}
          >
            {message.text}
          </div>
        ) : null}

        {sessionWarning ? (
          <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            Your Ananta session is close to expiry. Interact with this page to
            keep working.
          </div>
        ) : null}

        {contentError ? (
          <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {contentError}
          </div>
        ) : null}

        {tendersError ? (
          <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {tendersError}
          </div>
        ) : null}

        <AdminShell
          title="Editor Workspace"
          description="Changes are saved through the Python CMS backend and reflected across the site."
        >
          {contentLoading ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
              Loading content from the backend...
            </div>
          ) : null}

          {tendersLoading ? (
            <div className="mb-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50 p-5 text-sm text-slate-500">
              Loading tenders from the backend...
            </div>
          ) : null}

          <div className="mb-6 flex flex-wrap gap-3">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setMessage(null);
                }}
                className={`rounded-full px-5 py-2 text-sm font-semibold transition ${
                  activeTab === tab.id
                    ? "bg-cicBlue text-white"
                    : "border border-slate-200 bg-white text-slate-600 hover:border-cicBlue hover:text-cicBlue"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {activeTab === "notices" ? (
            <NoticeEventManager
              label="Notice"
              items={notices}
              setItems={setNotices}
              draft={noticeDraft}
              setDraft={setNoticeDraft}
              setMessage={setMessage}
              adminToken={adminUser?.token ?? ""}
            />
          ) : null}

          {activeTab === "events" ? (
            <NoticeEventManager
              label="Event"
              items={events}
              setItems={setEvents}
              draft={eventDraft}
              setDraft={setEventDraft}
              setMessage={setMessage}
            />
          ) : null}

          {activeTab === "services" ? (
            <ServiceManager
              services={services}
              setServices={setServices}
              draft={serviceDraft}
              setDraft={setServiceDraft}
              setMessage={setMessage}
            />
          ) : null}

          {activeTab === "software" ? (
            <SoftwareManager
              services={services}
              setServices={setServices}
              adminToken={adminUser?.token ?? ""}
              setMessage={setMessage}
            />
          ) : null}

          {activeTab === "teams" ? (
            <TeamManager
              teams={teams}
              setTeams={setTeams}
              draft={teamDraft}
              setDraft={setTeamDraft}
              setMessage={setMessage}
              adminToken={adminUser?.token ?? ""}
            />
          ) : null}

          {activeTab === "tenders" ? (
            <TenderManager
              tenders={tenders}
              setTenders={setTenders}
              draft={tenderDraft}
              setDraft={setTenderDraft}
              setMessage={setMessage}
              adminToken={adminUser?.token ?? ""}
            />
          ) : null}

          {activeTab === "resources" ? (
            <ResourcesManager
              adminToken={adminUser?.token ?? ""}
              setMessage={setMessage}
            />
          ) : null}

          {activeTab === "guidelines" ? (
            <div className="space-y-6">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Cyber Security library">
                {["guidelines", "awareness"].map((library) => (
                  <button
                    key={library}
                    type="button"
                    aria-pressed={cyberLibrary === library}
                    onClick={() => { setCyberLibrary(library); setMessage(null); }}
                    className={`rounded-xl px-5 py-3 text-sm font-semibold transition ${cyberLibrary === library ? "bg-cicBlue text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
                  >
                    {library === "guidelines" ? "Guidelines" : "Awareness"}
                  </button>
                ))}
              </div>
              <CyberSecurityLibraryManager
                key={cyberLibrary}
                library={cyberLibrary}
                adminToken={adminUser?.token ?? ""}
                setMessage={setMessage}
              />
            </div>
          ) : null}

          {activeTab === "safeguards" ? (
            <CyberSecurityLibraryManager
              adminToken={adminUser?.token ?? ""}
              setMessage={setMessage}
            />
          ) : null}
        </AdminShell>
      </div>
    </div>
  );
}

export default AdminPanel;
