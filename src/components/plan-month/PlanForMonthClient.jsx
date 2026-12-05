/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronUp, FileImage, FileVideo, Plus } from "lucide-react";
import ClientPortal from "@/components/shared/ClientPortal";
import PaginationControls from "@/components/teacher/PaginationControls";
import { MONTHLY_PLAN_VIDEO_MAX_BYTES, STORAGE_SAFE_UPLOAD_MAX_BYTES, formatUploadLimit } from "@/lib/uploadLimits";

const MONTHLY_PLANS_CACHE_KEY = "monthly-plans:list:v1";
const MONTHLY_PLANS_CACHE_TTL_MS = 60 * 1000;
const PAGE_SIZE = 7;

function readMonthlyPlansCache() {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(MONTHLY_PLANS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.cachedAt || Date.now() - parsed.cachedAt >= MONTHLY_PLANS_CACHE_TTL_MS) {
      window.sessionStorage.removeItem(MONTHLY_PLANS_CACHE_KEY);
      return null;
    }
    return parsed.items;
  } catch {
    window.sessionStorage.removeItem(MONTHLY_PLANS_CACHE_KEY);
    return null;
  }
}

function writeMonthlyPlansCache(items) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(MONTHLY_PLANS_CACHE_KEY, JSON.stringify({ items, cachedAt: Date.now() }));
  } catch {
    // The page can still load normally when session storage is unavailable.
  }
}

function formatDate(d) {
  try {
    return new Date(d).toLocaleDateString();
  } catch {
    return "";
  }
}

function isFileLike(value) {
  return typeof File !== "undefined" && value instanceof File;
}

function getMediaKey(item, idx) {
  if (isFileLike(item)) {
    return `${item.name || "file"}-${item.size || 0}-${item.lastModified || 0}-${idx}`;
  }
  return `${String(item || "").trim() || "media"}-${idx}`;
}

function moveItemInArray(items, fromIndex, toIndex) {
  if (!Array.isArray(items)) return [];
  if (fromIndex === toIndex) return items;
  if (fromIndex < 0 || fromIndex >= items.length) return items;

  const nextIndex = Math.max(0, Math.min(items.length - 1, toIndex));
  if (nextIndex === fromIndex) return items;

  const next = [...items];
  const [item] = next.splice(fromIndex, 1);
  next.splice(nextIndex, 0, item);
  return next;
}

function buildPreviewUrl(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text) || text.startsWith("blob:") || text.startsWith("data:")) return text;
  return `/api/file-preview?path=${encodeURIComponent(text)}`;
}

function isVideoSourceValue(value = "") {
  if (isFileLike(value)) {
    const mime = String(value.type || "").toLowerCase();
    if (mime.startsWith("video/")) return true;
    return /\.(mp4|webm|ogg|mov|m4v|avi|mkv)(\?.*)?$/i.test(String(value.name || ""));
  }
  return /^data:video\//i.test(String(value || "")) || /\.(mp4|webm|ogg|mov|m4v|avi|mkv)(\?.*)?$/i.test(String(value || ""));
}

function getMonthlyPlanFileLimitBytes(file) {
  return isVideoSourceValue(file) ? MONTHLY_PLAN_VIDEO_MAX_BYTES : STORAGE_SAFE_UPLOAD_MAX_BYTES;
}

function getMonthlyPlanFileLimitMessage(file, maxBytes = getMonthlyPlanFileLimitBytes(file)) {
  const isVideo = isVideoSourceValue(file);
  const label = isVideo ? "video" : "image";
  return `The selected ${label} is too large. Please use a file smaller than ${formatUploadLimit(maxBytes)}.`;
}

function getOversizedMonthlyPlanFile(files = []) {
  return (Array.isArray(files) ? files : []).find((file) => isFileLike(file) && file.size > getMonthlyPlanFileLimitBytes(file)) || null;
}

function MonthlyPlanLightMediaTile({ item, index }) {
  const video = isVideoSourceValue(item);
  const Icon = video ? FileVideo : FileImage;

  return (
    <span className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] text-[#0D5C48] transition hover:bg-[#F1EADC]">
      <Icon className={video ? "h-4 w-4 text-[#8A5CF6]" : "h-4 w-4 text-[#2D8A6A]"} />
      <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#0D5C48] px-1 text-[9px] font-bold text-[#FFF5D6]">
        {index + 1}
      </span>
    </span>
  );
}

function MonthlyPlanMediaTile({ item, index, total, onMoveUp, onMoveDown, onRemove }) {
  const [previewFailed, setPreviewFailed] = useState(false);
  const previewSrc = useMemo(() => {
    if (!item) return "";
    if (isFileLike(item)) return URL.createObjectURL(item);
    return buildPreviewUrl(item);
  }, [item]);

  useEffect(() => {
    return () => {
      if (String(previewSrc || "").startsWith("blob:")) {
        try {
          URL.revokeObjectURL(previewSrc);
        } catch {}
      }
    };
  }, [previewSrc]);

  const video = isVideoSourceValue(item);
  const Icon = video ? FileVideo : FileImage;
  const label = isFileLike(item) ? item.name : String(item || "").split("/").pop();

  return (
    <div className="overflow-hidden rounded-2xl border border-[#2D8A6A]/10 bg-white shadow-sm">
      <div className="relative h-28 w-full overflow-hidden bg-[#FAF7F0]">
        {previewSrc && !previewFailed && !video ? (
          <img
            src={previewSrc}
            alt={`preview-${index}`}
            loading="lazy"
            decoding="async"
            className="h-full w-full object-cover"
            onError={() => setPreviewFailed(true)}
          />
        ) : previewSrc && !previewFailed && video ? (
          <video
            src={previewSrc.includes("#") ? previewSrc : `${previewSrc}#t=0.1`}
            className="h-full w-full object-cover"
            muted
            playsInline
            controls
            preload="metadata"
            onError={() => setPreviewFailed(true)}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[#FAF7F0] text-xs font-semibold text-[#0D5C48]">
            <Icon className={video ? "h-8 w-8 text-[#8A5CF6]" : "h-8 w-8 text-[#2D8A6A]"} />
            <span>{video ? "Video selected" : "Image selected"}</span>
          </div>
        )}
        {video ? (
          <div className="absolute bottom-2 left-2 rounded-full border border-[#E4C766]/40 bg-[#0D5C48]/95 px-2.5 py-0.5 text-[10px] font-semibold text-[#FFF5D6] shadow-sm">
            Video
          </div>
        ) : null}
        <div className="absolute left-2 top-2 rounded-full bg-white/90 px-2 py-1 text-[10px] font-semibold text-[#063F32] shadow-sm">
          #{index + 1}
        </div>
      </div>
      {label ? (
        <div className="truncate border-t border-[#F1EADC] bg-white px-3 py-2 text-[11px] font-medium text-[#245C4F]" title={label}>
          {label}
        </div>
      ) : null}
      <div className="flex items-center justify-between gap-2 border-t border-[#F1EADC] bg-[#FAF7F0] px-2 py-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onMoveUp(index)}
            disabled={index === 0}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#2D8A6A]/15 bg-white text-[#063F32] transition hover:bg-[#F1EADC] disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={`Move media ${index + 1} earlier`}
            title="Move earlier"
          >
            <ChevronUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onMoveDown(index)}
            disabled={index === total - 1}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#2D8A6A]/15 bg-white text-[#063F32] transition hover:bg-[#F1EADC] disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={`Move media ${index + 1} later`}
            title="Move later"
          >
            <ChevronDown className="h-4 w-4" />
          </button>
        </div>
        <button
          type="button"
          onClick={() => onRemove(index)}
          className="inline-flex h-8 items-center justify-center rounded-full border border-rose-200 bg-white px-3 text-xs font-semibold text-rose-700 transition hover:bg-rose-50"
        >
          Remove
        </button>
      </div>
    </div>
  );
}

async function uploadMonthlyPlanAsset(file) {
  const maxBytes = getMonthlyPlanFileLimitBytes(file);
  if (isFileLike(file) && file.size > maxBytes) {
    throw new Error(getMonthlyPlanFileLimitMessage(file, maxBytes));
  }

  const signedResponse = await fetch("/api/monthly-plans/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file?.name || "plan-file",
      contentType: file?.type || "application/octet-stream",
    }),
  });
  const signedData = await signedResponse.json().catch(() => ({}));
  if (!signedResponse.ok) {
    throw new Error(signedData?.error || "Unable to prepare upload.");
  }

  const uploadResponse = await fetch(signedData.signedUrl, {
    method: "PUT",
    headers: {
      "Content-Type": file?.type || "application/octet-stream",
    },
    body: file,
  });

  if (!uploadResponse.ok) {
    const text = await uploadResponse.text().catch(() => "");
    if (
      uploadResponse.status === 413 ||
      /EntityTooLarge|Payload too large|object exceeded the maximum allowed size/i.test(text)
    ) {
      throw new Error(getMonthlyPlanFileLimitMessage(file, maxBytes));
    }

    let parsedMessage = "";
    try {
      const parsed = JSON.parse(text);
      parsedMessage = String(parsed?.message || parsed?.error || "").trim();
    } catch {}

    throw new Error(parsedMessage || text || "Unable to upload file.");
  }

  return signedData.path;
}

export default function PlanForMonthClient({
  canCreate = true,
  portalLabel = "Coordinator portal",
  title = "Plan for this month",
  description = "Create and manage monthly plans; upload images and share with students and admins.",
  createButtonLabel = "Add Monthly Plan",
  showHeader = true,
  showTableMediaPreviews = true,
  createModalPortalTargetId = "coordinator-page-portal-root",
  createModalPageScoped = false,
  editModalPortalTargetId = "",
  editModalPageScoped = false,
  disableCache = false,
}) {
  const MAX_IMAGE_BYTES = STORAGE_SAFE_UPLOAD_MAX_BYTES;
  const MAX_VIDEO_BYTES = MONTHLY_PLAN_VIDEO_MAX_BYTES;
  const [form, setForm] = useState({ name: "", startDate: "", endDate: "", images: [] });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [editingPlan, setEditingPlan] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editForm, setEditForm] = useState({ name: "", startDate: "", endDate: "", images: [] });
  const [plans, setPlans] = useState([]);
  const [search, setSearch] = useState("");
  const [filterMonth, setFilterMonth] = useState("");
  const [page, setPage] = useState(1);
  const [previewImage, setPreviewImage] = useState("");
  const createBackdropClassName = createModalPageScoped
    ? "pointer-events-auto absolute inset-0 z-[9999] flex items-center justify-center overflow-y-auto bg-[#063F32]/45 px-4 py-8"
    : "fixed inset-0 z-[9999] flex items-center justify-center bg-[#063F32]/45 px-4 py-8";
  const editBackdropClassName = editModalPageScoped
    ? "pointer-events-auto fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-[#063F32]/45 px-4 pb-12 pt-24 sm:pt-28"
    : "fixed inset-0 z-[9999] flex items-center justify-center bg-[#063F32]/45 px-4 py-8";
  const editPanelClassName = editModalPageScoped
    ? "w-full max-w-2xl max-h-[calc(100dvh-9rem)] overflow-y-auto rounded-[2rem] border border-[#2D8A6A]/15 bg-[#FAF7F0] p-5 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.24)] sm:max-h-[calc(100dvh-10rem)] sm:p-6"
    : "mx-auto mt-6 w-full max-w-2xl rounded-[2rem] border border-[#2D8A6A]/15 bg-white p-6 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.22)] sm:p-8 max-h-[calc(100vh-128px)] overflow-auto";

  useEffect(() => {
    if (typeof document === "undefined") return;
    const prev = document.body.style.overflow;
    if ((editingPlan && !editModalPageScoped) || previewImage) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = prev;
    }
    return () => {
      try { document.body.style.overflow = prev; } catch {}
    };
    // Modal scope is static per portal page; keeping this array stable avoids Fast Refresh hook-size warnings.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingPlan, previewImage]);

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const cachedItems = disableCache ? null : readMonthlyPlansCache();
        if (Array.isArray(cachedItems)) {
          setPlans(cachedItems);
          return;
        }
        const res = await fetch("/api/monthly-plans", { cache: "no-store" });
        if (!res.ok) throw new Error("Unable to load plans");
        const data = await res.json();
        if (!active) return;
        const nextItems = Array.isArray(data?.items) ? data.items : [];
        if (!disableCache) {
          writeMonthlyPlansCache(nextItems);
        }
        setPlans(nextItems);
      } catch (err) {
        console.error(err);
      }
    }
    void load();
    return () => { active = false; };
  }, [disableCache]);

  const months = useMemo(() => {
    const m = new Map();
    plans.forEach((p) => {
      const d = p.start_date || p.startDate || "";
      if (!d) return;
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      m.set(key, dt.toLocaleString(undefined, { month: "long", year: "numeric" }));
    });
    return Array.from(m.entries()).map(([value, label]) => ({ value, label }));
  }, [plans]);

  const visiblePlans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return plans.filter((p) => {
      if (filterMonth) {
        const sd = p.start_date || p.startDate || "";
        const dt = sd ? new Date(sd) : null;
        const key = dt && !isNaN(dt.getTime()) ? `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}` : null;
        if (key !== filterMonth) return false;
      }
      if (!q) return true;
      return (p.name || "").toLowerCase().includes(q) || (p.description || "").toLowerCase().includes(q);
    });
  }, [plans, search, filterMonth]);
  const totalPages = Math.max(1, Math.ceil(visiblePlans.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedPlans = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return visiblePlans.slice(start, start + PAGE_SIZE);
  }, [safePage, visiblePlans]);

  const filterSelectableMediaFiles = (files) => {
    const allowedFiles = [];
    let rejectionMessage = "";
    for (const file of files) {
      const isVideo = isVideoSourceValue(file);
      const maxBytes = isVideo ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
      if (file.size > maxBytes) {
        rejectionMessage = getMonthlyPlanFileLimitMessage(file, maxBytes);
        continue;
      }
      allowedFiles.push(file);
    }
    setMessage(rejectionMessage);
    return allowedFiles;
  };

  const handleImageChange = (e) => {
    const allowedFiles = filterSelectableMediaFiles(Array.from(e.target.files || []));
    if (allowedFiles.length) {
      setForm((p) => ({ ...p, images: [...p.images, ...allowedFiles] }));
    }
    e.target.value = "";
  };

  function openEdit(plan) {
    setMessage("");
    setEditingPlan(plan);
    setEditForm({
      name: plan.name || "",
      startDate: formatForInput(plan.start_date || plan.startDate || ""),
      endDate: formatForInput(plan.end_date || plan.endDate || ""),
      images: Array.isArray(plan.image_urls) ? plan.image_urls : [],
    });
  }

  function formatForInput(d) {
    if (!d) return "";
    try {
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return "";
      return dt.toISOString().slice(0, 10);
    } catch {
      return "";
    }
  }

  function closeEdit() {
    setEditingPlan(null);
    setEditForm({ name: "", startDate: "", endDate: "", images: [] });
    setMessage("");
  }

  function openCreate() {
    setMessage("");
    setSuccessMessage("");
    setShowCreateModal(true);
  }

  function closeCreate() {
    setShowCreateModal(false);
    setForm({ name: "", startDate: "", endDate: "", images: [] });
    setMessage("");
  }

  const handleEditImageChange = (e) => {
    const allowedFiles = filterSelectableMediaFiles(Array.from(e.target.files || []));
    if (allowedFiles.length) {
      setEditForm((p) => ({ ...p, images: [...p.images, ...allowedFiles] }));
    }
    e.target.value = "";
  };

  const handleEditRemoveImage = (idx) => setEditForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }));
  const handleEditMoveImage = (idx, delta) => setEditForm((p) => ({ ...p, images: moveItemInArray(p.images, idx, idx + delta) }));

  async function handleUpdateSubmit(e) {
    e.preventDefault();
    setMessage("");
    if (!editForm.name || !editForm.startDate || !editForm.endDate) {
      setMessage("Please fill all fields");
      return;
    }
    const oversized = getOversizedMonthlyPlanFile(editForm.images);
    if (oversized) {
      setMessage(getMonthlyPlanFileLimitMessage(oversized));
      return;
    }
    setSaving(true);
    try {
      const existingUrls = editForm.images.filter((item) => !isFileLike(item));
      const newFiles = editForm.images.filter((item) => isFileLike(item));
      const uploadedUrls = [];

      for (const file of newFiles) {
        uploadedUrls.push(await uploadMonthlyPlanAsset(file));
      }

      const updateResponse = await fetch(`/api/monthly-plans/${editingPlan.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editForm.name,
          startDate: editForm.startDate,
          endDate: editForm.endDate,
          imageUrls: [...existingUrls, ...uploadedUrls],
        }),
      });
      const updateData = await updateResponse.json().catch(() => ({}));
      if (!updateResponse.ok) throw new Error(updateData?.error || "Failed to update plan");

      const id = editingPlan.id;
      setPlans((current) =>
        current.map((p) =>
          p.id === id
            ? { ...p, name: editForm.name, start_date: editForm.startDate, end_date: editForm.endDate, image_urls: [...existingUrls, ...uploadedUrls] }
            : p
        )
      );
      closeEdit();
      setSuccessMessage("Plan updated successfully!");
      const d = await fetch("/api/monthly-plans", { cache: "no-store" });
      const newData = await d.json();
      const nextItems = Array.isArray(newData?.items) ? newData.items : [];
      if (!disableCache) {
        writeMonthlyPlansCache(nextItems);
      }
      setPlans(nextItems);
    } catch (err) {
      setMessage("Error: " + (err?.message || String(err)));
    } finally {
      setSaving(false);
    }
  }

  const handleRemoveImage = (idx) => setForm((p) => ({ ...p, images: p.images.filter((_, i) => i !== idx) }));
  const handleMoveImage = (idx, delta) => setForm((p) => ({ ...p, images: moveItemInArray(p.images, idx, idx + delta) }));
  const isVideoSource = isVideoSourceValue;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setMessage("");
    setSuccessMessage("");
    if (!form.name || !form.startDate || !form.endDate) {
      setMessage("Please fill all fields");
      return;
    }
    const oversized = getOversizedMonthlyPlanFile(form.images);
    if (oversized) {
      setMessage(getMonthlyPlanFileLimitMessage(oversized));
      return;
    }

    // Check if a plan already exists for this month
    const startMonth = new Date(form.startDate);
    const startKey = `${startMonth.getFullYear()}-${String(startMonth.getMonth() + 1).padStart(2, "0")}`;

    const existingPlan = plans.find((p) => {
      const pStart = new Date(p.start_date || p.startDate || "");
      if (isNaN(pStart.getTime())) return false;
      const pKey = `${pStart.getFullYear()}-${String(pStart.getMonth() + 1).padStart(2, "0")}`;
      return pKey === startKey;
    });

    if (existingPlan) {
      setMessage(`A plan for this month (${startMonth.toLocaleString(undefined, { month: "long", year: "numeric" })}) already exists.`);
      return;
    }

    setSaving(true);
    try {
      const existingUrls = form.images.filter((item) => !isFileLike(item));
      const newFiles = form.images.filter((item) => isFileLike(item));
      const uploadedUrls = [];
      for (const file of newFiles) {
        uploadedUrls.push(await uploadMonthlyPlanAsset(file));
      }

      const createResponse = await fetch("/api/monthly-plans", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name,
          startDate: form.startDate,
          endDate: form.endDate,
          imageUrls: [...existingUrls, ...uploadedUrls],
        }),
      });
      const createData = await createResponse.json().catch(() => ({}));
      if (createResponse.ok) {
        setSuccessMessage("Plan saved successfully!");
        setForm({ name: "", startDate: "", endDate: "", images: [] });
        setShowCreateModal(false);
        const d = await fetch("/api/monthly-plans", { cache: "no-store" });
        const newData = await d.json();
        const nextItems = Array.isArray(newData?.items) ? newData.items : [];
        if (!disableCache) {
          writeMonthlyPlansCache(nextItems);
        }
        setPlans(nextItems);
      } else if (createResponse.status === 403) {
        setMessage("Forbidden: you do not have permission to create plans.");
      } else {
        setMessage(createData?.error || "Failed to save plan");
      }
    } catch (error) {
      setMessage("Error: " + (error?.message || String(error)));
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    if (!successMessage) return undefined;
    const timer = window.setTimeout(() => setSuccessMessage(""), 5000);
    return () => window.clearTimeout(timer);
  }, [successMessage]);

  

  return (
    <div className="space-y-6">
      {showHeader ? (
        <section className="relative overflow-hidden rounded-[2rem] border border-[#2D8A6A]/15 bg-[linear-gradient(135deg,rgba(13,59,46,0.98),rgba(13,92,72,0.94))] p-6 text-[#FAF7F0] shadow-[0_24px_80px_-36px_rgba(13,59,46,0.32)] sm:p-8">
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="inline-flex w-fit rounded-full border border-[#E4C766]/30 bg-[#FFF5D6]/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.28em] text-[#FFF5D6]">{portalLabel}</p>
              <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-[#FAF7F0] sm:text-4xl">{title}</h1>
              <p className="mt-3 text-sm leading-7 text-[#EAF6EF] sm:text-base">{description}</p>
            </div>
            {canCreate ? (
              <button
                type="button"
                onClick={openCreate}
                className="inline-flex items-center justify-center gap-2 self-start rounded-2xl bg-[#FFF5D6] px-4 py-2 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC] lg:self-auto"
              >
                <Plus size={18} />
                {createButtonLabel}
              </button>
            ) : null}
          </div>
        </section>
      ) : null}

      {!showHeader && canCreate ? (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center justify-center gap-2 rounded-2xl bg-[#FFF5D6] px-4 py-2 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC]"
          >
            <Plus size={18} />
            {createButtonLabel}
          </button>
        </div>
      ) : null}

      {successMessage && (
        <div className="fixed right-6 top-6 z-50 overflow-hidden rounded-[1.25rem] border border-[#E4C766]/35 bg-[linear-gradient(135deg,#0D5C48_0%,#063F32_100%)] px-5 py-4 text-sm font-semibold text-[#FFF5D6] shadow-[0_20px_55px_-28px_rgba(13,59,46,0.55)]">
          <span className="pointer-events-none absolute inset-x-4 top-0 h-px bg-[linear-gradient(90deg,transparent,#E4C766,transparent)]" />
          <span className="relative">{successMessage}</span>
        </div>
      )}
      {editingPlan && (
        <ClientPortal targetId={editModalPortalTargetId}>
          <div onClick={closeEdit} className={editBackdropClassName}>
            <div onClick={(e) => e.stopPropagation()} className={editPanelClassName}>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold uppercase tracking-[0.24em] text-[#0D5C48]">Monthly plan</p>
                <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#063F32]">Edit monthly plan</h2>
              </div>
              <button type="button" onClick={closeEdit} className="rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-3 py-2 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC]">Close</button>
            </div>
            <form onSubmit={handleUpdateSubmit} className="mt-6 space-y-4">
              <div>
                <label className="block text-sm font-semibold text-[#245C4F]">Plan Name</label>
                <input value={editForm.name} onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))} className="mt-2 w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none" />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-semibold text-[#245C4F]">Start Date</label>
                  <input type="date" value={editForm.startDate} onChange={(e) => setEditForm((p) => ({ ...p, startDate: e.target.value }))} className="mt-2 w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none" />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#245C4F]">End Date</label>
                  <input type="date" value={editForm.endDate} onChange={(e) => setEditForm((p) => ({ ...p, endDate: e.target.value }))} className="mt-2 w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none" />
                </div>
              </div>

              <div>
                <label className="block text-sm font-semibold text-[#245C4F]">Upload Images or Videos</label>
                <p className="mt-1 text-xs text-[#245C4F]">Maximum file size: {formatUploadLimit(MAX_IMAGE_BYTES)} per image, {formatUploadLimit(MAX_VIDEO_BYTES)} per video.</p>
                <label className="mt-2 flex cursor-pointer items-center justify-between rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm font-medium text-[#063F32]">
                  <span>{editForm.images.length > 0 ? `${editForm.images.length} file(s) selected` : "Choose files"}</span>
                  <span className="rounded-full bg-[#EAF6EF] px-3 py-1 text-xs font-semibold text-[#0D5C48]">Browse</span>
                  <input type="file" multiple accept="image/*,video/*" className="hidden" onChange={handleEditImageChange} />
                </label>
                {editForm.images.length > 0 && (
                  <div className="mt-3 grid grid-cols-3 gap-3">
                    {editForm.images.map((img, idx) => (
                      <MonthlyPlanMediaTile
                        key={getMediaKey(img, idx)}
                        item={img}
                        index={idx}
                        total={editForm.images.length}
                        onMoveUp={(mediaIdx) => handleEditMoveImage(mediaIdx, -1)}
                        onMoveDown={(mediaIdx) => handleEditMoveImage(mediaIdx, 1)}
                        onRemove={handleEditRemoveImage}
                      />
                    ))}
                  </div>
                )}
              </div>

              {message ? (
                <div className="rounded-2xl border border-rose-200 bg-[linear-gradient(180deg,#FFF6F5_0%,#FDEDEC_100%)] px-4 py-3 text-sm font-medium text-rose-700 shadow-[0_12px_30px_-20px_rgba(190,24,93,0.35)]">
                  {message}
                </div>
              ) : null}

              <div className="flex justify-end gap-3">
                <button type="button" onClick={closeEdit} className="rounded-2xl border px-4 py-2 text-sm">Cancel</button>
                <button type="submit" disabled={saving} className="inline-flex rounded-2xl bg-[#0D5C48] px-4 py-2 text-sm font-semibold text-[#FAF7F0]">{saving ? "Saving..." : "Save changes"}</button>
              </div>
            </form>
          </div>
        </div>
      </ClientPortal>
      )}
      {showCreateModal && canCreate ? (
        <ClientPortal targetId={createModalPortalTargetId}>
          <div onClick={closeCreate} className={createBackdropClassName}>
            <div onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-[2rem] border border-[#2D8A6A]/15 bg-[#FAF7F0] p-5 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.24)] sm:p-6">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.24em] text-[#0D5C48]">Monthly plan</p>
                  <h2 className="mt-2 text-2xl font-semibold tracking-tight text-[#063F32]">Add monthly plan</h2>
                </div>
                <button type="button" onClick={closeCreate} className="rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-3 py-2 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC]">Close</button>
              </div>
              <form onSubmit={handleSubmit} className="mt-6 space-y-6">
                <div className="grid gap-4 lg:grid-cols-2">
                  <div>
                    <label className="block text-sm font-semibold text-[#245C4F]">Plan Name</label>
                    <input type="text" value={form.name} onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))} placeholder="Enter plan name" className="mt-2 w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#C9A227]/20" />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-sm font-semibold text-[#245C4F]">Start Date</label>
                      <input type="date" value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} className="mt-2 w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#C9A227]/20" />
                    </div>
                    <div>
                      <label className="block text-sm font-semibold text-[#245C4F]">End Date</label>
                      <input type="date" value={form.endDate} onChange={(e) => setForm((p) => ({ ...p, endDate: e.target.value }))} className="mt-2 w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#C9A227]/20" />
                    </div>
                  </div>
                </div>
                <div>
                  <label className="block text-sm font-semibold text-[#245C4F]">Upload Images or Videos</label>
                  <p className="mt-1 text-xs text-[#245C4F]">Maximum file size: {formatUploadLimit(MAX_IMAGE_BYTES)} per image, {formatUploadLimit(MAX_VIDEO_BYTES)} per video.</p>
                  <label className="mt-2 flex cursor-pointer items-center justify-between rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm font-medium text-[#063F32] transition hover:border-[#2D8A6A] hover:bg-white">
                    <span>{form.images.length > 0 ? `${form.images.length} file(s) selected` : "Choose files"}</span>
                    <span className="rounded-full bg-[#EAF6EF] px-3 py-1 text-xs font-semibold text-[#0D5C48]">Browse</span>
                    <input type="file" multiple accept="image/*,video/*" className="hidden" onChange={handleImageChange} />
                  </label>
                </div>
                {form.images.length > 0 && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {form.images.map((img, idx) => (
                      <MonthlyPlanMediaTile
                        key={getMediaKey(img, idx)}
                        item={img}
                        index={idx}
                        total={form.images.length}
                        onMoveUp={(mediaIdx) => handleMoveImage(mediaIdx, -1)}
                        onMoveDown={(mediaIdx) => handleMoveImage(mediaIdx, 1)}
                        onRemove={handleRemoveImage}
                      />
                    ))}
                  </div>
                )}
                {message ? (
                  <div className="rounded-2xl border border-rose-200 bg-[linear-gradient(180deg,#FFF6F5_0%,#FDEDEC_100%)] px-4 py-3 text-sm font-medium text-rose-700 shadow-[0_12px_30px_-20px_rgba(190,24,93,0.35)]">
                    {message}
                  </div>
                ) : null}
                <div className="flex justify-end gap-3">
                  <button type="button" onClick={closeCreate} className="rounded-2xl border px-4 py-2 text-sm">Cancel</button>
                  <button type="submit" disabled={saving} className="inline-flex rounded-2xl bg-[#0D5C48] px-5 py-3 text-sm font-semibold text-[#FAF7F0] transition hover:bg-[#063F32]">
                    {saving ? "Saving..." : "Save Plan"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ClientPortal>
      ) : null}
      <section className="rounded-2xl border border-[#2D8A6A]/15 bg-white py-6 px-0 shadow-[0_20px_70px_-36px_rgba(13,59,46,0.18)] backdrop-blur-xl">
          <span className="mb-2 block text-sm font-semibold text-[#245C4F] px-6">Search</span>
        <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_240px] px-6">
          <input
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search plans..."
            className="w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#C9A227]/20"
          />
          <select
            value={filterMonth}
            onChange={(e) => {
              setFilterMonth(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#C9A227]/20"
          >
            <option value="">All months</option>
            {months.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </select>
        </div>

        <h3 className="text-sm font-semibold text-[#063F32] px-6">Plans</h3>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-[#F1EADC]">
            <thead className="bg-[linear-gradient(180deg,#FAF7F0_0%,#F1EADC_100%)]">
              <tr className="text-left text-xs font-semibold uppercase tracking-[0.18em] text-[#0D5C48]">
                <th className="px-6 py-4">Name</th>
                <th className="px-6 py-4">Start</th>
                <th className="px-6 py-4">End</th>
                <th className="px-6 py-4">Images</th>
                {canCreate ? <th className="px-6 py-4">Actions</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F1EADC] bg-[#FFFEFB]">
              {paginatedPlans.map((row, index) => (
                <tr key={row.id} className={`align-top ${index % 2 === 0 ? "" : ""}`}>
                  <td className="px-6 py-5 text-sm text-[#063F32]">{row.name}</td>
                  <td className="px-6 py-5 text-sm text-[#245C4F]">{formatDate(row.start_date || row.startDate)}</td>
                  <td className="px-6 py-5 text-sm text-[#245C4F]">{formatDate(row.end_date || row.endDate)}</td>
                  <td className="px-6 py-5">
                    <div className="flex flex-wrap gap-2">
                      {(Array.isArray(row.image_urls) ? row.image_urls : []).map((img, i) => (
                          <button key={i} onClick={() => setPreviewImage(img)} className="inline-block hover:opacity-80 transition">
                            {!showTableMediaPreviews ? (
                              <MonthlyPlanLightMediaTile item={img} index={i} />
                            ) : isVideoSource(img) ? (
                              <video
                                src={buildPreviewUrl(img)}
                                className="h-10 w-10 rounded object-cover cursor-pointer"
                                muted
                                playsInline
                                preload="none"
                              />
                            ) : (
                              <img src={buildPreviewUrl(img)} alt={`img-${i}`} loading="lazy" decoding="async" className="h-10 w-10 rounded object-cover cursor-pointer" />
                            )}
                          </button>
                        ))}
                    </div>
                  </td>
                  {canCreate ? (
                    <td className="px-6 py-5">
                      <button type="button" onClick={() => openEdit(row)} className="rounded-xl border px-3 py-2 text-xs font-semibold transition border-[#2D8A6A]/20 bg-[#FAF7F0] text-[#063F32] hover:bg-[#F1EADC]">Edit</button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {visiblePlans.length > PAGE_SIZE ? (
          <PaginationControls
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={visiblePlans.length}
            onPageChange={(nextPage) => setPage(Math.min(Math.max(1, nextPage), totalPages))}
          />
        ) : null}
      </section>
      {previewImage && (
        <ClientPortal>
          <div onClick={() => setPreviewImage("")} className="fixed inset-0 z-[9999] flex items-start justify-center overflow-y-auto bg-[#063F32]/80 px-4 py-6 backdrop-blur-sm">
            <div onClick={(e) => e.stopPropagation()} className="mx-auto mt-6 w-full max-w-4xl rounded-[2rem] border border-[#2D8A6A]/15 bg-white p-4 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.22)] sm:p-6 max-h-[90vh] overflow-auto">
            <div className="flex items-start justify-between mb-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-[#C9A227]">Monthly Plan</p>
                <h3 className="mt-1 text-lg font-semibold text-[#063F32]">
                  {isVideoSource(previewImage) ? "Plan Video" : "Plan Image"}
                </h3>
              </div>
              <button onClick={() => setPreviewImage("")} className="rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-3 py-1 text-lg font-semibold text-[#063F32] transition hover:bg-[#F1EADC]">×</button>
            </div>
            <div className="overflow-hidden rounded-xl border border-[#2D8A6A]/15 bg-[#FAF7F0]">
              {isVideoSource(previewImage) ? (
                <video src={buildPreviewUrl(previewImage)} className="w-full h-auto max-h-[80vh] object-contain" controls playsInline />
              ) : (
                <img src={buildPreviewUrl(previewImage)} alt="preview" className="w-full h-auto max-h-[80vh] object-contain" />
              )}
            </div>
          </div>
        </div>
      </ClientPortal>
      )}
    </div>
  );
}



