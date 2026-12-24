import { FormEvent, Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit2,
  Eye,
  Plus,
  RefreshCw,
  Send,
  Ticket,
  Users
} from "lucide-react";

import api, { apiMessage, unwrapData, voucherAPI } from "../services/api";
import { useAuthStore } from "../store/auth.store";
import { hasPermission } from "../lib/permissions";
import type {
  Customer,
  Voucher,
  VoucherCategory,
  VoucherDetails,
  VoucherStatus,
  VoucherType
} from "../types";

import Drawer from "../components/Drawer";
import Modal from "../components/Modal";
import StatusBadge from "../components/StatusBadge";
import Loading from "../components/Loading";
import FormField from "../components/FormField";
import SearchInput from "../components/SearchInput";
import ErrorBanner from "../components/ErrorBanner";
import ImageUploadField from "../components/ImageUploadField";
import { formatDate, money, resolveImageUrl } from "../lib/format";

const CustomerInsights = lazy(() => import("../components/CustomerInsights"));

const VOUCHER_PAGE_SIZE = 25;

interface VoucherForm {
  code: string;
  name: string;
  description: string;
  type: VoucherType;
  category: VoucherCategory;
  value: string;
  maxRedemptions: string;
  expiresAt: string;
}

const initialForm: VoucherForm = {
  code: "",
  name: "",
  description: "",
  type: "PERCENTAGE",
  category: "OTHER",
  value: "",
  maxRedemptions: "",
  expiresAt: ""
};

interface EditVoucherForm {
  name: string;
  description: string;
  type: VoucherType;
  category: VoucherCategory;
  value: string;
  maxRedemptions: string;
  expiresAt: string;
  status: VoucherStatus;
}

const initialEditForm: EditVoucherForm = {
  name: "",
  description: "",
  type: "PERCENTAGE",
  category: "OTHER",
  value: "",
  maxRedemptions: "",
  expiresAt: "",
  status: "ACTIVE"
};

function formatCategoryLabel(category?: VoucherCategory | null): string {
  if (category === "FOOD") return "Food";
  if (category === "DRINK") return "Drink";
  if (category === "OTHER") return "Other";
  return "—";
}

function formatVoucherTypeValue(voucher: Voucher): string {
  if (voucher.type === "PERCENTAGE") {
    return `${voucher.value ?? 0}% OFF`;
  }
  if (voucher.type === "FIXED_AMOUNT" || voucher.type === "FLAT") {
    return voucher.value != null ? `${money(voucher.value)} Flat` : "Flat";
  }
  return "Free Item";
}

export default function Vouchers() {
  const me = useAuthStore((state) => state.employee);
  const canViewVouchers = hasPermission(me, ["VOUCHER_VIEW", "VOUCHER_MANAGE"]);
  const canCreateVouchers = hasPermission(me, ["VOUCHER_CREATE", "VOUCHER_MANAGE"]);
  const canManageVouchers = hasPermission(me, ["VOUCHER_MANAGE"]);
  const canViewInsights = hasPermission(me, ["DASHBOARD_VIEW", "CUSTOMER_VIEW", "VOUCHER_VIEW"]);

  const [activeTab, setActiveTab] = useState<"vouchers" | "insights">("vouchers");
  const [vouchers, setVouchers] = useState<Voucher[]>([]);
  const [totalVouchers, setTotalVouchers] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [page, setPage] = useState(0);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  // Voucher Management list filters
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<"ALL" | VoucherCategory>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | VoucherStatus>("ALL");

  // Drawers & Modals
  const [drawer, setDrawer] = useState(false);
  const [issue, setIssue] = useState<Voucher | null>(null);
  const [editingVoucher, setEditingVoucher] = useState<Voucher | null>(null);
  const [viewingVoucher, setViewingVoucher] = useState<VoucherDetails | null>(null);
  const [viewLoading, setViewLoading] = useState(false);

  // Multi-customer selection state
  const [selectedCustomerIds, setSelectedCustomerIds] = useState<number[]>([]);
  const [customerQuery, setCustomerQuery] = useState("");
  const [customersLoading, setCustomersLoading] = useState(false);

  // Create form state
  const [form, setForm] = useState<VoucherForm>(initialForm);
  const [createImageFile, setCreateImageFile] = useState<File | null>(null);

  // Edit form state
  const [editForm, setEditForm] = useState<EditVoucherForm>(initialEditForm);
  const [editImageFile, setEditImageFile] = useState<File | null>(null);
  const [editExistingImageUrl, setEditExistingImageUrl] = useState<string | null>(null);
  const [removeImageOnEdit, setRemoveImageOnEdit] = useState(false);

  const listAbortRef = useRef<AbortController | null>(null);
  const isInitialLoadRef = useRef(true);

  const fetchCustomersIfNeeded = useCallback(async () => {
    if (customers.length > 0 || !canManageVouchers) return;
    setCustomersLoading(true);
    try {
      const customerResponse = await api.get("/customers?status=APPROVED&limit=100");
      const custRes = unwrapData<{ customers?: Customer[] } | Customer[]>(customerResponse);
      const customerList = Array.isArray(custRes) ? custRes : (custRes?.customers ?? []);
      setCustomers(customerList);
    } catch {
      // ignore
    } finally {
      setCustomersLoading(false);
    }
  }, [customers.length]);

  const load = useCallback(async (
    targetPage = page,
    targetCategory = categoryFilter,
    targetStatus = statusFilter,
    isSearching = Boolean(searchQuery.trim())
  ) => {
    if (listAbortRef.current) {
      listAbortRef.current.abort();
    }
    const controller = new AbortController();
    listAbortRef.current = controller;

    if (!canViewVouchers) {
      isInitialLoadRef.current = false;
      setLoading(false);
      return;
    }

    if (isInitialLoadRef.current) {
      setLoading(true);
    }
    setError("");

    try {
      const params = new URLSearchParams();
      const limit = isSearching ? 100 : VOUCHER_PAGE_SIZE;
      params.set("limit", String(limit));
      params.set("offset", String(isSearching ? 0 : targetPage * VOUCHER_PAGE_SIZE));
      if (targetCategory !== "ALL") {
        params.set("category", targetCategory);
      }
      if (targetStatus !== "ALL") {
        params.set("status", targetStatus);
      }

      const voucherResponse = await api.get(`/vouchers?${params.toString()}`, {
        signal: controller.signal
      });
      if (controller.signal.aborted) return;

      const rawData = voucherResponse.data as { pagination?: { total?: number; hasMore?: boolean } };
      const vouchRes = unwrapData<{ vouchers?: Voucher[]; pagination?: { total?: number; hasMore?: boolean } } | Voucher[]>(voucherResponse);
      const voucherList = Array.isArray(vouchRes) ? vouchRes : (vouchRes?.vouchers ?? []);
      const paginationInfo = !Array.isArray(vouchRes) && vouchRes?.pagination ? vouchRes.pagination : rawData?.pagination;

      setVouchers(voucherList);
      setTotalVouchers(paginationInfo?.total ?? voucherList.length);
      setHasMore(Boolean(paginationInfo?.hasMore));
    } catch (requestError: any) {
      if (requestError?.name === "CanceledError" || requestError?.code === "ERR_CANCELED") {
        return;
      }
      setError(apiMessage(requestError));
    } finally {
      if (!controller.signal.aborted) {
        isInitialLoadRef.current = false;
        setLoading(false);
      }
    }
  }, [page, categoryFilter, statusFilter, searchQuery, canViewVouchers]);

  useEffect(() => {
    void load(page, categoryFilter, statusFilter, Boolean(searchQuery.trim()));
    return () => {
      listAbortRef.current?.abort();
    };
  }, [page, categoryFilter, statusFilter]);

  const filteredVouchers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (statusFilter !== "ALL" && v.status !== statusFilter) {
        return false;
      }
      if (categoryFilter !== "ALL" && v.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const text = `${v.code} ${v.name} ${v.description || ""}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [vouchers, searchQuery, categoryFilter, statusFilter]);

  const openViewDrawer = async (voucher: Voucher) => {
    setViewingVoucher(voucher);
    setViewLoading(true);
    setError("");
    try {
      const details = await voucherAPI.getDetails(voucher.id);
      if (details) {
        setViewingVoucher(details);
      }
    } catch (requestError) {
      setError(apiMessage(requestError, "Failed to load voucher details."));
    } finally {
      setViewLoading(false);
    }
  };

  const createVoucher = async (event: FormEvent) => {
    event.preventDefault();
    if (!canCreateVouchers) return;
    setBusy(true);
    setError("");

    try {
      let imageUrl: string | undefined;

      if (createImageFile) {
        const fd = new FormData();
        fd.append("image", createImageFile);
        const uploadRes = await api.post("/vouchers/upload-image", fd, {
          headers: { "Content-Type": "multipart/form-data" }
        });
        const upData = unwrapData<{ imageUrl?: string }>(uploadRes);
        imageUrl = upData?.imageUrl;
      }

      const createdRes = await api.post("/vouchers/create", {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        description: form.description?.trim() || undefined,
        type: form.type,
        category: form.category || "OTHER",
        value: form.value ? Number(form.value) : undefined,
        maxRedemptions: form.maxRedemptions ? Number(form.maxRedemptions) : undefined,
        expiresAt: form.expiresAt || undefined,
        imageUrl
      });

      const createdVoucher = unwrapData<Voucher>(createdRes);
      if (createdVoucher?.id) {
        setVouchers((prev) => [createdVoucher, ...prev.filter((v) => v.id !== createdVoucher.id)]);
        setTotalVouchers((prev) => prev + 1);
      }

      setDrawer(false);
      setForm(initialForm);
      setCreateImageFile(null);
      setSuccessMessage("Voucher created successfully!");
      setTimeout(() => setSuccessMessage(""), 4000);
    } catch (requestError) {
      setError(apiMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const openEditDrawer = (voucher: Voucher) => {
    if (!canManageVouchers) return;
    setEditingVoucher(voucher);
    setEditForm({
      name: voucher.name,
      description: voucher.description || "",
      type: voucher.type,
      category: voucher.category || "OTHER",
      value: voucher.value != null ? String(voucher.value) : "",
      maxRedemptions: voucher.maxRedemptions != null ? String(voucher.maxRedemptions) : "",
      expiresAt: voucher.expiresAt ? voucher.expiresAt.slice(0, 16) : "",
      status: voucher.status
    });
    setEditExistingImageUrl(voucher.imageUrl || null);
    setEditImageFile(null);
    setRemoveImageOnEdit(false);
  };

  const updateVoucher = async (event: FormEvent) => {
    event.preventDefault();
    if (!editingVoucher || !canManageVouchers) return;

    setBusy(true);
    setError("");

    try {
      let imageUrl: string | null | undefined = editExistingImageUrl;

      if (editImageFile) {
        const fd = new FormData();
        fd.append("image", editImageFile);
        const uploadRes = await api.post("/vouchers/upload-image", fd, {
          headers: { "Content-Type": "multipart/form-data" }
        });
        const upData = unwrapData<{ imageUrl?: string }>(uploadRes);
        imageUrl = upData?.imageUrl;
      } else if (removeImageOnEdit) {
        imageUrl = null;
      }

      const updatedRes = await api.put(`/vouchers/${editingVoucher.id}`, {
        name: editForm.name.trim(),
        description: editForm.description?.trim() || undefined,
        type: editForm.type,
        category: editForm.category || "OTHER",
        value: editForm.value ? Number(editForm.value) : (editForm.type === "FREE_ITEM" ? null : undefined),
        maxRedemptions: editForm.maxRedemptions ? Number(editForm.maxRedemptions) : null,
        expiresAt: editForm.expiresAt || null,
        status: editForm.status,
        imageUrl
      });

      const updatedVoucher = unwrapData<Voucher>(updatedRes);
      if (updatedVoucher?.id) {
        setVouchers((prev) =>
          prev.map((v) => (v.id === updatedVoucher.id ? { ...v, ...updatedVoucher } : v))
        );
      }

      setEditingVoucher(null);
      setSuccessMessage("Voucher updated successfully!");
      setTimeout(() => setSuccessMessage(""), 4000);
    } catch (requestError) {
      setError(apiMessage(requestError));
    } finally {
      setBusy(false);
    }
  };

  const approvedCustomers = useMemo(() => {
    return customers.filter((c) => c.status === "APPROVED");
  }, [customers]);

  const filteredApprovedCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return approvedCustomers;
    return approvedCustomers.filter((c) => {
      const phoneDigits = c.phone ? c.phone.replace(/\D/g, "") : "";
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        phoneDigits.includes(q)
      );
    });
  }, [approvedCustomers, customerQuery]);

  const openIssueModal = (voucher: Voucher) => {
    if (!canManageVouchers) return;
    setIssue(voucher);
    setSelectedCustomerIds([]);
    setCustomerQuery("");
    void fetchCustomersIfNeeded();
  };

  const toggleCustomer = (customerId: number) => {
    setSelectedCustomerIds((prev) =>
      prev.includes(customerId)
        ? prev.filter((id) => id !== customerId)
        : [...prev, customerId]
    );
  };

  const allApprovedSelected =
    filteredApprovedCustomers.length > 0 &&
    filteredApprovedCustomers.every((c) => selectedCustomerIds.includes(c.id));

  const toggleSelectAll = () => {
    if (allApprovedSelected) {
      const visibleIds = filteredApprovedCustomers.map((c) => c.id);
      setSelectedCustomerIds((prev) => prev.filter((id) => !visibleIds.includes(id)));
    } else {
      const visibleIds = filteredApprovedCustomers.map((c) => c.id);
      setSelectedCustomerIds((prev) => Array.from(new Set([...prev, ...visibleIds])));
    }
  };

  const issueVoucher = async () => {
    if (!issue || selectedCustomerIds.length === 0 || !canManageVouchers) return;

    setBusy(true);
    setError("");

    try {
      const isSelectAllActive =
        allApprovedSelected &&
        selectedCustomerIds.length === approvedCustomers.length;

      const payload: Record<string, unknown> = {
        voucherId: issue.id
      };

      if (isSelectAllActive) {
        payload.selectAll = true;
      } else {
        payload.customerIds = selectedCustomerIds;
      }

      const response = await api.post("/vouchers/issue", payload);
      const data = unwrapData<{ assignedCount?: number; alreadyAssignedCount?: number }>(response);
      const assigned = data?.assignedCount ?? selectedCustomerIds.length;
      const skipped = data?.alreadyAssignedCount ?? 0;

      setSuccessMessage(
        `Voucher "${issue.code}" issued to ${assigned} member(s)${
          skipped > 0 ? ` (${skipped} already had this voucher)` : ""
        }.`
      );
      setTimeout(() => setSuccessMessage(""), 5000);

      const targetVoucherId = issue.id;
      setVouchers((prev) =>
        prev.map((v) =>
          v.id === targetVoucherId
            ? {
                ...v,
                _count: {
                  customerVouchers: (v._count?.customerVouchers ?? 0) + assigned
                }
              }
            : v
        )
      );

      setIssue(null);
      setSelectedCustomerIds([]);
    } catch (requestError) {
      setError(apiMessage(requestError, "Failed to issue voucher"));
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return <Loading label="Loading voucher library..." />;
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.3em] text-accent-gold">
            Rewards / Offers
          </p>

          <h1 className="page-title">Vouchers</h1>

          <p className="mt-2 muted">
            Manage club vouchers, track assignments and redemptions, and view customer insights.
          </p>
        </div>

        {activeTab === "vouchers" && (
          <div className="flex gap-2">
            {canViewVouchers && (
              <button
                type="button"
                onClick={() => void load()}
                className="ghost-button"
              >
                <RefreshCw size={16} />
                Refresh
              </button>
            )}

            {canCreateVouchers && (
              <button
                type="button"
                onClick={() => {
                  setForm(initialForm);
                  setCreateImageFile(null);
                  setDrawer(true);
                }}
                className="gold-button"
              >
                <Plus size={16} />
                Create Voucher
              </button>
            )}
          </div>
        )}
      </div>

      {/* Primary Hierarchy Tabs */}
      <div className="flex border-b border-border gap-6">
        <button
          type="button"
          onClick={() => setActiveTab("vouchers")}
          className={`pb-3 text-sm font-semibold transition border-b-2 flex items-center gap-2 ${
            activeTab === "vouchers"
              ? "border-accent-gold text-accent-gold"
              : "border-transparent text-text-secondary hover:text-text-primary"
          }`}
        >
          <Ticket size={16} />
          Voucher Management
        </button>

        {canViewInsights && (
          <button
            type="button"
            onClick={() => setActiveTab("insights")}
            className={`pb-3 text-sm font-semibold transition border-b-2 flex items-center gap-2 ${
              activeTab === "insights"
                ? "border-accent-gold text-accent-gold"
                : "border-transparent text-text-secondary hover:text-text-primary"
            }`}
          >
            <Users size={16} />
            Customer Insights
          </button>
        )}
      </div>

      <ErrorBanner message={error} />

      {successMessage && (
        <div className="flex items-center gap-2 rounded-input border border-accent-green/30 bg-accent-green/10 p-3 text-sm text-accent-green">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{successMessage}</span>
        </div>
      )}

      {activeTab === "insights" && canViewInsights ? (
        <Suspense fallback={<Loading label="Loading customer insights..." />}>
          <CustomerInsights />
        </Suspense>
      ) : !canViewVouchers ? (
        <div className="premium-card p-8 text-center text-sm text-text-secondary">
          Your account has permission to create vouchers, but does not have <span className="font-mono text-text-primary">VOUCHER_VIEW</span> access to list existing vouchers.
        </div>
      ) : (
        <div className="space-y-4">
          {/* Search & Practical Filters */}
          <div className="premium-card p-4">
            <div className="grid gap-3 md:grid-cols-[1fr_180px_180px]">
              <SearchInput
                placeholder="Search vouchers by name or code…"
                value={searchQuery}
                onChangeValue={(val) => {
                  const hadSearch = Boolean(searchQuery.trim());
                  const hasSearch = Boolean(val.trim());
                  setSearchQuery(val);
                  if (!hadSearch && hasSearch && totalVouchers > vouchers.length) {
                    void load(0, categoryFilter, statusFilter, true);
                  } else if (hadSearch && !hasSearch) {
                    void load(0, categoryFilter, statusFilter, false);
                  }
                }}
              />

              <select
                aria-label="Filter by category"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value as "ALL" | VoucherCategory);
                  setPage(0);
                }}
                className="premium-input text-xs"
              >
                <option value="ALL">All Categories</option>
                <option value="FOOD">Food</option>
                <option value="DRINK">Drink</option>
                <option value="OTHER">Other</option>
              </select>

              <select
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as "ALL" | VoucherStatus);
                  setPage(0);
                }}
                className="premium-input text-xs"
              >
                <option value="ALL">All Statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="EXPIRED">Expired</option>
                <option value="REVOKED">Revoked</option>
                <option value="REDEEMED">Redeemed</option>
              </select>
            </div>
          </div>

          {/* Clean Unified Voucher List Table */}
          <div className="premium-card overflow-hidden">
            <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
              <p className="text-xs text-text-secondary">
                Showing <span className="font-mono text-text-primary">{filteredVouchers.length}</span> of{" "}
                <span className="font-mono text-text-primary">{searchQuery.trim() ? filteredVouchers.length : totalVouchers}</span> vouchers
              </p>

              {(searchQuery || categoryFilter !== "ALL" || statusFilter !== "ALL") && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    setCategoryFilter("ALL");
                    setStatusFilter("ALL");
                    setPage(0);
                  }}
                  className="text-xs text-accent-gold hover:underline"
                >
                  Clear filters
                </button>
              )}
            </div>

            {filteredVouchers.length === 0 ? (
              <div className="p-12 text-center text-sm text-text-secondary">
                {vouchers.length === 0
                  ? 'No vouchers created yet. Click "Create Voucher" above to add one.'
                  : "No vouchers match your current search or filters."}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-border bg-background/60 font-mono text-[10px] uppercase tracking-wider text-text-secondary">
                    <tr>
                      <th className="px-4 py-3.5">Voucher</th>
                      <th className="px-4 py-3.5">Category</th>
                      <th className="px-4 py-3.5">Type & Value</th>
                      <th className="px-4 py-3.5">Status</th>
                      <th className="px-4 py-3.5 text-center">Assigned</th>
                      <th className="px-4 py-3.5 text-center">Redeemed</th>
                      <th className="px-4 py-3.5">Expiry</th>
                      <th className="px-4 py-3.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {filteredVouchers.map((voucher) => (
                      <tr key={voucher.id} className="hover:bg-surface-hover transition">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3">
                            {voucher.imageUrl ? (
                              <img
                                src={resolveImageUrl(voucher.imageUrl)}
                                alt={voucher.name}
                                loading="lazy"
                                decoding="async"
                                className="h-9 w-9 rounded-lg object-cover border border-border shrink-0"
                              />
                            ) : (
                              <div className="h-9 w-9 rounded-lg bg-background border border-border flex items-center justify-center shrink-0">
                                <Ticket size={15} className="text-accent-gold/70" />
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="font-semibold text-sm text-text-primary truncate max-w-[220px]">
                                {voucher.name}
                              </p>
                              <p className="font-mono text-[11px] text-accent-gold">
                                {voucher.code}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="px-4 py-3.5 font-mono text-text-secondary">
                          {formatCategoryLabel(voucher.category)}
                        </td>

                        <td className="px-4 py-3.5 font-mono text-text-primary">
                          {formatVoucherTypeValue(voucher)}
                        </td>

                        <td className="px-4 py-3.5">
                          <StatusBadge value={voucher.status} />
                        </td>

                        <td className="px-4 py-3.5 text-center font-mono text-text-primary">
                          {voucher._count?.customerVouchers ?? 0}
                        </td>

                        <td className="px-4 py-3.5 text-center font-mono text-text-primary">
                          {voucher.redeemedCount ?? 0}
                          {voucher.maxRedemptions ? ` / ${voucher.maxRedemptions}` : ""}
                        </td>

                        <td className="px-4 py-3.5 font-mono text-text-secondary whitespace-nowrap">
                          {voucher.expiresAt ? formatDate(voucher.expiresAt) : "No expiry"}
                        </td>

                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => void openViewDrawer(voucher)}
                              className="ghost-button py-1.5 px-2.5 text-xs"
                              title="View voucher details and assignments"
                            >
                              <Eye size={13} />
                              View
                            </button>

                            {canManageVouchers && (
                              <button
                                type="button"
                                onClick={() => openEditDrawer(voucher)}
                                className="ghost-button py-1.5 px-2.5 text-xs"
                                title="Edit voucher"
                              >
                                <Edit2 size={13} />
                                Edit
                              </button>
                            )}

                            {canManageVouchers && voucher.status === "ACTIVE" && (
                              <button
                                type="button"
                                onClick={() => openIssueModal(voucher)}
                                className="gold-button py-1.5 px-2.5 text-xs"
                                title="Assign voucher to members"
                              >
                                <Send size={13} />
                                Assign
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {!searchQuery.trim() && (page > 0 || hasMore) && (
              <div className="flex items-center justify-between border-t border-border bg-background/40 px-5 py-3 text-xs">
                <span className="font-mono text-text-secondary">
                  {totalVouchers > 0
                    ? `${page * VOUCHER_PAGE_SIZE + 1}–${Math.min((page + 1) * VOUCHER_PAGE_SIZE, totalVouchers)} of ${totalVouchers}`
                    : "0 vouchers"}
                </span>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={page === 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    className="ghost-button py-1 px-2.5 text-xs disabled:opacity-30"
                  >
                    <ChevronLeft size={14} />
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={!hasMore}
                    onClick={() => setPage((p) => p + 1)}
                    className="ghost-button py-1 px-2.5 text-xs disabled:opacity-30"
                  >
                    Next
                    <ChevronRight size={14} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* View Voucher Details & Assignments Drawer */}
      <Drawer
        open={!!viewingVoucher}
        onClose={() => setViewingVoucher(null)}
        title={`Voucher Details: ${viewingVoucher?.code || ""}`}
      >
        {viewingVoucher && (
          <div className="space-y-5">
            {viewingVoucher.imageUrl && (
              <div className="h-44 w-full overflow-hidden rounded-input border border-border bg-background">
                <img
                  src={resolveImageUrl(viewingVoucher.imageUrl)}
                  alt={viewingVoucher.name}
                  className="h-full w-full object-cover"
                />
              </div>
            )}

            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-xs font-semibold text-accent-gold">
                  {viewingVoucher.code}
                </span>
                <h3 className="font-display text-xl font-semibold text-text-primary mt-0.5">
                  {viewingVoucher.name}
                </h3>
                <p className="mt-1 text-xs text-text-secondary">
                  {viewingVoucher.description || "No description provided."}
                </p>
              </div>
              <StatusBadge value={viewingVoucher.status} />
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-input border border-border bg-background p-3">
                <p className="text-[10px] uppercase text-text-secondary">Category</p>
                <p className="mt-1 font-mono font-medium">
                  {formatCategoryLabel(viewingVoucher.category)}
                </p>
              </div>
              <div className="rounded-input border border-border bg-background p-3">
                <p className="text-[10px] uppercase text-text-secondary">Reward</p>
                <p className="mt-1 font-mono font-medium text-accent-gold">
                  {formatVoucherTypeValue(viewingVoucher)}
                </p>
              </div>
              <div className="rounded-input border border-border bg-background p-3">
                <p className="text-[10px] uppercase text-text-secondary">Redemptions</p>
                <p className="mt-1 font-mono font-medium">
                  {viewingVoucher.redeemedCount ?? 0}
                  {viewingVoucher.maxRedemptions ? ` / ${viewingVoucher.maxRedemptions}` : " (Unlimited)"}
                </p>
              </div>
              <div className="rounded-input border border-border bg-background p-3">
                <p className="text-[10px] uppercase text-text-secondary">Expiry</p>
                <p className="mt-1 font-mono">
                  {viewingVoucher.expiresAt ? formatDate(viewingVoucher.expiresAt) : "No expiry"}
                </p>
              </div>
            </div>

            {canManageVouchers && (
              <div className="flex gap-2 border-y border-border py-3">
                <button
                  type="button"
                  onClick={() => {
                    const target = viewingVoucher;
                    setViewingVoucher(null);
                    openEditDrawer(target);
                  }}
                  className="ghost-button text-xs py-2 px-3"
                >
                  <Edit2 size={14} />
                  Edit Voucher
                </button>

                {viewingVoucher.status === "ACTIVE" && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewingVoucher;
                      setViewingVoucher(null);
                      openIssueModal(target);
                    }}
                    className="gold-button text-xs py-2 px-3"
                  >
                    <Send size={14} />
                    Assign to Customers
                  </button>
                )}
              </div>
            )}

            <div className="space-y-3">
              <h4 className="font-display text-base font-semibold text-text-primary">
                Assigned Customers ({viewingVoucher.customerVouchers?.length ?? viewingVoucher._count?.customerVouchers ?? 0})
              </h4>

              {viewLoading ? (
                <div className="py-6 text-center text-xs text-text-secondary">
                  Loading assignments…
                </div>
              ) : viewingVoucher.customerVouchers && viewingVoucher.customerVouchers.length > 0 ? (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {viewingVoucher.customerVouchers.map((cv) => (
                    <div
                      key={cv.id}
                      className="flex items-center justify-between rounded-input border border-border bg-background p-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-text-primary truncate">
                          {cv.customer?.name || `Customer #${cv.customerId}`}
                        </p>
                        <p className="font-mono text-[11px] text-text-secondary">
                          {cv.customer?.phone || "—"} · Issued {formatDate(cv.issuedAt)}
                        </p>
                        {cv.redeemedAt && (
                          <p className="font-mono text-[11px] text-accent-blue mt-0.5">
                            Redeemed {formatDate(cv.redeemedAt)}
                          </p>
                        )}
                      </div>
                      <StatusBadge value={cv.status} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-input border border-border bg-background p-5 text-center text-xs text-text-secondary">
                  This voucher has not been assigned to any customers yet.
                </div>
              )}
            </div>
          </div>
        )}
      </Drawer>

      {/* Create Voucher Drawer */}
      <Drawer
        open={drawer}
        onClose={() => setDrawer(false)}
        title="Create New Voucher"
      >
        <form onSubmit={(e) => void createVoucher(e)} className="space-y-4">
          <FormField label="Voucher Code" required>
            <input
              type="text"
              required
              disabled={busy}
              placeholder="e.g. SECRET50"
              value={form.code}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, code: e.target.value.toUpperCase() }))
              }
              className="premium-input font-mono uppercase"
            />
          </FormField>

          <FormField label="Voucher Name" required>
            <input
              type="text"
              required
              disabled={busy}
              placeholder="e.g. 50% Off First Brew"
              value={form.name}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, name: e.target.value }))
              }
              className="premium-input"
            />
          </FormField>

          <FormField label="Description">
            <textarea
              rows={3}
              disabled={busy}
              placeholder="Enter brief terms or details"
              value={form.description}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, description: e.target.value }))
              }
              className="premium-input min-h-20"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Voucher Type" required>
              <select
                className="premium-input"
                disabled={busy}
                value={form.type}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    type: e.target.value as VoucherType
                  }))
                }
              >
                <option value="PERCENTAGE">Percentage Discount</option>
                <option value="FIXED_AMOUNT">Fixed Amount (₹)</option>
                <option value="FREE_ITEM">Free Item</option>
              </select>
            </FormField>

            <FormField label="Category" required>
              <select
                className="premium-input"
                disabled={busy}
                value={form.category}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    category: e.target.value as VoucherCategory
                  }))
                }
              >
                <option value="FOOD">Food</option>
                <option value="DRINK">Drink</option>
                <option value="OTHER">Other</option>
              </select>
            </FormField>
          </div>

          <FormField label="Value / Amount">
            <input
              type="number"
              disabled={busy || form.type === "FREE_ITEM"}
              step="0.1"
              min="0"
              placeholder={form.type === "PERCENTAGE" ? "e.g. 20" : "e.g. 100"}
              value={form.value}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, value: e.target.value }))
              }
              className="premium-input font-mono"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Max Redemptions">
              <input
                type="number"
                disabled={busy}
                min="1"
                placeholder="Leave blank for unlimited"
                value={form.maxRedemptions}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    maxRedemptions: e.target.value
                  }))
                }
                className="premium-input font-mono"
              />
            </FormField>

            <FormField label="Expiry Date">
              <input
                type="datetime-local"
                disabled={busy}
                value={form.expiresAt}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, expiresAt: e.target.value }))
                }
                className="premium-input"
              />
            </FormField>
          </div>

          <ImageUploadField
            label="Voucher Photo"
            file={createImageFile}
            onChangeFile={setCreateImageFile}
            disabled={busy}
          />

          <div className="mt-6 flex justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              className="ghost-button"
              onClick={() => setDrawer(false)}
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={busy}
              className="gold-button"
            >
              {busy ? "Creating…" : "Create Voucher"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Edit Voucher Drawer */}
      <Drawer
        open={!!editingVoucher}
        onClose={() => setEditingVoucher(null)}
        title={`Edit Voucher: ${editingVoucher?.code || ""}`}
      >
        <form onSubmit={(e) => void updateVoucher(e)} className="space-y-4">
          <FormField label="Voucher Code">
            <input
              type="text"
              disabled
              value={editingVoucher?.code || ""}
              className="premium-input font-mono uppercase opacity-70 cursor-not-allowed"
            />
          </FormField>

          <FormField label="Voucher Name" required>
            <input
              type="text"
              required
              disabled={busy}
              placeholder="e.g. 50% Off First Brew"
              value={editForm.name}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, name: e.target.value }))
              }
              className="premium-input"
            />
          </FormField>

          <FormField label="Description">
            <textarea
              rows={3}
              disabled={busy}
              placeholder="Enter brief terms or details"
              value={editForm.description}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, description: e.target.value }))
              }
              className="premium-input min-h-20"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Voucher Type" required>
              <select
                className="premium-input"
                disabled={busy}
                value={editForm.type}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    type: e.target.value as VoucherType
                  }))
                }
              >
                <option value="PERCENTAGE">Percentage Discount</option>
                <option value="FIXED_AMOUNT">Fixed Amount (₹)</option>
                <option value="FREE_ITEM">Free Item</option>
              </select>
            </FormField>

            <FormField label="Category" required>
              <select
                className="premium-input"
                disabled={busy}
                value={editForm.category}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    category: e.target.value as VoucherCategory
                  }))
                }
              >
                <option value="FOOD">Food</option>
                <option value="DRINK">Drink</option>
                <option value="OTHER">Other</option>
              </select>
            </FormField>
          </div>

          <FormField label="Value / Amount">
            <input
              type="number"
              disabled={busy || editForm.type === "FREE_ITEM"}
              step="0.1"
              min="0"
              placeholder={editForm.type === "PERCENTAGE" ? "e.g. 20" : "e.g. 100"}
              value={editForm.value}
              onChange={(e) =>
                setEditForm((prev) => ({ ...prev, value: e.target.value }))
              }
              className="premium-input font-mono"
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Max Redemptions">
              <input
                type="number"
                disabled={busy}
                min="1"
                placeholder="Leave blank for unlimited"
                value={editForm.maxRedemptions}
                onChange={(e) =>
                  setEditForm((prev) => ({
                    ...prev,
                    maxRedemptions: e.target.value
                  }))
                }
                className="premium-input font-mono"
              />
            </FormField>

            <FormField label="Expiry Date">
              <input
                type="datetime-local"
                disabled={busy}
                value={editForm.expiresAt}
                onChange={(e) =>
                  setEditForm((prev) => ({ ...prev, expiresAt: e.target.value }))
                }
                className="premium-input"
              />
            </FormField>
          </div>

          <FormField label="Status" required>
            <select
              className="premium-input"
              disabled={busy}
              value={editForm.status}
              onChange={(e) =>
                setEditForm((prev) => ({
                  ...prev,
                  status: e.target.value as VoucherStatus
                }))
              }
            >
              <option value="ACTIVE">ACTIVE</option>
              <option value="EXPIRED">EXPIRED</option>
              <option value="REVOKED">REVOKED</option>
            </select>
          </FormField>

          <ImageUploadField
            label="Voucher Photo"
            value={editExistingImageUrl}
            file={editImageFile}
            onChangeFile={(file) => {
              setEditImageFile(file);
              if (file) setRemoveImageOnEdit(false);
            }}
            onRemoveExisting={() => {
              setEditExistingImageUrl(null);
              setRemoveImageOnEdit(true);
            }}
            disabled={busy}
          />

          <div className="mt-6 flex justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              className="ghost-button"
              onClick={() => setEditingVoucher(null)}
            >
              Cancel
            </button>

            <button
              type="submit"
              disabled={busy}
              className="gold-button"
            >
              {busy ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </form>
      </Drawer>

      {/* Multi-Customer Issue Modal */}
      <Modal
        open={!!issue}
        onClose={() => {
          setIssue(null);
          setSelectedCustomerIds([]);
        }}
        title={`Issue Voucher: ${issue?.code || ""}`}
        wide
      >
        <div className="space-y-4">
          <div className="rounded-input border border-border bg-background p-3 flex justify-between items-center text-xs">
            <div>
              <p className="font-semibold text-sm text-text-primary">{issue?.name}</p>
              <p className="text-text-secondary mt-0.5">
                {issue?.type === "PERCENTAGE"
                  ? `${issue.value}% OFF discount`
                  : issue?.value != null
                  ? money(issue.value)
                  : "Complimentary Perk"}
              </p>
            </div>
            <span className="font-mono text-accent-gold">{issue?.code}</span>
          </div>

          <SearchInput
            placeholder="Search approved members by name or phone…"
            value={customerQuery}
            onChangeValue={setCustomerQuery}
          />

          {/* Selection control bar */}
          <div className="flex items-center justify-between border-y border-border py-2.5 px-1 text-xs">
            <label className="flex items-center gap-2 cursor-pointer select-none font-medium text-text-primary">
              <input
                type="checkbox"
                checked={allApprovedSelected}
                onChange={toggleSelectAll}
                className="h-4 w-4 rounded border-border bg-surface text-accent-gold focus:ring-accent-gold/40 cursor-pointer"
              />
              <span className="font-semibold uppercase tracking-wider text-[11px] text-text-primary">
                SELECT ALL
              </span>
            </label>

            <div className="flex items-center gap-2">
              <span className="font-mono text-accent-gold font-semibold">
                {selectedCustomerIds.length} {selectedCustomerIds.length === 1 ? "customer" : "customers"} selected
              </span>
              {selectedCustomerIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedCustomerIds([])}
                  className="text-text-secondary hover:text-text-primary underline text-[11px]"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {/* Member Selection List */}
          <div className="max-h-64 overflow-y-auto space-y-1.5 p-1">
            {customersLoading ? (
              <div className="p-6 text-center text-xs text-text-secondary font-mono">
                Loading member directory…
              </div>
            ) : filteredApprovedCustomers.length > 0 ? (
              filteredApprovedCustomers.map((customer) => {
                const isSelected = selectedCustomerIds.includes(customer.id);
                return (
                  <label
                    key={customer.id}
                    className={`flex items-center gap-3 p-2.5 rounded-button cursor-pointer border transition text-left ${
                      isSelected
                        ? "border-accent-gold/40 bg-accent-gold/10 text-text-primary"
                        : "border-border bg-background hover:bg-surface-hover text-text-secondary"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleCustomer(customer.id)}
                      className="h-4 w-4 rounded border-border shrink-0 cursor-pointer"
                    />

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold truncate text-text-primary">
                        {customer.name}
                      </p>
                      <p className="text-[11px] font-mono text-text-secondary">
                        {customer.phone} · Classic Member
                      </p>
                    </div>
                  </label>
                );
              })
            ) : (
              <div className="p-6 text-center text-xs text-text-secondary">
                No approved members match the search.
              </div>
            )}
          </div>

          <div className="mt-5 flex justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              className="ghost-button"
              onClick={() => {
                setIssue(null);
                setSelectedCustomerIds([]);
              }}
            >
              Cancel
            </button>

            <button
              type="button"
              className="gold-button"
              disabled={selectedCustomerIds.length === 0 || busy}
              onClick={() => void issueVoucher()}
            >
              {busy
                ? "Issuing…"
                : selectedCustomerIds.length === 1
                ? "Issue Voucher (1 Member)"
                : `Issue Voucher to ${selectedCustomerIds.length} Members`}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
