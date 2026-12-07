"use client";

import { useEffect, useMemo, useState } from "react";
import { Edit2, ExternalLink, Link2, Plus, Search, Trash2, X } from "lucide-react";
import ClientPortal from "@/components/shared/ClientPortal";
import PaginationControls from "@/components/teacher/PaginationControls";

const EMPTY_LINK_ROW = () => ({ label: "", url: "" });

function getLinkDisplayText(link, index) {
  const label = String(link?.label || "").trim();
  if (label) return label;
  const url = String(link?.url || "").trim();
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./i, "") || `Link ${index + 1}`;
  } catch {
    return url || `Link ${index + 1}`;
  }
}

export default function EventMaterialPageShell({
  portalLabel = "Coordinator portal",
  title = "Add Event Links",
  description = "Add event details and attach multiple resource links for easy access.",
  portalTargetId = "coordinator-page-portal-root",
  apiPath = "/api/coordinator/event-materials",
  buttonLabel = "Add Event Links",
  recordHeading = "Event Links Records",
  searchPlaceholder = "Search by event name, description, or link...",
  loadingMessage = "Loading event materials...",
  emptyMessage = "No event materials found.",
  addModalTitle = "Add Event Links",
  editModalTitle = "Edit Event Links",
  modalDescription = "Enter event name, description, and add one or more links.",
  nameLabel = "Event Name",
  namePlaceholder = "e.g., Annual Science Exhibition",
  viewEyebrow = "Event Links",
  deleteModalTitle = "Delete Event Links",
  deleteConfirmText = "Are you sure you want to permanently delete this event links record?",
  loadErrorMessage = "Unable to load event materials.",
  saveErrorMessage = "Unable to save event material.",
  deleteErrorMessage = "Unable to delete event links record.",
  addedSuccessMessage = "Event material added successfully.",
  updatedSuccessMessage = "Event material updated successfully.",
  deletedSuccessMessage = "Event links record deleted successfully.",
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

  const [form, setForm] = useState({
    name: "",
    description: "",
    links: [EMPTY_LINK_ROW()],
  });

  async function fetchRecords(targetPath, fallbackError) {
    const response = await fetch(targetPath, { cache: "no-store" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.message || fallbackError);
    }
    return Array.isArray(data?.items) ? data.items : [];
  }

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const nextItems = await fetchRecords(apiPath, loadErrorMessage);
      setItems(nextItems);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : loadErrorMessage);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;

    async function loadInitial() {
      try {
        const nextItems = await fetchRecords(apiPath, loadErrorMessage);
        if (!active) return;
        setItems(nextItems);
      } catch (loadError) {
        if (!active) return;
        setError(loadError instanceof Error ? loadError.message : loadErrorMessage);
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadInitial();
    return () => {
      active = false;
    };
  }, [apiPath, loadErrorMessage]);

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
      const inLinks = (Array.isArray(item.links) ? item.links : []).some(
        (link) =>
          String(link?.label || "").toLowerCase().includes(query) ||
          String(link?.url || "").toLowerCase().includes(query)
      );
      return inName || inDesc || inLinks;
    });
  }, [items, search]);

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visibleItems = useMemo(() => {
    const startIndex = (safePage - 1) * pageSize;
    return filteredItems.slice(startIndex, startIndex + pageSize);
  }, [filteredItems, safePage]);

  function resetForm() {
    setForm({
      name: "",
      description: "",
      links: [EMPTY_LINK_ROW()],
    });
    setEditingItem(null);
    setModalError("");
  }

  function openAddModal() {
    resetForm();
    setShowAddModal(true);
  }

  function openEditModal(item) {
    const itemLinks = Array.isArray(item?.links) && item.links.length
      ? item.links.map((link) => ({ label: link?.label || "", url: link?.url || "" }))
      : [EMPTY_LINK_ROW()];
    setEditingItem(item);
    setForm({
      name: item?.name || "",
      description: item?.description || "",
      links: itemLinks,
    });
    setModalError("");
    setShowAddModal(true);
  }

  function updateLinkRow(index, key, value) {
    setForm((current) => ({
      ...current,
      links: current.links.map((row, idx) => (idx === index ? { ...row, [key]: value } : row)),
    }));
  }

  function addLinkRow() {
    setForm((current) => ({
      ...current,
      links: [...current.links, EMPTY_LINK_ROW()],
    }));
  }

  function removeLinkRow(index) {
    setForm((current) => {
      if (current.links.length <= 1) {
        return { ...current, links: [EMPTY_LINK_ROW()] };
      }
      return {
        ...current,
        links: current.links.filter((_, idx) => idx !== index),
      };
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setModalError("");

    const trimmedName = form.name.trim();
    const cleanedLinks = form.links
      .map((row) => ({ label: String(row.label || "").trim(), url: String(row.url || "").trim() }))
      .filter((row) => row.url || row.label);

    if (!trimmedName) {
      setModalError(`${nameLabel} is required.`);
      return;
    }
    if (!cleanedLinks.length) {
      setModalError("Please add at least one link.");
      return;
    }

    setSubmitting(true);
    try {
      const method = editingItem ? "PATCH" : "POST";
      const payload = editingItem
        ? { id: editingItem.id, name: trimmedName, description: form.description.trim(), links: cleanedLinks }
        : { name: trimmedName, description: form.description.trim(), links: cleanedLinks };

      const response = await fetch(apiPath, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || saveErrorMessage);
      }

      setShowAddModal(false);
      resetForm();
      setMessage(data?.message || (editingItem ? updatedSuccessMessage : addedSuccessMessage));
      await loadData();
    } catch (submitError) {
      setModalError(submitError instanceof Error ? submitError.message : saveErrorMessage);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!deleteTargetId) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(apiPath, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: deleteTargetId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.message || deleteErrorMessage);
      }
      setShowDeleteModal(false);
      setDeleteTargetId(null);
      setMessage(data?.message || deletedSuccessMessage);
      await loadData();
    } catch (deleteError) {
      setError(deleteError instanceof Error ? deleteError.message : deleteErrorMessage);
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
              {buttonLabel}
            </button>
          </div>
        </section>

        {error ? <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div> : null}
        {message ? <div className="rounded-2xl border border-[#2D8A6A]/15 bg-[#EAF6EF] p-4 text-sm text-[#0D5C48]">{message}</div> : null}

        <section className="rounded-[2rem] border border-[#2D8A6A]/15 bg-[linear-gradient(180deg,rgba(255,255,255,0.96)_0%,rgba(250,247,240,0.98)_100%)] shadow-[0_20px_70px_-36px_rgba(13,59,46,0.18)] backdrop-blur-xl">
          <div className="border-b border-[#2D8A6A]/10 px-6 py-5">
            <h2 className="text-xl font-semibold text-[#063F32]">{recordHeading}</h2>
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
                  placeholder={searchPlaceholder}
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
                  <th className="whitespace-nowrap px-6 py-4">Links</th>
                  <th className="whitespace-nowrap px-6 py-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1EADC]">
                {visibleItems.length ? (
                  visibleItems.map((item) => {
                    const links = Array.isArray(item.links) ? item.links : [];
                    return (
                      <tr key={item.id}>
                        <td className="px-6 py-4 font-semibold text-[#063F32]">{item.name}</td>
                        <td className="max-w-xs px-6 py-4 text-[#245C4F]">
                          <p className="line-clamp-2 whitespace-pre-wrap">{item.description || "-"}</p>
                        </td>
                        <td className="px-6 py-4">
                          <div className="flex flex-wrap gap-2">
                            {links.slice(0, 3).map((link, idx) => (
                              <a
                                key={`${item.id}-link-${idx}`}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={link.url}
                                className="inline-flex max-w-[180px] items-center gap-1.5 rounded-xl border border-[#2D8A6A]/20 bg-white px-3 py-1.5 text-xs font-semibold text-[#0D5C48] transition hover:bg-[#FAF7F0]"
                              >
                                <Link2 size={13} className="shrink-0" />
                                <span className="truncate">{getLinkDisplayText(link, idx)}</span>
                                <ExternalLink size={12} className="shrink-0 opacity-70" />
                              </a>
                            ))}
                            {links.length > 3 ? (
                              <span className="inline-flex items-center rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-2.5 py-1.5 text-xs font-semibold text-[#063F32]">
                                +{links.length - 3}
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
                      {loading ? loadingMessage : emptyMessage}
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
                  <h3 className="text-2xl font-semibold text-[#063F32]">{editingItem ? editModalTitle : addModalTitle}</h3>
                  <p className="mt-1 text-sm text-[#245C4F]">{modalDescription}</p>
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
                  <span className="mb-2 block text-sm font-medium text-[#245C4F]">{nameLabel} *</span>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))}
                    placeholder={namePlaceholder}
                    className="w-full rounded-2xl border border-[#2D8A6A]/20 bg-white px-4 py-3 text-sm text-[#063F32] outline-none transition focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#FFF5D6]"
                    required
                  />
                </label>

                <label className="block">
                  <span className="mb-2 block text-sm font-medium text-[#245C4F]">Description</span>
                  <textarea
                    value={form.description}
                    onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                    placeholder="Details, notes, or instructions..."
                    className="min-h-[96px] w-full rounded-2xl border border-[#2D8A6A]/20 bg-white px-4 py-3 text-sm text-[#063F32] outline-none transition focus:border-[#2D8A6A] focus:ring-4 focus:ring-[#FFF5D6]"
                  />
                </label>

                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-sm font-medium text-[#245C4F]">Links *</span>
                    <button
                      type="button"
                      onClick={addLinkRow}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D8A6A]/20 bg-white px-3 py-1.5 text-xs font-semibold text-[#0D5C48] transition hover:bg-[#EAF6EF]"
                    >
                      <Plus size={14} />
                      Add Link
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {form.links.map((row, index) => (
                      <div key={`link-row-${index}`} className="grid gap-2 rounded-2xl border border-[#2D8A6A]/15 bg-white p-3 sm:grid-cols-[160px_1fr_auto]">
                        <input
                          type="text"
                          value={row.label}
                          onChange={(event) => updateLinkRow(index, "label", event.target.value)}
                          placeholder="Label (optional)"
                          className="w-full rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-3 py-2 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:bg-white"
                        />
                        <input
                          type="text"
                          value={row.url}
                          onChange={(event) => updateLinkRow(index, "url", event.target.value)}
                          placeholder="https://..."
                          className="w-full rounded-xl border border-[#2D8A6A]/20 bg-[#FAF7F0] px-3 py-2 text-sm text-[#063F32] outline-none focus:border-[#2D8A6A] focus:bg-white"
                          required={index === 0}
                        />
                        <button
                          type="button"
                          onClick={() => removeLinkRow(index)}
                          aria-label={`Remove link ${index + 1}`}
                          className="inline-flex items-center justify-center rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-rose-600 transition hover:bg-rose-100"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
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
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#C9A227]">{viewEyebrow}</p>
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

              <h4 className="mb-3 text-sm font-semibold uppercase tracking-wider text-[#0D5C48]">Attached Links</h4>
              <div className="space-y-2.5">
                {(Array.isArray(viewingItem.links) ? viewingItem.links : []).map((link, idx) => (
                  <div
                    key={`view-link-${idx}`}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-[#2D8A6A]/15 bg-white p-4 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#063F32]">{getLinkDisplayText(link, idx)}</p>
                      <p className="mt-0.5 truncate text-xs text-[#245C4F]">{link.url}</p>
                    </div>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#FFF5D6] px-4 py-2 text-xs font-semibold text-[#063F32] transition hover:bg-[#E4C766]"
                    >
                      Open Link
                      <ExternalLink size={14} />
                    </a>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </ClientPortal>
      ) : null}

      {showDeleteModal ? (
        <ClientPortal targetId={portalTargetId}>
          <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#063F32]/45 px-4 py-8 backdrop-blur-sm">
            <div className="w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-[2rem] border border-[#2D8A6A]/15 bg-[#FAF7F0] p-5 shadow-[0_24px_80px_-36px_rgba(13,59,46,0.24)]">
              <h3 className="text-lg font-semibold text-[#063F32]">{deleteModalTitle}</h3>
              <p className="mt-3 text-sm text-[#245C4F]">{deleteConfirmText}</p>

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
