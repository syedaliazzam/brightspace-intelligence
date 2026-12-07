/* eslint-disable @next/next/no-img-element */
"use client";

import { useEffect, useMemo, useState } from "react";
import { Edit2, ExternalLink, File as FileIcon, FileImage, FileVideo, Plus, Search, Trash2, X } from "lucide-react";
import ClientPortal from "@/components/shared/ClientPortal";
import PaginationControls from "@/components/teacher/PaginationControls";
import { ACTIVITIES_VIDEO_MAX_BYTES, STORAGE_SAFE_UPLOAD_MAX_BYTES, formatUploadLimit } from "@/lib/uploadLimits";

const IMAGE_EXT_PATTERN = /\.(png|jpe?g|webp|gif|bmp|svg|avif)(\?.*)?$/i;
const VIDEO_EXT_PATTERN = /\.(mp4|webm|ogg|mov|m4v|avi|mkv)(\?.*)?$/i;

function buildPreviewUrl(value) {
  const text = String(value || "").trim();
  if (!text) return "";
  if (/^https?:\/\//i.test(text) || text.startsWith("blob:") || text.startsWith("data:")) return text;
  return `/api/file-preview?path=${encodeURIComponent(text)}`;
}

function isBrowserFile(value) {
  return typeof globalThis !== "undefined" && typeof globalThis.File !== "undefined" && value instanceof globalThis.File;
}

function getMediaFileType(item) {
  if (isBrowserFile(item)) {
    const mime = String(item.type || "").toLowerCase();
    if (mime.startsWith("video/") || VIDEO_EXT_PATTERN.test(item.name || "")) return "video";
    if (mime.startsWith("image/") || IMAGE_EXT_PATTERN.test(item.name || "")) return "image";
    return "other";
  }
  const explicit = String(item?.fileType || "").toLowerCase();
  if (explicit === "video" || explicit === "image") return explicit;
  const pathOrName = String(typeof item === "string" ? item : item?.path || item?.url || item?.originalName || "");
  if (VIDEO_EXT_PATTERN.test(pathOrName)) return "video";
  if (IMAGE_EXT_PATTERN.test(pathOrName)) return "image";
  return "image";
}

function getMediaFileIcon(fileType) {
  if (fileType === "video") return <FileVideo className="shrink-0 text-purple-500" size={16} />;
  if (fileType === "image") return <FileImage className="shrink-0 text-blue-500" size={16} />;
  return <FileIcon className="shrink-0 text-gray-500" size={16} />;
}

async function uploadActivityMedia(file) {
  if (!isBrowserFile(file)) {
    throw new Error("Please select a valid image or video file.");
  }
  const fileType = getMediaFileType(file);
  if (fileType === "other") {
    throw new Error(`"${file.name}" is not a valid image or video file.`);
  }

  const maxBytes = fileType === "video" ? ACTIVITIES_VIDEO_MAX_BYTES : STORAGE_SAFE_UPLOAD_MAX_BYTES;
  if (file.size > maxBytes) {
    throw new Error(
      fileType === "video"
        ? `"${file.name}" exceeds the ${formatUploadLimit(ACTIVITIES_VIDEO_MAX_BYTES)} video limit.`
        : `"${file.name}" exceeds the ${formatUploadLimit(STORAGE_SAFE_UPLOAD_MAX_BYTES)} image limit.`
    );
  }

  const prepareResponse = await fetch("/api/coordinator/activities/upload-url", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name || "activity-media",
      contentType: file.type || "application/octet-stream",
      fileSize: file.size || 0,
    }),
  });
  const prepareData = await prepareResponse.json().catch(() => ({}));
  if (!prepareResponse.ok) {
    throw new Error(prepareData?.message || "Unable to prepare upload.");
  }

  const uploadResponse = await fetch(prepareData.signedUrl, {
    method: "PUT",
    headers: {
      "Content-Type": file.type || "application/octet-stream",
    },
    body: file,
  });

  if (!uploadResponse.ok) {
    const text = await uploadResponse.text().catch(() => "");
    if (
      uploadResponse.status === 413 ||
      /EntityTooLarge|Payload too large|object exceeded the maximum allowed size/i.test(text)
    ) {
      throw new Error(`"${file.name}" exceeds storage limit (${formatUploadLimit(maxBytes)}).`);
    }
    throw new Error(text || "Unable to upload file.");
  }

  return {
    path: prepareData.path,
    originalName: file.name || (fileType === "video" ? "Activity Video" : "Activity Image"),
    fileType: prepareData.fileType || fileType,
  };
}

export default function ActivitiesPageShell({
  portalLabel = "Coordinator portal",
  title = "Add Activities",
  description = "Add activity details and upload multiple activity images or videos.",
  portalTargetId = "coordinator-page-portal-root",
}) {
  const pageSize = 7;
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [modalError, setModalError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);

  const [showAddModal, setShowAddModal] = useState(false);
  const [showViewModal, setShowViewModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const [editingItem, setEditingItem] = useState(null);
  const [viewingItem, setViewingItem] = useState(null);
  const [deleteTargetId, setDeleteTargetId] = useState(null);

  const [form, setForm] = useState({ name: "", description: "" });
  const [existingImages, setExistingImages] = useState([]);
  const [selectedFiles, setSelectedFiles] = useState([]);

  async function fetchActivities() {
    const response = await fetch("/api/coordinator/activities", { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.message || "Unable to load activities.");
    }
    return Array.isArray(data?.items) ? data.items : [];
  }

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const nextItems = await fetchActivities();
      setItems(nextItems);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load activities.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      try {
        const nextItems = await fetchActivities();
        if (!active) return;
        setItems(nextItems);
      } catch (loadError) {
        if (!active) return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load activities.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitial();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(() => setMessage(""), 3500);
    return () => window.clearTimeout(timer);
  }, [message]);

  const filteredItems = useMemo(() => {
    const query = search.trim().toLowerCase();
    return items.filter((item) => {
      if (!query) return true;
      const inName = String(item.name || "").toLowerCase().includes(query);
      const inDesc = String(item.description || "").toLowerCase().includes(query);
      return inName || inDesc;
    });
  }, [items, search]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleItems = useMemo(() => {
    const startIndex = (safePage - 1) * pageSize;
    return filteredItems.slice(startIndex, startIndex + pageSize);
  }, [filteredItems, safePage]);

  function resetForm() {
    setForm({ name: "", description: "" });
    setExistingImages([]);
    setSelectedFiles([]);
    setEditingItem(null);
    setModalError("");
  }

  function openAddModal() {
    resetForm();
    setShowAddModal(true);
  }

  function openEditModal(item) {
    setEditingItem(item);
    setForm({
      name: item?.name || "",
      description: item?.description || "",
    });
    setExistingImages(Array.isArray(item?.images) ? item.images : []);
    setSelectedFiles([]);
    setModalError("");
    setShowAddModal(true);
  }

  function handleFilesSelected(event) {
    const files = Array.from(event.target.files || []);
    event.target.value = "";
    if (!files.length) return;

    const validFiles = [];
    let rejectionMessage = "";

    for (const file of files) {
      const fileType = getMediaFileType(file);
      if (fileType === "other") {
        rejectionMessage = `"${file.name}" is not a valid image or video file.`;
        continue;
      }
      const maxBytes = fileType === "video" ? ACTIVITIES_VIDEO_MAX_BYTES : STORAGE_SAFE_UPLOAD_MAX_BYTES;
      if (file.size > maxBytes) {
        rejectionMessage =
          fileType === "video"
            ? `"${file.name}" is too large. Max video size is ${formatUploadLimit(ACTIVITIES_VIDEO_MAX_BYTES)}.`
            : `"${file.name}" is too large. Max image size is ${formatUploadLimit(STORAGE_SAFE_UPLOAD_MAX_BYTES)}.`;
        continue;
      }
      validFiles.push(file);
    }

    setModalError(rejectionMessage);
    if (validFiles.length) {
      setSelectedFiles((current) => [...current, ...validFiles]);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setModalError("");

    const trimmedName = form.name.trim();
    if (!trimmedName) {
      setModalError("Activity name is required.");
      return;
    }
    if (!existingImages.length && !selectedFiles.length) {
      setModalError("Please attach at least one image or video.");
      return;
    }

    setSubmitting(true);
    try {
      const uploadedMedia = [];
      for (const file of selectedFiles) {
        uploadedMedia.push(await uploadActivityMedia(file));
      }

      const finalImages = [...existingImages, ...uploadedMedia];
      const method = editingItem ? "PATCH" : "POST";
      const payload = editingItem
        ? { id: editingItem.id, name: trimmedName, description: form.description.trim(), images: finalImages }
        : { name: trimmedName, description: form.description.trim(), images: finalImages };

      const response = await fetch("/api/coordinator/activities", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || "Unable to save activity.");
      }

      setShowAddModal(false);
      resetForm();
      setMessage(data?.message || (editingItem ? "Activity updated successfully." : "Activity added successfully."));
      await loadData();
    } catch (submitError) {
      setModalError(submitError instanceof Error ? submitError.message : "Unable to save activity.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTargetId) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch("/api/coordinator/activities", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleteTargetId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || "Unable to delete activity.");
      }
      setShowDeleteModal(false);
      setDeleteTargetId(null);
      setMessage(data?.message || "Activity deleted successfully.");
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : "Unable to delete activity.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div id={portalTargetId} className="relative min-h-screen bg-[#FAF7F0]">
      <div className="relative mx-auto max-w-7xl space-y-6 px-4 py-4 sm:px-6 lg:px-8">
        <section className="relative overflow-hidden rounded-[2rem] border border-[#2D8A6A]/15 bg-[linear-gradient(135deg,rgba(13,59,46,0.98),rgba(13,92,72,0.94))] p-6 text-[#FAF7F0] shadow-[0_24px_80px_-36px_rgba(13,59,46,0.32)] sm:p-8">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
            <div className="max-w-4xl">
              <p className="inline-flex rounded-full border border-[#E4C766]/30 bg-[#FFF5D6]/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.28em] text-[#FFF5D6]">
                {portalLabel}
              </p>
              <h1 className="mt-4 font-display text-3xl font-bold tracking-tight text-[#FAF7F0] sm:text-4xl">{title}</h1>
              <p className="mt-3 text-sm leading-7 text-[#EAF6EF] sm:text-base">{description}</p>
            </div>
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-2 self-start rounded-2xl bg-[#FFF5D6] px-4 py-2 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC] lg:self-auto"
            >
              <Plus size={18} />
              Add Activities
            </button>
          </div>
        </section>

        {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div> : null}
        {message ? <div className="rounded-2xl border border-[#2D8A6A]/15 bg-[#EAF6EF] p-4 text-sm text-[#0D5C48]">{message}</div> : null}

        <section className="rounded-[2rem] border border-[#2D8A6A]/15 bg-[linear-gradient(180deg,rgba(255,255,255,0.96)_0%,rgba(250,247,240,0.98)_100%)] shadow-[0_20px_70px_-36px_rgba(13,59,46,0.18)] backdrop-blur-xl">
          <div className="border-b border-[#2D8A6A]/10 px-6 py-5">
            <h2 className="text-xl font-semibold text-[#063F32]">Activities Records</h2>
          </div>

          <div className="border-b border-[#2D8A6A]/10 px-6 py-5">
            <div className="relative">
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#0D5C48]">Search</p>
              <div className="relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#0D5C48]/70" />
                <input
                  type="text"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setPage(1);
                  }}
                  placeholder="Search by activity name or description..."
                  className="w-full rounded-2xl border border-[#2D8A6A]/20 bg-white py-3 pl-10 pr-4 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A]"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-sm">
              <thead className="bg-[linear-gradient(180deg,#FAF7F0_0%,#F1EADC_100%)] text-xs uppercase tracking-[0.18em] text-[#0D5C48]">
                <tr>
                  <th className="whitespace-nowrap px-6 py-4">Name</th>
                  <th className="whitespace-nowrap px-6 py-4">Description</th>
                  <th className="whitespace-nowrap px-6 py-4">Media</th>
                  <th className="whitespace-nowrap px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EADC]">
                {visibleItems.length ? (
                  visibleItems.map((item) => {
                    const mediaList = Array.isArray(item.images) ? item.images : [];
                    return (
                      <tr key={item.id}>
                        <td className="px-6 py-4 font-semibold text-[#063F32]">{item.name}</td>
                        <td className="max-w-xs px-6 py-4 text-[#245C4F]">
                          <p className="line-clamp-2 whitespace-pre-wrap">{item.description || "-"}</p>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap gap-2">
                            {mediaList.slice(0, 3).map((media, idx) => {
                              const mediaPath = typeof media === "string" ? media : media?.path || media?.url || "";
                              const mediaType = getMediaFileType(media);
                              const mediaName = typeof media === "string"
                                ? (mediaType === "video" ? "Activity Video" : "Activity Image")
                                : media?.originalName || (mediaType === "video" ? "Activity Video" : "Activity Image");
                              const previewUrl = buildPreviewUrl(mediaPath);
                              return (
                                <a
                                  key={`${item.id}-media-${idx}`}
                                  href={previewUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={mediaName}
                                  className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] transition-opacity hover:opacity-80"
                                >
                                  {getMediaFileIcon(mediaType)}
                                </a>
                              );
                            })}
                            {mediaList.length > 3 ? (
                              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] text-xs font-semibold text-[#063F32]">
                                +{mediaList.length - 3}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setViewingItem(item);
                                setShowViewModal(true);
                              }}
                              className="inline-flex items-center justify-center rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-3 py-2 text-xs font-semibold text-[#063F32] transition hover:bg-[#F1EADC]"
                            >
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label={`Edit ${item.name}`}
                              className="rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] p-2 text-[#063F32] transition hover:bg-[#F1EADC]"
                            >
                              <Edit2 size={16} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setDeleteTargetId(item.id);
                                setShowDeleteModal(true);
                              }}
                              aria-label={`Delete ${item.name}`}
                              className="rounded-xl border border-rose-200 bg-rose-50 p-2 text-rose-600 transition hover:bg-rose-100"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td className="px-6 py-10 text-center text-[#245C4F]" colSpan="4">
                      {loading ? "Loading activities..." : "No activities found."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {filteredItems.length > pageSize ? (
            <PaginationControls page={safePage} pageSize={pageSize} totalItems={filteredItems.length} onPageChange={setPage} />
          ) : null}
        </section>
      </div>

      {showAddModal ? (
        <ClientPortal targetId={portalTargetId}>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#063F32]/45 px-4 py-8 backdrop-blur-sm">
            <div className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-[2rem] border border-[#2D8A6A]/15 bg-[#FAF7F0] p-5 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.24)] sm:p-6">
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-2xl font-semibold text-[#063F32]">{editingItem ? "Edit Activities" : "Add Activities"}</h3>
                  <p className="mt-1 text-sm text-[#245C4F]">Enter activity name, description, and attach one or more images or videos.</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddModal(false);
                    resetForm();
                  }}
                  className="rounded-xl border border-[#2D8A6A]/20 bg-white p-2 text-[#063F32] transition hover:bg-[#F1EADC]"
                  aria-label="Close modal"
                >
                  <X size={18} />
                </button>
              </div>

              {modalError ? <div className="mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{modalError}</div> : null}

              <form className="space-y-4" onSubmit={handleSubmit}>
                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[#245C4F]">Activity Name *</span>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                    placeholder="e.g., Science Activity Week"
                    className="w-full rounded-2xl border border-[#2D8A6A]/20 bg-white px-4 py-3 text-sm text-[#063F32] outline-none transition focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#FFF5D6]"
                    required
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[#245C4F]">Description</span>
                  <textarea
                    value={form.description}
                    onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                    placeholder="Activity details, notes, or instructions..."
                    className="min-h-[96px] w-full rounded-2xl border border-[#2D8A6A]/20 bg-white px-4 py-3 text-sm text-[#063F32] outline-none transition focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#FFF5D6]"
                  />
                </label>

                <div>
                  <span className="mb-2 block text-sm font-medium text-[#245C4F]">Images / Videos *</span>
                  <label className="flex cursor-pointer items-center justify-center rounded-2xl border-2 border-dashed border-[#2D8A6A]/30 bg-white px-4 py-6 transition hover:border-[#2D8A6A]/50 hover:bg-[#FAF7F0]/60 focus-within:border-[#2D8A6A] focus-within:ring-4 focus-within:ring-[#FFF5D6]">
                    <div className="text-center">
                      <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-[#0D5C48]/10 text-[#0D5C48]">
                        <Plus size={20} />
                      </div>
                      <span className="text-sm font-semibold text-[#063F32]">Click to upload images or videos</span>
                      <p className="mt-1 text-xs text-[#245C4F]">
                        Images max {formatUploadLimit(STORAGE_SAFE_UPLOAD_MAX_BYTES)}, Videos max {formatUploadLimit(ACTIVITIES_VIDEO_MAX_BYTES)}. Attach multiple files if needed.
                      </p>
                    </div>
                    <input
                      type="file"
                      multiple
                      accept="image/*,video/*"
                      onChange={handleFilesSelected}
                      className="hidden"
                    />
                  </label>

                  {(existingImages.length > 0 || selectedFiles.length > 0) ? (
                    <div className="mt-3 space-y-2">
                      <p className="text-xs font-semibold text-[#063F32]">Attached Files:</p>
                      <ul className="max-h-36 space-y-1.5 overflow-auto rounded-xl bg-white/70 p-2">
                        {existingImages.map((media, idx) => {
                          const mediaPath = typeof media === "string" ? media : media?.path || media?.url || "";
                          const mediaType = getMediaFileType(media);
                          const mediaName = typeof media === "string"
                            ? (mediaType === "video" ? "Activity Video" : "Activity Image")
                            : media?.originalName || (mediaType === "video" ? "Activity Video" : "Activity Image");
                          return (
                            <li
                              key={`ex-${idx}-${mediaPath}`}
                              className="flex items-center justify-between rounded-lg border border-[#2D8A6A]/10 bg-white p-2 text-xs text-[#245C4F]"
                            >
                              <div className="flex items-center gap-2 truncate">
                                {getMediaFileIcon(mediaType)}
                                <span className="truncate">{mediaName}</span>
                              </div>
                              <button
                                type="button"
                                onClick={() => setExistingImages((current) => current.filter((_, itemIdx) => itemIdx !== idx))}
                                aria-label={`Remove ${mediaName}`}
                                className="p-1 text-rose-500 transition hover:text-rose-700"
                              >
                                <Trash2 size={13} />
                              </button>
                            </li>
                          );
                        })}
                        {selectedFiles.map((file, idx) => (
                          <li
                            key={`sel-${idx}-${file.name}-${file.size}`}
                            className="flex items-center justify-between rounded-lg border border-[#E4C766]/30 bg-[#FFF5D6]/40 p-2 text-xs text-[#245C4F]"
                          >
                            <div className="flex items-center gap-2 truncate">
                              {getMediaFileIcon(getMediaFileType(file))}
                              <span className="truncate">{file.name} (New)</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => setSelectedFiles((current) => current.filter((_, fileIdx) => fileIdx !== idx))}
                              aria-label={`Remove ${file.name}`}
                              className="p-1 text-rose-500 transition hover:text-rose-700"
                            >
                              <Trash2 size={13} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>

                <div className="flex gap-3 pt-4">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddModal(false);
                      resetForm();
                    }}
                    className="flex-1 rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC]"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 rounded-2xl bg-[#0D5C48] px-4 py-3 text-sm font-semibold text-[#FAF7F0] transition hover:bg-[#063F32] disabled:opacity-60"
                  >
                    {submitting ? "Saving..." : editingItem ? "Update" : "Add"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ClientPortal>
      ) : null}

      {showViewModal && viewingItem ? (
        <ClientPortal targetId={portalTargetId}>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#063F32]/45 px-4 py-8 backdrop-blur-sm">
            <div className="w-full max-w-2xl max-h-[85vh] overflow-y-auto rounded-[2rem] border border-[#2D8A6A]/15 bg-[#FAF7F0] p-5 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.24)] sm:p-6">
              <div className="mb-6 flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C9A227]">Activity</p>
                  <h3 className="mt-1 text-2xl font-semibold text-[#063F32]">{viewingItem.name}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowViewModal(false)}
                  className="rounded-xl border border-[#2D8A6A]/20 bg-white p-2 text-[#063F32] transition hover:bg-[#F1EADC]"
                  aria-label="Close"
                >
                  <X size={18} />
                </button>
              </div>

              {viewingItem.description ? (
                <div className="mb-6 rounded-2xl border border-[#2D8A6A]/10 bg-white p-4">
                  <p className="mb-1 text-xs font-semibold uppercase tracking-[0.16em] text-[#0D5C48]">Description</p>
                  <p className="whitespace-pre-wrap text-sm text-[#063F32]">{viewingItem.description}</p>
                </div>
              ) : null}

              <h4 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[#0D5C48]">Attached Media</h4>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {(Array.isArray(viewingItem.images) ? viewingItem.images : []).map((media, idx) => {
                  const mediaPath = typeof media === "string" ? media : media?.path || media?.url || "";
                  const mediaType = getMediaFileType(media);
                  const mediaName = typeof media === "string"
                    ? `${mediaType === "video" ? "Video" : "Image"} ${idx + 1}`
                    : media?.originalName || `${mediaType === "video" ? "Video" : "Image"} ${idx + 1}`;
                  const previewUrl = buildPreviewUrl(mediaPath);
                  return (
                    <div key={`view-media-${idx}`} className="flex flex-col rounded-2xl border border-[#2D8A6A]/15 bg-white p-3">
                      <div className="mb-3 h-44 w-full overflow-hidden rounded-xl bg-[#FAF7F0]">
                        {mediaType === "video" ? (
                          <video
                            src={`${previewUrl}#t=0.1`}
                            className="h-full w-full object-contain bg-[#FAF7F0]"
                            controls
                            playsInline
                            preload="metadata"
                          />
                        ) : (
                          <img src={previewUrl} alt={mediaName} loading="lazy" decoding="async" className="h-full w-full object-cover" />
                        )}
                      </div>
                      <p className="mb-3 truncate text-xs font-medium text-[#063F32]" title={mediaName}>{mediaName}</p>
                      <a
                        href={previewUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#FFF5D6] px-3 py-2 text-xs font-semibold text-[#063F32] transition hover:bg-[#E4C766]"
                      >
                        {mediaType === "video" ? "Open Video" : "Open Image"}
                        <ExternalLink size={14} />
                      </a>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </ClientPortal>
      ) : null}

      {showDeleteModal ? (
        <ClientPortal targetId={portalTargetId}>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#063F32]/45 px-4 py-8 backdrop-blur-sm">
            <div className="w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-[2rem] border border-[#2D8A6A]/15 bg-[#FAF7F0] p-5 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.24)]">
              <h3 className="text-lg font-semibold text-[#063F32]">Delete Activity</h3>
              <p className="mt-3 text-sm text-[#245C4F]">Are you sure you want to permanently delete this activity record?</p>

              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setShowDeleteModal(false);
                    setDeleteTargetId(null);
                  }}
                  className="flex-1 rounded-2xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-4 py-3 text-sm font-semibold text-[#063F32] transition hover:bg-[#F1EADC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={submitting}
                  className="flex-1 rounded-2xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
                >
                  {submitting ? "Deleting..." : "Delete"}
                </button>
              </div>
            </div>
          </div>
        </ClientPortal>
      ) : null}
    </div>
  );
}
