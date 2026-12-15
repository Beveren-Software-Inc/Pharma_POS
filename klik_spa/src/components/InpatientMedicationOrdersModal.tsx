"use client";

import { createPortal } from "react-dom";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { X, Check, ChevronDown, Printer, ClipboardList, Clock, UserPlus, CheckCircle, History, AlertTriangle, Stethoscope, Search, FileText, ExternalLink, Package, CalendarDays, MessageCircle, FileSpreadsheet } from "lucide-react";
import type { InpatientMedicationOrder, PatientHistorySummary, ItemAlternativeOption, PatientUploadDocument, LegacyDispensedTransaction, LegacyDispensedMedicationItem, PosDispensedTransaction, SubscriptionMedicationPlan, SubscriptionMedicationPlanItem, OpenPharmacyPatientVisit } from "../services/patientService";
import {
  searchPosStockItemsForAlternative,
  getPrintFormatsForDoctype,
  resolveMedicationItemCode,
  resolveMedicationDisplayName,
  resolveLegacyMedicationItemCode,
  resolveLegacyMedicationDisplayName,
  legacyMedicationLineKey,
  posDispensedLineKey,
  posDispensedItemToLegacyShape,
  resolveSubscriptionItemCode,
  resolveSubscriptionItemDisplayName,
  subscriptionMedicationLineKey,
  getOpenPharmacyPatientVisits,
  getPatientLegacyDispensedMedications,
  getPatientPosDispensedMedications,
} from "../services/patientService";
import { toast } from "react-toastify";
import DispenseVisitTypeBadge from "./DispenseVisitTypeBadge";
import MedicationOrderDischargedBadge from "./MedicationOrderDischargedBadge";
import SendSubscriptionMedicationWhatsAppModal from "./SendSubscriptionMedicationWhatsAppModal";
import { usePOSDetails } from "../hooks/usePOSProfile";
import {
  exportDispenseHistoryToCSV,
  exportDispenseHistoryToPDF,
  patientDispensesToReportLines,
} from "../utils/exportDispenseHistory";
import { openPatientBarcodePrint } from "../utils/printPatientBarcode";

interface InpatientMedicationOrdersModalProps {
  isOpen: boolean;
  onClose: () => void;
  pendingOrders: InpatientMedicationOrder[];
  historyOrders: InpatientMedicationOrder[];
  legacyDispensedOrders?: LegacyDispensedTransaction[];
  posDispensedOrders?: PosDispensedTransaction[];
  subscriptionPlans?: SubscriptionMedicationPlan[];
  selectedOrders: Set<string>;
  onToggleOrder: (orderName: string) => void;
  onAddToCart: (alternatives?: Record<string, string>) => void;
  selectedHistoryItems: Set<string>;
  onToggleHistoryItem: (itemKey: string) => void;
  onAddHistoryItemsToCart: (alternatives?: Record<string, string>) => void;
  selectedLegacyItems?: Set<string>;
  onToggleLegacyItem?: (itemKey: string) => void;
  onAddLegacyItemsToCart?: (alternatives?: Record<string, string>) => void;
  selectedSubscriptionItems?: Set<string>;
  onToggleSubscriptionItem?: (itemKey: string) => void;
  onAddSubscriptionItemsToCart?: (alternatives?: Record<string, string>) => void;
  onCreateVisit: () => void;
  onSelectVisit?: (visit: { doctype: string; name: string; visit_type?: string | null; visit_date?: string | null }) => void;
  /** Reload pending orders; pass true to include Unsigned prescriptions. */
  onReloadPendingOrders?: (includeUnsigned: boolean) => Promise<void>;
  creatingVisit?: boolean;
  patientName?: string;
  patientId?: string;
  isHospitalMode?: boolean;
  defaultUom?: string;
  /** Shown on Patient Visit tab after a successful create/select (persists while modal can reopen). */
  lastCreatedVisit?: { doctype: string; name: string; visit_type?: string | null; visit_date?: string | null } | null;
  /** Incremented on each successful visit create/select — switches modal to Patient Visit tab. */
  patientVisitCreatedSignal?: number;
  patientHistory?: PatientHistorySummary | null;
  productAvailability?: Record<string, number>;
}

function localDateISO(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function defaultClosedVisitRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 7);
  return { from: localDateISO(from), to: localDateISO(to) };
}

function defaultExportRange(): { from: string; to: string } {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 30);
  return { from: localDateISO(from), to: localDateISO(to) };
}

// ── Status badge ──────────────────────────────────────────────────────────────
const STATUS_CONFIG: Record<string, { label: string; classes: string }> = {
  Draft:        { label: "Draft",       classes: "bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400 border border-gray-200 dark:border-gray-600" },
  Submitted:    { label: "Submitted",   classes: "bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400 border border-blue-200 dark:border-blue-700" },
  Pending:      { label: "Pending",     classes: "bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400 border border-amber-200 dark:border-amber-700" },
  Signed:       { label: "Signed",      classes: "bg-sky-50 text-sky-600 dark:bg-sky-900/30 dark:text-sky-400 border border-sky-200 dark:border-sky-700" },
  Unsigned:     { label: "Unsigned",    classes: "bg-orange-50 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400 border border-orange-200 dark:border-orange-700" },
  "In Process": { label: "In Process",  classes: "bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-400 border border-violet-200 dark:border-violet-700" },
  Completed:    { label: "Completed",   classes: "bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-700" },
  Cancelled:    { label: "Cancelled",   classes: "bg-red-50 text-red-500 dark:bg-red-900/30 dark:text-red-400 border border-red-200 dark:border-red-700" },
};

function StatusBadge({ status, hideStatuses }: { status?: string; hideStatuses?: string[] }) {
  if (!status) return null;
  if (hideStatuses?.includes(status)) return null;
  const cfg = STATUS_CONFIG[status] ?? { label: status, classes: "bg-gray-100 text-gray-500 border border-gray-200" };
  return (
    <span className={`text-xs px-2 py-0.5 rounded-full font-semibold tracking-wide ${cfg.classes}`}>
      {cfg.label}
    </span>
  );
}

// ── Shared item row type ──────────────────────────────────────────────────────
interface ItemRow {
  drug?: string;
  drug_name?: string;
  dosage?: string;
  quantity?: number | string | null;
  uom?: string;
  patient_frequency?: string;
  medication_type?: string;
  is_prn?: number | boolean | string;
  dosage_form?: string;
  period?: string;
  instructions?: string;
  no_of_days?: number | string | null;
  route_of_administration?: string;
  date?: string;
  time?: string;
  end_date?: string;
  reference_no?: string;
  alternative_medicine?: string;
  alternative_medicine_name?: string;
  old_medicine_code?: string;
  old_medicine_name?: string;
  medication?: string;
}

function hasText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function formatMedicationSecondaryDetails(item: ItemRow): { label: string; value: string }[] {
  const details: { label: string; value: string }[] = [];

  if (hasText(item.instructions)) {
    details.push({ label: "Instructions", value: item.instructions.trim() });
  }
  if (hasText(item.dosage_form)) {
    details.push({ label: "Dosage form", value: item.dosage_form.trim() });
  }
  if (hasText(item.period)) {
    details.push({ label: "Period", value: item.period.trim() });
  }
  if (item.no_of_days != null && item.no_of_days !== "") {
    details.push({ label: "No. of days", value: String(item.no_of_days) });
  }
  if (hasText(item.route_of_administration)) {
    details.push({ label: "Route", value: item.route_of_administration.trim() });
  }
  if (hasText(item.date)) {
    details.push({ label: "Start date", value: item.date.trim() });
  }
  if (hasText(item.time)) {
    details.push({ label: "Time", value: item.time.trim() });
  }
  if (hasText(item.end_date)) {
    details.push({ label: "End date", value: item.end_date.trim() });
  }
  if (hasText(item.reference_no)) {
    details.push({ label: "Reference no.", value: item.reference_no.trim() });
  }
  if (hasText(item.alternative_medicine)) {
    const altLabel = hasText(item.alternative_medicine_name)
      ? `${item.alternative_medicine_name.trim()} (${item.alternative_medicine.trim()})`
      : item.alternative_medicine.trim();
    details.push({ label: "Alternative", value: altLabel });
  }
  if (hasText(item.old_medicine_code) && item.old_medicine_code.trim() !== (item.drug || "").trim()) {
    details.push({ label: "Old medicine code", value: item.old_medicine_code.trim() });
  }
  if (hasText(item.old_medicine_name) && item.old_medicine_name.trim() !== (item.drug_name || "").trim()) {
    details.push({ label: "Old medicine name", value: item.old_medicine_name.trim() });
  }
  if (hasText(item.medication) && item.medication.trim() !== (item.drug_name || "").trim()) {
    details.push({ label: "Medication", value: item.medication.trim() });
  }

  return details;
}

function medicationLineKey(orderName: string | undefined, idx: number, item: ItemRow): string {
  return `${orderName}::${idx}::${resolveMedicationItemCode(item)}`;
}

function medicationLineLabel(item: ItemRow): string {
  return resolveMedicationDisplayName(item);
}

const MED_ITEM_NAME_CELL =
  "px-3 py-2 align-top min-w-0 whitespace-normal break-words [overflow-wrap:anywhere]";
const MED_ALT_CELL =
  "px-2 py-2 w-[10rem] min-w-[10rem] max-w-[10rem] overflow-hidden align-top sticky right-0 bg-inherit";

function MedicationDrugCell({ item }: { item: ItemRow }) {
  const label = medicationLineLabel(item);
  const details = useMemo(
    () => formatMedicationSecondaryDetails(item),
    [
      item.instructions,
      item.dosage_form,
      item.period,
      item.no_of_days,
      item.route_of_administration,
      item.date,
      item.time,
      item.end_date,
      item.reference_no,
      item.alternative_medicine,
      item.alternative_medicine_name,
      item.old_medicine_code,
      item.old_medicine_name,
      item.medication,
      item.drug,
      item.drug_name,
    ]
  );
  const triggerRef = useRef<HTMLSpanElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const tooltip = tooltipRef.current;
    if (!trigger || !tooltip) return;

    const triggerRect = trigger.getBoundingClientRect();
    const tooltipRect = tooltip.getBoundingClientRect();
    const gap = 8;
    const margin = 8;

    const spaceAbove = triggerRect.top - margin;
    const spaceBelow = window.innerHeight - triggerRect.bottom - margin;

    let top: number;
    if (spaceBelow >= tooltipRect.height + gap || spaceBelow >= spaceAbove) {
      top = triggerRect.bottom + gap;
    } else {
      top = triggerRect.top - tooltipRect.height - gap;
    }

    top = Math.max(margin, Math.min(top, window.innerHeight - tooltipRect.height - margin));

    let left = triggerRect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - tooltipRect.width - margin));

    setCoords((prev) => {
      if (prev?.top === top && prev?.left === left) return prev;
      return { top, left };
    });
  }, []);

  useLayoutEffect(() => {
    if (!hovered) return;
    updatePosition();
  }, [hovered, details, updatePosition]);

  useEffect(() => {
    if (!hovered) return;
    const onScrollOrResize = () => updatePosition();
    window.addEventListener("scroll", onScrollOrResize, true);
    window.addEventListener("resize", onScrollOrResize);
    return () => {
      window.removeEventListener("scroll", onScrollOrResize, true);
      window.removeEventListener("resize", onScrollOrResize);
    };
  }, [hovered, updatePosition]);

  if (!details.length) {
    return <span className="break-words [overflow-wrap:anywhere]">{label}</span>;
  }

  const tooltip =
    hovered && typeof document !== "undefined"
      ? createPortal(
          <div
            ref={tooltipRef}
            role="tooltip"
            className="fixed z-[10100] w-max min-w-[16rem] max-w-sm pointer-events-none"
            style={{
              top: coords?.top ?? 0,
              left: coords?.left ?? 0,
              visibility: coords ? "visible" : "hidden",
            }}
          >
            <div className="rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-800 px-3 py-2 shadow-lg text-left">
              <div className="space-y-1.5">
                {details.map(({ label: detailLabel, value }) => (
                  <div key={detailLabel}>
                    <div className="text-[10px] font-bold uppercase tracking-wide text-gray-400 dark:text-gray-500">
                      {detailLabel}
                    </div>
                    <div className="text-[11px] text-gray-700 dark:text-gray-200 whitespace-pre-wrap break-words">
                      {value}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <span
        ref={triggerRef}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => {
          setHovered(false);
          setCoords(null);
        }}
        className="cursor-help underline decoration-dotted decoration-gray-300 dark:decoration-gray-600 underline-offset-2 break-words [overflow-wrap:anywhere]"
      >
        {label}
      </span>
      {hasText(item.instructions) && (
        <span className="mt-1 block text-xs text-gray-700 dark:text-gray-200 whitespace-pre-wrap break-words">
          <span className="font-semibold">Notes: </span>{item.instructions}
        </span>
      )}
      {tooltip}
    </>
  );
}

// ── Alternative drug search modal ─────────────────────────────────────────────
function AlternativeDrugSearchModal({
  isOpen,
  onClose,
  drugCode,
  drugName,
  value,
  onChange,
}: {
  isOpen: boolean;
  onClose: () => void;
  drugCode: string;
  drugName?: string;
  value: string;
  onChange: (value: string, itemName?: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [options, setOptions] = useState<ItemAlternativeOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setQuery("");
      setDebouncedQuery("");
      setOptions([]);
      setLoading(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => setDebouncedQuery(query), 300);
    return () => window.clearTimeout(timer);
  }, [isOpen, query]);

  useEffect(() => {
    if (!isOpen) return;

    let cancelled = false;
    setLoading(true);

    void searchPosStockItemsForAlternative(debouncedQuery, drugCode || undefined).then((results) => {
      if (cancelled) return;
      setOptions(results);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, debouncedQuery, drugCode]);

  if (!isOpen) return null;

  const handleSelect = (itemCode: string, itemName?: string) => {
    onChange(itemCode, itemName);
    onClose();
  };

  const modal = (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div
        className="relative bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-lg max-h-[80vh] flex flex-col border border-gray-200 dark:border-gray-700"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-gray-200 dark:border-gray-700">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-gray-900 dark:text-white">Select alternative drug</h3>
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 truncate">
              For: <span className="font-medium text-gray-700 dark:text-gray-300">{drugName || drugCode}</span>
            </p>
            <p className="text-[10px] text-gray-400 dark:text-gray-500 mt-1">
              Showing in-stock items from this POS profile
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-gray-400 hover:text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-gray-100 dark:border-gray-800">
          <div className="relative">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search by item name or code…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-orange-500"
              autoFocus
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto min-h-0 px-2 py-2">
          {loading ? (
            <div className="py-12 text-center text-sm text-gray-500">Loading items…</div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => handleSelect("")}
                className={`w-full text-left px-3 py-3 rounded-lg mb-1 transition-colors ${
                  !value
                    ? "bg-orange-50 dark:bg-orange-900/20 ring-1 ring-orange-200 dark:ring-orange-800"
                    : "hover:bg-gray-50 dark:hover:bg-gray-800"
                }`}
              >
                <div className="text-sm font-medium text-gray-700 dark:text-gray-300">
                  {value ? "Remove alternative" : "No alternative"}
                </div>
                <div className="text-xs text-gray-500 mt-0.5">
                  {value
                    ? "Clear the mapped drug and use the original line only"
                    : "Use the prescribed / original drug only"}
                </div>
              </button>
              {options.length > 0 ? (
                options.map((opt) => (
                  <button
                    key={opt.item_code}
                    type="button"
                    onClick={() => handleSelect(opt.item_code, opt.item_name)}
                    className={`w-full text-left px-3 py-3 rounded-lg mb-1 transition-colors ${
                      value === opt.item_code
                        ? "bg-orange-50 dark:bg-orange-900/20 ring-1 ring-orange-200 dark:ring-orange-800"
                        : "hover:bg-gray-50 dark:hover:bg-gray-800"
                    }`}
                  >
                    <div className="text-sm font-semibold text-gray-900 dark:text-white">{opt.item_name}</div>
                    <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 flex flex-wrap gap-x-3">
                      <span className="font-mono">{opt.item_code}</span>
                      <span>Stock: {opt.available}</span>
                    </div>
                  </button>
                ))
              ) : (
                <div className="py-10 text-center text-sm text-gray-500">
                  {debouncedQuery.trim() ? "No matching in-stock items" : "No in-stock items available"}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modal, document.body) : modal;
}

// ── Alternative drug cell: compact label + search / clear ────────────────────
function AlternativeDrugSelect({
  drugCode,
  drugName,
  value,
  selectedLabel,
  lowStock,
  onChange,
}: {
  drugCode?: string;
  drugName?: string;
  value: string;
  selectedLabel?: string;
  lowStock: boolean;
  onChange: (value: string, itemName?: string) => void;
}) {
  const [modalOpen, setModalOpen] = useState(false);
  const searchKey = (drugCode || "").trim() || "__legacy__";
  const displayLabel = value ? selectedLabel || value : "";

  return (
    <>
      {/* Fixed width so one long alt name cannot stretch the column for other rows */}
      <div className="flex items-center gap-1 w-[152px] max-w-[152px]">
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          className={`flex-1 min-w-0 overflow-hidden text-left truncate text-xs rounded-md px-1.5 py-1 border transition-colors ${
            value
              ? "border-orange-200 dark:border-orange-800 bg-orange-50/60 dark:bg-orange-900/15 text-gray-800 dark:text-gray-200 font-medium hover:bg-orange-50 dark:hover:bg-orange-900/25"
              : lowStock
              ? "border-transparent text-amber-700 dark:text-amber-400 hover:bg-amber-50/40 dark:hover:bg-amber-900/10"
              : "border-transparent text-gray-400 dark:text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-800"
          }`}
          title={value ? `${displayLabel} (${value}) — click to change` : "Search alternative drug"}
        >
          {value ? displayLabel : lowStock ? "Required" : "—"}
        </button>
        <button
          type="button"
          onClick={() => setModalOpen(true)}
          title={value ? "Change alternative" : "Search alternative drug"}
          className={`flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-md border transition-colors ${
            lowStock && !value
              ? "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700"
              : value
              ? "border-orange-300 dark:border-orange-700 bg-orange-50 dark:bg-orange-900/20 text-orange-600 hover:bg-orange-100"
              : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-500 hover:bg-gray-50 dark:hover:bg-gray-700"
          }`}
        >
          <Search size={14} />
        </button>
        {value ? (
          <button
            type="button"
            onClick={() => onChange("")}
            title="Remove alternative"
            className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-md border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-500 hover:text-red-600 hover:border-red-300 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
          >
            <X size={14} />
          </button>
        ) : (
          // Keep search button position aligned across rows when no clear button
          <span className="flex-shrink-0 w-7 h-7" aria-hidden />
        )}
      </div>

      <AlternativeDrugSearchModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        drugCode={searchKey}
        drugName={drugName}
        value={value}
        onChange={onChange}
      />
    </>
  );
}

/**
 * Quantity pushed to the cart when a medication-order line is dispensed.
 *
 * The prescribed quantity on the order (e.g. "500 mg") is clinical and is kept
 * for visibility only — POS dispenses in UNIT/PACK, so pharmacists confirm the
 * real quantity inside the cart. Stock is therefore never validated against the
 * prescription quantity; it is validated against what actually goes to the cart.
 */
const DEFAULT_DISPENSE_CART_QTY = 1;

function formatMedicationQty(item: ItemRow) {
  if (item.quantity == null) return "—";
  // Only show UOM when it exists on the medication order line (no POS default fallback).
  const uom = item.uom?.trim() || "";
  return `${item.quantity}${uom ? ` ${uom}` : ""}`;
}

// ── Reusable items table ──────────────────────────────────────────────────────
function ItemsTable({
  items,
  selectable,
  selectedKeys,
  onToggle,
  orderName,
  productAvailability,
  alternativeDrugs,
  alternativeDrugLabels,
  onAlternativeChange,
  showDetailsOnHover,
  hospitalMode,
  defaultUom: _defaultUom,
}: {
  items: ItemRow[];
  selectable?: boolean;
  selectedKeys?: Set<string>;
  onToggle?: (key: string) => void;
  orderName?: string;
  productAvailability?: Record<string, number>;
  alternativeDrugs?: Record<string, string>;
  alternativeDrugLabels?: Record<string, string>;
  onAlternativeChange?: (key: string, value: string, itemName?: string) => void;
  showDetailsOnHover?: boolean;
  hospitalMode?: boolean;
  defaultUom?: string;
}) {
  if (!items.length) return null;
  const isPrn = (v: ItemRow["is_prn"]) => v === 1 || v === true || v === "1";

  return (
    <div className="rounded-lg border border-gray-200 dark:border-gray-700 text-xs overflow-x-auto">
      <table className="w-full table-fixed">
        <thead>
          <tr className="bg-gray-50 dark:bg-gray-800/70 text-[10px] font-bold uppercase tracking-wider text-gray-400 dark:text-gray-500">
            {selectable && <th className="px-3 py-2 w-8" />}
            <th className="px-3 py-2 text-left w-[32%]">Drug</th>
            <th className="px-3 py-2 text-left w-[12%]">Dosage</th>
            <th className="px-3 py-2 text-left w-[10%]">Qty</th>
            <th className="px-3 py-2 text-left w-[14%]">Frequency</th>
            <th className="px-3 py-2 text-left w-[12%]">Type</th>
            <th className="px-3 py-2 text-center w-12">PRN</th>
            {productAvailability && <th className="px-3 py-2 text-left w-14">Stock</th>}
            {onAlternativeChange && (
              <th className={`${MED_ALT_CELL} text-left font-bold`}>Alt. Drug</th>
            )}
           </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
          {items.map((item, idx) => {
            const itemKey = medicationLineKey(orderName, idx, item);
            const lineCode = resolveMedicationItemCode(item);
            const checked = selectedKeys?.has(itemKey) ?? false;
            const avail = lineCode ? productAvailability?.[lineCode] : undefined;
            // Prescribed qty (item.quantity) is display-only: stock is validated against
            // the qty that is actually added to the cart, not the scripted qty.
            const lowStock =
              avail !== undefined && avail < DEFAULT_DISPENSE_CART_QTY;
            return (
              <tr
                key={idx}
                onClick={selectable && onToggle ? () => onToggle(itemKey) : undefined}
                className={`transition-colors
                  ${selectable ? "cursor-pointer" : ""}
                  ${checked
                    ? "bg-orange-50 dark:bg-orange-900/20"
                    : selectable
                    ? "bg-white dark:bg-gray-900 hover:bg-orange-50/50 dark:hover:bg-orange-900/10"
                    : "bg-white dark:bg-gray-900 hover:bg-gray-50 dark:hover:bg-gray-800/40"
                  }`}
              >
                {selectable && (
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggle?.(itemKey)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-3.5 h-3.5 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
                    />
                   </td>
                )}
                <td className={`${MED_ITEM_NAME_CELL} font-semibold text-gray-800 dark:text-gray-200`}>
                  {showDetailsOnHover ? <MedicationDrugCell item={item} /> : medicationLineLabel(item)}
                 </td>
                <td className="px-3 py-2 text-gray-500 dark:text-gray-400 whitespace-normal break-words [overflow-wrap:anywhere] align-top">
                  {item.dosage || "—"}
                 </td>
                <td className="px-3 py-2 text-gray-500 dark:text-gray-400 whitespace-nowrap align-top">
                  {formatMedicationQty(item)}
                 </td>
                <td className="px-3 py-2 text-gray-500 dark:text-gray-400 whitespace-normal break-words [overflow-wrap:anywhere] align-top">
                  {item.patient_frequency || "—"}
                 </td>
                <td className="px-3 py-2 text-gray-500 dark:text-gray-400 whitespace-normal break-words [overflow-wrap:anywhere] align-top">
                  {item.medication_type || "—"}
                 </td>
                <td className="px-3 py-2 text-center">
                  {isPrn(item.is_prn)
                    ? <span className="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">PRN</span>
                    : <span className="text-gray-300 dark:text-gray-600">—</span>
                  }
                 </td>
                {productAvailability && (
                  <td className={`px-3 py-2 whitespace-nowrap ${lowStock ? "text-red-600 font-semibold" : "text-gray-500"}`}>
                    {avail === undefined ? "N/A" : avail}
                  </td>
                )}
                {onAlternativeChange && (
                  <td
                    className={MED_ALT_CELL}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <AlternativeDrugSelect
                      drugCode={lineCode}
                      drugName={medicationLineLabel(item)}
                      value={alternativeDrugs?.[itemKey] || ""}
                      selectedLabel={alternativeDrugLabels?.[itemKey]}
                      lowStock={!!lowStock}
                      onChange={(next, itemName) => onAlternativeChange?.(itemKey, next, itemName)}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ── Main modal ────────────────────────────────────────────────────────────────

function resolvePatientFileUrl(path?: string | null): string {
  if (!path?.trim()) return "";
  const trimmed = path.trim();
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed;
  const base = typeof window !== "undefined" ? window.location.origin : "";
  return `${base}${trimmed.startsWith("/") ? trimmed : `/${trimmed}`}`;
}

function openPatientUploadDocument(url: string, print = false) {
  const fullUrl = resolvePatientFileUrl(url);
  if (!fullUrl) return;
  const popup = window.open(fullUrl, "_blank", "noopener,noreferrer");
  if (print && popup) {
    popup.addEventListener("load", () => {
      try {
        popup.print();
      } catch {
        /* ignore */
      }
    });
  }
}

function getUploadDocumentLabel(doc: PatientUploadDocument): string {
  return doc.file_name?.trim() || doc.document_name?.trim() || doc.document_type?.trim() || "Document";
}

function formatLegacyAmount(value: number | string | null | undefined): string {
  if (value == null || value === "") return "—";
  const n = typeof value === "number" ? value : Number(value);
  if (Number.isNaN(n)) return String(value);
  return n.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 3 });
}

function LegacyItemsTable({
  items,
  txnName,
  selectable,
  selectedKeys,
  onToggle,
  productAvailability,
  alternativeDrugs,
  alternativeDrugLabels,
  onAlternativeChange,
  lineKeyFn,
}: {
  items: LegacyDispensedMedicationItem[];
  txnName: string;
  selectable?: boolean;
  selectedKeys?: Set<string>;
  onToggle?: (key: string) => void;
  productAvailability?: Record<string, number>;
  alternativeDrugs?: Record<string, string>;
  alternativeDrugLabels?: Record<string, string>;
  onAlternativeChange?: (key: string, value: string, itemName?: string) => void;
  lineKeyFn?: (txnName: string, idx: number, item: LegacyDispensedMedicationItem) => string;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-700">
      <table className="w-full table-fixed text-sm">
        <thead className="bg-slate-50 dark:bg-slate-800/80 text-xs uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <tr>
            {selectable && <th className="px-3 py-2 w-8" />}
            <th className="px-3 py-2 text-left font-semibold w-10">#</th>
            <th className="px-3 py-2 text-left font-semibold w-[28%]">Item</th>
            <th className="px-3 py-2 text-right font-semibold w-14">Qty</th>
            <th className="px-3 py-2 text-left font-semibold w-14">UOM</th>
            <th className="px-3 py-2 text-right font-semibold w-16">Rate</th>
            <th className="px-3 py-2 text-right font-semibold w-16">Amount</th>
            <th className="px-3 py-2 text-left font-semibold w-[12%]">Batch</th>
            <th className="px-3 py-2 text-left font-semibold w-20">Expiry</th>
            {productAvailability && <th className="px-3 py-2 text-left font-semibold whitespace-nowrap w-14">Stock</th>}
            {onAlternativeChange && (
              <th className={`${MED_ALT_CELL} text-left font-semibold`}>
                Alt. Drug
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-700 bg-white dark:bg-gray-900/40">
          {items.map((item, idx) => {
            const itemKey = lineKeyFn
              ? lineKeyFn(txnName, idx, item)
              : legacyMedicationLineKey(txnName, idx, item);
            const lineCode = resolveLegacyMedicationItemCode(item);
            const altCode = alternativeDrugs?.[itemKey]?.trim() || "";
            const checked = selectedKeys?.has(itemKey) ?? false;
            const stockCode = altCode || lineCode;
            const avail = stockCode ? productAvailability?.[stockCode] : undefined;
            // Legacy codes often are not current Items — treat missing/zero stock as needing an alternative.
            // Validate against the default cart qty, never the prescribed/displayed qty.
            const needsAlternative =
              !altCode && (avail === undefined || avail < DEFAULT_DISPENSE_CART_QTY);
            const lowStock =
              !!altCode && avail !== undefined && avail < DEFAULT_DISPENSE_CART_QTY;
            return (
              <tr
                key={item.name || `${item.item_num || "item"}-${idx}`}
                onClick={selectable && onToggle ? () => onToggle(itemKey) : undefined}
                className={`transition-colors ${selectable ? "cursor-pointer" : ""} ${
                  checked
                    ? "bg-orange-50 dark:bg-orange-900/20"
                    : selectable
                      ? "hover:bg-orange-50/50 dark:hover:bg-orange-900/10"
                      : ""
                }`}
              >
                {selectable && (
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => onToggle?.(itemKey)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-3.5 h-3.5 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer"
                    />
                  </td>
                )}
                <td className="px-3 py-2 text-slate-500 tabular-nums">{item.sr_num ?? idx + 1}</td>
                <td className={MED_ITEM_NAME_CELL}>
                  <div className="font-medium text-slate-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {resolveLegacyMedicationDisplayName(item)}
                  </div>
                  {lineCode ? (
                    <div className="text-xs text-slate-400 font-mono mt-0.5 break-all">{lineCode}</div>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-800 dark:text-slate-200">
                  {formatLegacyAmount(item.show_qty)}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{item.show_uom || "—"}</td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-800 dark:text-slate-200">
                  {formatLegacyAmount(item.show_rate)}
                </td>
                <td className="px-3 py-2 text-right tabular-nums font-medium text-slate-900 dark:text-white">
                  {formatLegacyAmount(item.show_amt)}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300 font-mono text-xs">
                  {item.ais_batch_num || "—"}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300 tabular-nums text-xs">
                  {item.item_expiry_date ? String(item.item_expiry_date).slice(0, 10) : "—"}
                </td>
                {productAvailability && (
                  <td
                    className={`px-3 py-2 whitespace-nowrap ${
                      lowStock
                        ? "text-red-600 font-semibold"
                        : "text-gray-500 dark:text-gray-400"
                    }`}
                  >
                    {avail === undefined ? (altCode ? "N/A" : "Map alt") : avail}
                  </td>
                )}
                {onAlternativeChange && (
                  <td
                    className={MED_ALT_CELL}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <AlternativeDrugSelect
                      drugCode={lineCode || undefined}
                      drugName={resolveLegacyMedicationDisplayName(item)}
                      value={altCode}
                      selectedLabel={alternativeDrugLabels?.[itemKey]}
                      lowStock={needsAlternative || lowStock}
                      onChange={(next, itemName) => onAlternativeChange?.(itemKey, next, itemName)}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SubscriptionItemsTable({
  items,
  planName,
  selectable,
  selectedKeys,
  onToggle,
  productAvailability,
  alternativeDrugs,
  alternativeDrugLabels,
  onAlternativeChange,
}: {
  items: SubscriptionMedicationPlanItem[];
  planName: string;
  selectable?: boolean;
  selectedKeys?: Set<string>;
  onToggle?: (key: string) => void;
  productAvailability?: Record<string, number>;
  alternativeDrugs?: Record<string, string>;
  alternativeDrugLabels?: Record<string, string>;
  onAlternativeChange?: (key: string, value: string, itemName?: string) => void;
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-teal-200 dark:border-teal-800/50">
      <table className="w-full table-fixed text-sm">
        <thead className="bg-teal-50 dark:bg-teal-900/30 text-xs uppercase tracking-wide text-teal-700/80 dark:text-teal-300/80">
          <tr>
            {selectable && <th className="px-3 py-2 w-8" />}
            <th className="px-3 py-2 text-left font-semibold w-[32%]">Drug</th>
            <th className="px-3 py-2 text-left font-semibold w-[14%]">Dosage</th>
            <th className="px-3 py-2 text-right font-semibold w-20">Qty / cycle</th>
            <th className="px-3 py-2 text-left font-semibold w-[16%]">Frequency</th>
            <th className="px-3 py-2 text-center font-semibold w-14">Active</th>
            {productAvailability && <th className="px-3 py-2 text-left font-semibold w-14">Stock</th>}
            {onAlternativeChange && (
              <th className={`${MED_ALT_CELL} text-left font-semibold`}>
                Alt. Drug
              </th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-teal-100 dark:divide-teal-900/40 bg-white dark:bg-gray-900/40">
          {items.map((item, idx) => {
            const itemKey = subscriptionMedicationLineKey(planName, idx, item);
            const lineCode = resolveSubscriptionItemCode(item);
            const altCode = alternativeDrugs?.[itemKey]?.trim() || "";
            const checked = selectedKeys?.has(itemKey) ?? false;
            const stockCode = altCode || lineCode;
            const avail = stockCode ? productAvailability?.[stockCode] : undefined;
            // Validate against the default cart qty, never the prescribed/displayed qty.
            const needsAlternative =
              !altCode && (avail === undefined || avail < DEFAULT_DISPENSE_CART_QTY);
            const lowStock =
              !!altCode && avail !== undefined && avail < DEFAULT_DISPENSE_CART_QTY;
            const inactive = item.is_active === 0;
            return (
              <tr
                key={item.name || `${lineCode}-${idx}`}
                onClick={selectable && onToggle && !inactive ? () => onToggle(itemKey) : undefined}
                className={`transition-colors ${selectable && !inactive ? "cursor-pointer" : ""} ${
                  inactive
                    ? "opacity-50"
                    : checked
                      ? "bg-orange-50 dark:bg-orange-900/20"
                      : selectable
                        ? "hover:bg-orange-50/50 dark:hover:bg-orange-900/10"
                        : ""
                }`}
              >
                {selectable && (
                  <td className="px-3 py-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={inactive}
                      onChange={() => onToggle?.(itemKey)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-3.5 h-3.5 rounded border-gray-300 text-orange-600 focus:ring-orange-500 cursor-pointer disabled:cursor-not-allowed"
                    />
                  </td>
                )}
                <td className={MED_ITEM_NAME_CELL}>
                  <div className="font-medium text-slate-900 dark:text-white break-words [overflow-wrap:anywhere]">
                    {resolveSubscriptionItemDisplayName(item)}
                  </div>
                  {lineCode ? (
                    <div className="text-xs text-slate-400 font-mono mt-0.5 break-all">{lineCode}</div>
                  ) : null}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-normal break-words [overflow-wrap:anywhere] align-top">
                  {item.dosage != null && item.dosage !== "" ? String(item.dosage) : "—"}
                </td>
                <td className="px-3 py-2 text-right tabular-nums text-slate-800 dark:text-slate-200">
                  {item.qty_per_cycle ?? 1}
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-300 whitespace-normal break-words [overflow-wrap:anywhere] align-top">
                  {item.patient_frequency || "—"}
                </td>
                <td className="px-3 py-2 text-center">
                  {inactive ? (
                    <span className="text-[10px] font-semibold text-gray-400">Off</span>
                  ) : (
                    <span className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">On</span>
                  )}
                </td>
                {productAvailability && (
                  <td className="px-3 py-2 whitespace-nowrap text-gray-500 dark:text-gray-400">
                    {avail === undefined ? (altCode ? "N/A" : "Map alt") : avail}
                  </td>
                )}
                {onAlternativeChange && (
                  <td
                    className={MED_ALT_CELL}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <AlternativeDrugSelect
                      drugCode={lineCode || undefined}
                      drugName={resolveSubscriptionItemDisplayName(item)}
                      value={altCode}
                      selectedLabel={alternativeDrugLabels?.[itemKey]}
                      lowStock={needsAlternative || lowStock}
                      onChange={(next, itemName) => onAlternativeChange?.(itemKey, next, itemName)}
                    />
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function InpatientMedicationOrdersModal({
  isOpen,
  onClose,
  pendingOrders,
  historyOrders,
  legacyDispensedOrders = [],
  posDispensedOrders = [],
  subscriptionPlans = [],
  selectedOrders,
  onToggleOrder,
  onAddToCart,
  selectedHistoryItems,
  onToggleHistoryItem,
  onAddHistoryItemsToCart,
  selectedLegacyItems = new Set(),
  onToggleLegacyItem,
  onAddLegacyItemsToCart,
  selectedSubscriptionItems = new Set(),
  onToggleSubscriptionItem,
  onAddSubscriptionItemsToCart,
  onCreateVisit,
  onSelectVisit,
  onReloadPendingOrders,
  creatingVisit = false,
  patientName,
  patientId,
  isHospitalMode = false,
  defaultUom,
  lastCreatedVisit = null,
  patientVisitCreatedSignal = 0,
  patientHistory = null,
  productAvailability = {},
}: InpatientMedicationOrdersModalProps) {
  const [activeTab, setActiveTab] = useState<"pending" | "history" | "visit" | "patient_history" | "legacy_dispensed" | "monthly_medication">("pending");
  const [alternativeDrugs, setAlternativeDrugs] = useState<Record<string, string>>({});
  const [alternativeDrugLabels, setAlternativeDrugLabels] = useState<Record<string, string>>({});
  const [historyAlternativeDrugs, setHistoryAlternativeDrugs] = useState<Record<string, string>>({});
  const [historyAlternativeDrugLabels, setHistoryAlternativeDrugLabels] = useState<Record<string, string>>({});
  const [legacyAlternativeDrugs, setLegacyAlternativeDrugs] = useState<Record<string, string>>({});
  const [legacyAlternativeDrugLabels, setLegacyAlternativeDrugLabels] = useState<Record<string, string>>({});
  const [subscriptionAlternativeDrugs, setSubscriptionAlternativeDrugs] = useState<Record<string, string>>({});
  const [subscriptionAlternativeDrugLabels, setSubscriptionAlternativeDrugLabels] = useState<Record<string, string>>({});
  const [expandedHistoryOrders, setExpandedHistoryOrders] = useState<Set<string>>(new Set());
  const [expandedLegacyOrders, setExpandedLegacyOrders] = useState<Set<string>>(new Set());
  const [expandedSubscriptionPlans, setExpandedSubscriptionPlans] = useState<Set<string>>(new Set());
  const [reminderPlan, setReminderPlan] = useState<SubscriptionMedicationPlan | null>(null);
  const [expandedDiagnosisEntries, setExpandedDiagnosisEntries] = useState<Set<string>>(new Set());
  const [expandedPatientHistoryOrders, setExpandedPatientHistoryOrders] = useState<Set<string>>(new Set());
  const [openPrintMenuFor, setOpenPrintMenuFor] = useState<string | null>(null);
  const [printMenuPosition, setPrintMenuPosition] = useState<{ top: number; right: number } | null>(null);
  const [medicationOrderPrintFormats, setMedicationOrderPrintFormats] = useState<string[]>(["Standard"]);
  const [openPharmacyVisits, setOpenPharmacyVisits] = useState<OpenPharmacyPatientVisit[]>([]);
  const [loadingOpenVisits, setLoadingOpenVisits] = useState(false);
  const [includeClosedVisits, setIncludeClosedVisits] = useState(false);
  const [includeAllVisitTypes, setIncludeAllVisitTypes] = useState(false);
  const [closedVisitFrom, setClosedVisitFrom] = useState(() => defaultClosedVisitRange().from);
  const [closedVisitTo, setClosedVisitTo] = useState(() => defaultClosedVisitRange().to);
  const [showClosedVisitRangeModal, setShowClosedVisitRangeModal] = useState(false);
  const [includeUnsignedPending, setIncludeUnsignedPending] = useState(false);
  const [loadingUnsignedPending, setLoadingUnsignedPending] = useState(false);
  const [showDispenseExportModal, setShowDispenseExportModal] = useState(false);
  const [dispenseExportFormat, setDispenseExportFormat] = useState<"pdf" | "excel">("pdf");
  const [dispenseExportFrom, setDispenseExportFrom] = useState(() => defaultExportRange().from);
  const [dispenseExportTo, setDispenseExportTo] = useState(() => defaultExportRange().to);
  const [exportingDispenseHistory, setExportingDispenseHistory] = useState(false);
  const printButtonRef = useRef<HTMLButtonElement | null>(null);
  const { posDetails } = usePOSDetails();
  const MEDICATION_ORDER_DOCTYPE = "Patient Medication Order";

  const openDispenseExportModal = (format: "pdf" | "excel") => {
    if (!patientId) {
      toast.error("Select a patient first.");
      return;
    }
    const range = defaultExportRange();
    setDispenseExportFrom(range.from);
    setDispenseExportTo(range.to);
    setDispenseExportFormat(format);
    setShowDispenseExportModal(true);
  };

  const confirmDispenseHistoryExport = async () => {
    if (!patientId) {
      toast.error("Select a patient first.");
      return;
    }
    let from = dispenseExportFrom;
    let to = dispenseExportTo;
    if (!from || !to) {
      toast.error("Choose both from and to dates.");
      return;
    }
    if (from > to) {
      [from, to] = [to, from];
      setDispenseExportFrom(from);
      setDispenseExportTo(to);
    }

    setExportingDispenseHistory(true);
    try {
      const [legacy, pos] = await Promise.all([
        getPatientLegacyDispensedMedications(patientId, 500, { fromDate: from, toDate: to }),
        getPatientPosDispensedMedications(patientId, 500, { fromDate: from, toDate: to }),
      ]);
      const lines = patientDispensesToReportLines({ pos, legacy });
      if (!lines.length) {
        toast.error("No dispensed medicine found in this date range.");
        return;
      }
      if (dispenseExportFormat === "excel") {
        exportDispenseHistoryToCSV(lines, `dispensed_history_${patientId}`);
        toast.success(`Exported ${lines.length} line(s) to Excel`);
      } else {
        await exportDispenseHistoryToPDF(
          lines,
          {
            title: "Dispensed Medicine Report",
            patientName: patientName || patientId,
            fromDate: from,
            toDate: to,
          },
        posDetails && typeof posDetails.cost_center === "string" ? posDetails.cost_center : undefined
        );
        toast.success("PDF report ready to print");
      }
      setShowDispenseExportModal(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to export dispensed history");
    } finally {
      setExportingDispenseHistory(false);
    }
  };

  const loadOpenPharmacyVisits = useCallback(async (opts?: {
    includeClosed?: boolean;
    allVisitTypes?: boolean;
    fromDate?: string;
    toDate?: string;
  }) => {
    if (!patientId || !isHospitalMode) {
      setOpenPharmacyVisits([]);
      return;
    }
    setLoadingOpenVisits(true);
    try {
      const includeClosed = opts?.includeClosed ?? includeClosedVisits;
      const allVisitTypes = opts?.allVisitTypes ?? includeAllVisitTypes;
      const visits = await getOpenPharmacyPatientVisits(patientId, {
        limit: includeClosed ? 50 : 20,
        includeClosed,
        allVisitTypes,
        fromDate: includeClosed ? (opts?.fromDate ?? closedVisitFrom) : undefined,
        toDate: includeClosed ? (opts?.toDate ?? closedVisitTo) : undefined,
      });
      setOpenPharmacyVisits(visits);
    } finally {
      setLoadingOpenVisits(false);
    }
  }, [patientId, isHospitalMode, includeClosedVisits, includeAllVisitTypes, closedVisitFrom, closedVisitTo]);

  const toggleAllVisitTypes = async () => {
    const next = !includeAllVisitTypes;
    setIncludeAllVisitTypes(next);
    await loadOpenPharmacyVisits({ includeClosed: includeClosedVisits, allVisitTypes: next });
  };

  const handleToggleUnsignedPending = async () => {
    if (!onReloadPendingOrders) return;
    const next = !includeUnsignedPending;
    setLoadingUnsignedPending(true);
    try {
      await onReloadPendingOrders(next);
      setIncludeUnsignedPending(next);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to reload pending orders");
    } finally {
      setLoadingUnsignedPending(false);
    }
  };

  const applyClosedVisitRange = async () => {
    let from = closedVisitFrom;
    let to = closedVisitTo;
    if (from && to && from > to) {
      [from, to] = [to, from];
      setClosedVisitFrom(from);
      setClosedVisitTo(to);
    }
    setIncludeClosedVisits(true);
    setShowClosedVisitRangeModal(false);
    await loadOpenPharmacyVisits({ includeClosed: true, allVisitTypes: includeAllVisitTypes, fromDate: from, toDate: to });
  };

  const clearClosedVisitFilter = async () => {
    setIncludeClosedVisits(false);
    const range = defaultClosedVisitRange();
    setClosedVisitFrom(range.from);
    setClosedVisitTo(range.to);
    setShowClosedVisitRangeModal(false);
    await loadOpenPharmacyVisits({ includeClosed: false, allVisitTypes: includeAllVisitTypes });
  };

  useEffect(() => {
    if (!isOpen) {
      setActiveTab("pending");
      setExpandedHistoryOrders(new Set());
      setExpandedLegacyOrders(new Set());
      setExpandedSubscriptionPlans(new Set());
      setExpandedDiagnosisEntries(new Set());
      setExpandedPatientHistoryOrders(new Set());
      setOpenPrintMenuFor(null);
      setPrintMenuPosition(null);
      setAlternativeDrugs({});
      setAlternativeDrugLabels({});
      setHistoryAlternativeDrugs({});
      setHistoryAlternativeDrugLabels({});
      setLegacyAlternativeDrugs({});
      setLegacyAlternativeDrugLabels({});
      setSubscriptionAlternativeDrugs({});
      setSubscriptionAlternativeDrugLabels({});
      setOpenPharmacyVisits([]);
      setIncludeClosedVisits(false);
      setIncludeAllVisitTypes(false);
      const range = defaultClosedVisitRange();
      setClosedVisitFrom(range.from);
      setClosedVisitTo(range.to);
      setShowClosedVisitRangeModal(false);
      setIncludeUnsignedPending(false);
      setLoadingUnsignedPending(false);
      setShowDispenseExportModal(false);
      setExportingDispenseHistory(false);
      const exportRange = defaultExportRange();
      setDispenseExportFrom(exportRange.from);
      setDispenseExportTo(exportRange.to);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || !isHospitalMode || !patientId) return;
    void loadOpenPharmacyVisits({ includeClosed: includeClosedVisits });
    // Intentionally only re-run when patient/modal/visit-create signal changes — not on every filter tweak.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, isHospitalMode, patientId, patientVisitCreatedSignal]);

  // Legacy + POS dispenses open by default.
  useEffect(() => {
    if (!isOpen) return;
    setExpandedLegacyOrders(new Set([
      ...legacyDispensedOrders.map((t) => `legacy::${t.name}`),
      ...posDispensedOrders.map((t) => `pos::${t.name}`),
    ]));
  }, [isOpen, legacyDispensedOrders, posDispensedOrders]);

  // Prescription history orders open by default so items (with checkboxes / alt) are visible.
  useEffect(() => {
    if (!isOpen) return;
    setExpandedHistoryOrders(new Set(historyOrders.map((o) => o.name)));
  }, [isOpen, historyOrders]);

  // Subscription plans open by default.
  useEffect(() => {
    if (!isOpen) return;
    setExpandedSubscriptionPlans(new Set(subscriptionPlans.map((p) => p.name)));
  }, [isOpen, subscriptionPlans]);

  useEffect(() => {
    if (!isOpen) setReminderPlan(null);
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && isHospitalMode && patientVisitCreatedSignal > 0) {
      setActiveTab("visit");
    }
  }, [isOpen, isHospitalMode, patientVisitCreatedSignal]);

  useEffect(() => {
    if (!isOpen) return;
    void getPrintFormatsForDoctype(MEDICATION_ORDER_DOCTYPE).then(({ formats }) => {
      setMedicationOrderPrintFormats(formats.length ? formats : ["Standard"]);
    });
  }, [isOpen]);

  const dispensedHistory = useMemo(() => {
    type CombinedRow =
      | { source: "legacy"; key: string; date: string; txn: LegacyDispensedTransaction }
      | { source: "pos"; key: string; date: string; txn: PosDispensedTransaction };
    const rows: CombinedRow[] = [];
    for (const txn of legacyDispensedOrders) {
      rows.push({
        source: "legacy",
        key: `legacy::${txn.name}`,
        date: String(txn.trans_date || txn.date_created || ""),
        txn,
      });
    }
    for (const txn of posDispensedOrders) {
      rows.push({
        source: "pos",
        key: `pos::${txn.name}`,
        date: String(txn.transaction_date || ""),
        txn,
      });
    }
    rows.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    return rows;
  }, [legacyDispensedOrders, posDispensedOrders]);

  const openDocPrint = (doctype: string, name: string, format = "Standard") => {
    const params = new URLSearchParams();
    params.set("doctype", doctype);
    params.set("name", name);
    params.set("format", format);
    params.set("trigger_print", "1");
    params.set("no_letterhead", "0");
    const base = typeof window !== "undefined" ? window.location.origin : "";
    window.open(`${base}/printview?${params.toString()}`, "_blank", "noopener,noreferrer");
  };

  useLayoutEffect(() => {
    if (!openPrintMenuFor || !printButtonRef.current) return;
    const rect = printButtonRef.current.getBoundingClientRect();
    setPrintMenuPosition({ top: rect.bottom + 4, right: window.innerWidth - rect.right });
  }, [openPrintMenuFor]);

  useEffect(() => {
    if (!openPrintMenuFor) return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest("[data-med-print-menu]") && !t.closest("[data-med-print-trigger]")) {
        setOpenPrintMenuFor(null);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [openPrintMenuFor]);

  const openPrint = (doctype: string, name: string, format = "Standard") => {
    const params = new URLSearchParams({ doctype, name, format, trigger_print: "1", no_letterhead: "0" });
    const base = typeof window !== "undefined" ? window.location.origin : "";
    window.open(`${base}/printview?${params}`, "_blank", "noopener,noreferrer");
  };

  const printMenu =
    openPrintMenuFor && printMenuPosition && typeof document !== "undefined"
      ? createPortal(
          <div
            data-med-print-menu
            className="fixed z-[9999] min-w-[180px] max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-xl"
            style={{ top: printMenuPosition.top, right: printMenuPosition.right, left: "auto" }}
          >
            {medicationOrderPrintFormats.map((format) => (
              <button
                key={format}
                type="button"
                className="flex items-center gap-2 w-full text-left px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 transition-colors"
                onClick={() => {
                  openPrint(MEDICATION_ORDER_DOCTYPE, openPrintMenuFor, format);
                  setOpenPrintMenuFor(null);
                }}
              >
                <Printer size={13} className="text-slate-400 flex-shrink-0" />
                <span className="truncate">{format}</span>
              </button>
            ))}
          </div>,
          document.body
        )
      : null;

  if (!isOpen) return null;

  const tabs = [
    { id: "pending" as const, label: "Pending", count: pendingOrders.length, icon: ClipboardList },
    { id: "visit" as const, label: "Patient Visit", count: null, icon: UserPlus },
    { id: "history" as const, label: "Prescription History", count: historyOrders.length, icon: Clock },
    { id: "patient_history" as const, label: "Patient History", count: null, icon: History },
    { id: "legacy_dispensed" as const, label: "Dispensed Medicine", count: dispensedHistory.length, icon: Package },
    { id: "monthly_medication" as const, label: "Monthly Medication", count: subscriptionPlans.length, icon: CalendarDays },
  ];

  return (
    <div className="fixed inset-0 lg:left-20 z-50 flex items-center justify-center pointer-events-none">
      <div className="fixed inset-0 lg:left-20 bg-black/60 backdrop-blur-sm pointer-events-auto" onClick={onClose} />

      <div className="relative bg-white dark:bg-gray-900 rounded-2xl shadow-2xl w-full max-w-5xl h-[92vh] pointer-events-auto flex flex-col overflow-hidden border border-gray-100 dark:border-gray-700">

        {/* Header */}
        <div className="flex items-center justify-between px-8 py-5 border-b border-gray-200 dark:border-gray-700 bg-beveren-100 dark:bg-beveren-900/20">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center shadow-sm">
              <ClipboardList size={18} className="text-white" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-gray-900 dark:text-white tracking-tight">Medication Orders</h2>
              {patientName && (
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 font-medium">{patientName}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {isHospitalMode && activeTab === "legacy_dispensed" && (
              <>
                <button
                  type="button"
                  onClick={() => openDispenseExportModal("pdf")}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold bg-beveren-600 text-white hover:bg-beveren-700 transition-colors"
                  title="Print PDF report"
                >
                  <FileText size={14} />
                  PDF
                </button>
                <button
                  type="button"
                  onClick={() => openDispenseExportModal("excel")}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg text-xs font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors"
                  title="Export Excel"
                >
                  <FileSpreadsheet size={14} />
                  Excel
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                if (!patientId?.trim()) {
                  toast.error("Select a patient before printing the barcode.");
                  return;
                }
                openPatientBarcodePrint(patientId);
              }}
              disabled={!patientId?.trim()}
              className="inline-flex items-center gap-1.5 rounded-md border border-beveren-500/20 bg-beveren-500/10 px-2.5 py-1 text-xs font-semibold text-beveren-700 hover:bg-beveren-600 hover:text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed dark:border-beveren-400/30 dark:bg-beveren-400/10 dark:text-beveren-300"
              title="Print patient barcode label"
              aria-label={
                patientName
                  ? `Print barcode label for ${patientName}`
                  : "Print patient barcode label"
              }
            >
              <Printer className="h-3.5 w-3.5" />
              PB
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-lg hover:bg-white/60 dark:hover:bg-gray-800 text-gray-400 hover:text-gray-600 transition-colors"
              title="Close"
              aria-label="Close"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Tab Bar */}
        {isHospitalMode ? (
          <div className="px-8 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-100 dark:border-gray-700/60">
            <div className="flex items-stretch justify-between gap-3">
              <div className="flex items-stretch min-w-0 overflow-x-auto">
                {tabs.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`relative flex items-center gap-2 px-5 py-4 text-sm font-semibold transition-all duration-150 whitespace-nowrap
                        ${isActive
                          ? "text-beveren-600 dark:text-beveren-400"
                          : "text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300"
                        }`}
                    >
                      <Icon size={15} className={isActive ? "text-orange-500" : "text-gray-400"} />
                      <span>{tab.label}</span>
                      {tab.count !== null && (
                        <span className={`ml-0.5 min-w-[20px] h-5 px-1.5 rounded-full text-xs flex items-center justify-center font-bold
                          ${isActive ? "bg-beveren-600 text-white" : "bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"}`}>
                          {tab.count}
                        </span>
                      )}
                      {isActive && (
                        <span className="absolute bottom-0 left-0 right-0 h-[3px] bg-beveren-600 dark:bg-beveren-400 rounded-t-full" />
                      )}
                    </button>
                  );
                })}
              </div>
              {activeTab === "pending" && onReloadPendingOrders ? (
                <div className="flex items-center flex-shrink-0 py-2">
                  <button
                    type="button"
                    onClick={() => void handleToggleUnsignedPending()}
                    disabled={loadingUnsignedPending}
                    className={`px-3 py-1.5 text-xs font-bold rounded-lg border-2 transition-colors whitespace-nowrap disabled:opacity-50 ${
                      includeUnsignedPending
                        ? "border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300"
                        : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:border-orange-400 hover:text-orange-600"
                    }`}
                    title={
                      includeUnsignedPending
                        ? "Hide unsigned prescriptions"
                        : "Also show Unsigned medication orders"
                    }
                  >
                    {loadingUnsignedPending
                      ? "Loading…"
                      : includeUnsignedPending
                        ? "Hide unsigned"
                        : "Display even unsigned"}
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        ) : onReloadPendingOrders ? (
          <div className="px-8 py-2 bg-gray-50 dark:bg-gray-800/60 border-b border-gray-100 dark:border-gray-700/60 flex justify-end">
            <button
              type="button"
              onClick={() => void handleToggleUnsignedPending()}
              disabled={loadingUnsignedPending}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border-2 transition-colors whitespace-nowrap disabled:opacity-50 ${
                includeUnsignedPending
                  ? "border-orange-500 bg-orange-50 text-orange-700 dark:bg-orange-900/30 dark:text-orange-300"
                  : "border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-gray-600 dark:text-gray-300 hover:border-orange-400 hover:text-orange-600"
              }`}
            >
              {loadingUnsignedPending
                ? "Loading…"
                : includeUnsignedPending
                  ? "Hide unsigned"
                  : "Display even unsigned"}
            </button>
          </div>
        ) : null}

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-8 py-6 bg-white dark:bg-gray-900">

          {/* ── PENDING ── */}
          {(activeTab === "pending" || !isHospitalMode) && (
            pendingOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-gray-400 dark:text-gray-500">
                <ClipboardList size={40} className="mb-3 opacity-30" />
                <p className="text-sm font-medium">
                  {includeUnsignedPending
                    ? "No pending or unsigned medication orders found."
                    : "No pending medication orders found."}
                </p>
                {!includeUnsignedPending && onReloadPendingOrders ? (
                  <button
                    type="button"
                    onClick={() => void handleToggleUnsignedPending()}
                    className="mt-3 text-xs font-bold text-orange-600 hover:underline"
                  >
                    Display even unsigned
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="space-y-3">
                {pendingOrders.map((order) => {
                  const isSelected = selectedOrders.has(order.name);
                  return (
                    <div
                      key={order.name}
                      className={`group border rounded-xl p-4 cursor-pointer transition-all duration-150
                        ${isSelected
                          ? "border-orange-400 bg-orange-50 dark:bg-orange-900/20 shadow-sm"
                          : "border-gray-200 dark:border-gray-700 hover:border-gray-300 dark:hover:border-gray-600 hover:shadow-sm"
                        }`}
                      onClick={() => onToggleOrder(order.name)}
                    >
                      {/* Row: checkbox · name · date · doctor · print */}
                      <div className="flex items-center gap-3">
                        <div className={`flex-shrink-0 w-5 h-5 rounded-md border-2 flex items-center justify-center transition-colors
                          ${isSelected
                            ? "bg-orange-500 border-orange-500"
                            : "border-gray-300 dark:border-gray-600 group-hover:border-orange-400"
                          }`}>
                          {isSelected && <Check size={11} className="text-white" strokeWidth={3} />}
                        </div>
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <h3 className="font-semibold text-gray-900 dark:text-white text-sm truncate">{order.name}</h3>
                          <StatusBadge status={order.status} hideStatuses={["Draft", "Completed"]} />
                          <DispenseVisitTypeBadge
                            visitType={order.visit_type}
                            referenceType={order.custom_reference_type}
                          />
                          <MedicationOrderDischargedBadge afterDischarge={order.after_discharge} />
                        </div>
                        {order.posting_date && (
                          <span className="text-xs text-gray-400 dark:text-gray-500 tabular-nums">
                            {new Date(order.posting_date).toLocaleDateString()}
                          </span>
                        )}
                        <button
                          ref={openPrintMenuFor === order.name ? printButtonRef : null}
                          data-med-print-trigger
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setOpenPrintMenuFor((p) => (p === order.name ? null : order.name));
                          }}
                          className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600 transition-colors"
                          title="Print order"
                        >
                          <Printer size={14} />
                        </button>
                      </div>

                      {(order.healthcare_practitioner_name || order.healthcare_practitioner) && (
                        <div className="mt-2 ml-8 text-xs text-gray-600 dark:text-gray-300">
                          Prescribed by: <span className="font-semibold">{order.healthcare_practitioner_name || order.healthcare_practitioner}</span>
                        </div>
                      )}

                      {/* Items table */}
                      {order.items && order.items.length > 0 && (
                        <div className="mt-3 ml-8" onClick={(e) => e.stopPropagation()}>
                          <ItemsTable
                            items={order.items}
                            orderName={order.name}
                            showDetailsOnHover
                            hospitalMode={isHospitalMode}
                            defaultUom={defaultUom}
                            productAvailability={productAvailability}
                            alternativeDrugs={alternativeDrugs}
                            alternativeDrugLabels={alternativeDrugLabels}
                            onAlternativeChange={(key, value, itemName) => {
                              setAlternativeDrugs((prev) => {
                                const next = { ...prev };
                                if (value) next[key] = value;
                                else delete next[key];
                                return next;
                              });
                              setAlternativeDrugLabels((prev) => {
                                const next = { ...prev };
                                if (value && itemName) next[key] = itemName;
                                else delete next[key];
                                return next;
                              });
                            }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* ── HISTORY ── */}
          {isHospitalMode && activeTab === "history" && (
            historyOrders.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-gray-400 dark:text-gray-500">
                <Clock size={40} className="mb-3 opacity-30" />
                <p className="text-sm font-medium">No prescription history found.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {historyOrders.slice(0, 50).map((order) => {
                  const isExpanded = expandedHistoryOrders.has(order.name);
                  return (
                    <div
                      key={order.name}
                      className="border border-orange-200 dark:border-orange-800/60 rounded-xl overflow-hidden bg-orange-50/40 dark:bg-orange-900/10"
                    >
                      {/* Accordion header */}
                      <div className="flex items-center gap-2 px-4 py-3 bg-orange-100/70 dark:bg-orange-900/20">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedHistoryOrders((prev) => {
                              const next = new Set(prev);
                              next.has(order.name) ? next.delete(order.name) : next.add(order.name);
                              return next;
                            })
                          }
                          className="flex items-center gap-2 text-left flex-1 min-w-0"
                        >
                          <span className={`text-gray-400 transition-transform duration-150 flex-shrink-0 ${isExpanded ? "rotate-0" : "-rotate-90"}`}>
                            <ChevronDown size={15} />
                          </span>
                          <span className="font-semibold text-sm text-gray-800 dark:text-white truncate">{order.name}</span>
                          <DispenseVisitTypeBadge
                            visitType={order.visit_type}
                            referenceType={order.custom_reference_type}
                          />
                          <MedicationOrderDischargedBadge afterDischarge={order.after_discharge} />
                          {order.posting_date && (
                            <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">
                              {new Date(order.posting_date).toLocaleDateString()}
                            </span>
                          )}
                          {(order.healthcare_practitioner_name || order.healthcare_practitioner) && (
                            <span className="text-xs text-gray-500 dark:text-gray-400 truncate flex-shrink-0">
                              Dr: {order.healthcare_practitioner_name || order.healthcare_practitioner}
                            </span>
                          )}
                          <StatusBadge
                            status={order.status}
                            hideStatuses={["Draft", "Completed", "Unsigned"]}
                          />
                        </button>
                        <button
                          ref={openPrintMenuFor === order.name ? printButtonRef : null}
                          data-med-print-trigger
                          type="button"
                          onClick={() => setOpenPrintMenuFor((p) => (p === order.name ? null : order.name))}
                          className="flex-shrink-0 w-7 h-7 flex items-center justify-center rounded-lg hover:bg-gray-200 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600 transition-colors"
                          title="Print order"
                        >
                          <Printer size={14} />
                        </button>
                      </div>

                      {/* Expanded — selectable items table */}
                      {isExpanded && order.items && order.items.length > 0 && (
                        <div className="px-4 py-3 border-t border-orange-200 dark:border-orange-800/40 bg-white/70 dark:bg-gray-900/20">
                          <ItemsTable
                            items={order.items}
                            selectable
                            selectedKeys={selectedHistoryItems}
                            onToggle={onToggleHistoryItem}
                            orderName={order.name}
                            showDetailsOnHover
                            hospitalMode={isHospitalMode}
                            defaultUom={defaultUom}
                            productAvailability={productAvailability}
                            alternativeDrugs={historyAlternativeDrugs}
                            alternativeDrugLabels={historyAlternativeDrugLabels}
                            onAlternativeChange={(key, value, itemName) => {
                              setHistoryAlternativeDrugs((prev) => {
                                const next = { ...prev };
                                if (value) next[key] = value;
                                else delete next[key];
                                return next;
                              });
                              setHistoryAlternativeDrugLabels((prev) => {
                                const next = { ...prev };
                                if (value && itemName) next[key] = itemName;
                                else delete next[key];
                                return next;
                              });
                            }}
                          />
                        </div>
                      )}

                      {isExpanded && (!order.items || order.items.length === 0) && (
                        <div className="px-4 py-4 border-t border-orange-200 dark:border-orange-800/40 text-sm text-gray-400 dark:text-gray-500 text-center bg-white/70 dark:bg-gray-900/20">
                          No items in this order.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* ── PATIENT HISTORY ── */}
          {isHospitalMode && activeTab === "patient_history" && (
            <div className="space-y-4">
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 bg-gray-50 dark:bg-gray-800/40">
                <h3 className="text-sm font-bold text-gray-900 dark:text-white mb-3">Patient Details</h3>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div><span className="text-gray-500">Name:</span> <span className="font-medium">{String(patientHistory?.patient?.patient_name || patientName || "—")}</span></div>
                  <div><span className="text-gray-500">ID:</span> <span className="font-mono">{String(patientHistory?.patient?.name || patientId || "—")}</span></div>
                  {patientHistory?.patient?.file_no ? <div><span className="text-gray-500">File No:</span> {String(patientHistory.patient.file_no)}</div> : null}
                  {patientHistory?.patient?.id_number ? <div><span className="text-gray-500">CPR / ID:</span> {String(patientHistory.patient.id_number)}</div> : null}
                  {patientHistory?.patient?.sex ? <div><span className="text-gray-500">Sex:</span> {String(patientHistory.patient.sex)}</div> : null}
                  {patientHistory?.patient?.dob ? <div><span className="text-gray-500">DOB:</span> {String(patientHistory.patient.dob).slice(0, 10)}</div> : null}
                  {patientHistory?.patient?.blood_group ? <div><span className="text-gray-500">Blood:</span> {String(patientHistory.patient.blood_group)}</div> : null}
                  {patientHistory?.patient?.mobile ? <div><span className="text-gray-500">Mobile:</span> {String(patientHistory.patient.mobile)}</div> : null}
                </div>
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2">
                  <FileText size={15} className="text-gray-500" />
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Patient Documents</h3>
                </div>
                {(patientHistory?.patient_documents || []).length === 0 ? (
                  <div className="p-4 text-sm text-gray-500">No documents on file for this patient.</div>
                ) : (
                  <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                    {(patientHistory?.patient_documents || []).map((doc, index) => {
                      const label = getUploadDocumentLabel(doc);
                      return (
                        <li key={doc.name || `doc-${index}`} className="px-4 py-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{label}</p>
                            <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-gray-500">
                              {doc.document_type ? <span>Type: {doc.document_type}</span> : null}
                              {doc.transaction_no ? <span>Txn: {doc.transaction_no}</span> : null}
                            </div>
                            {doc.upload_remarks ? (
                              <p className="mt-1 text-xs text-gray-600 dark:text-gray-400 line-clamp-2">{doc.upload_remarks}</p>
                            ) : null}
                          </div>
                          {doc.document ? (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button
                                type="button"
                                onClick={() => openPatientUploadDocument(doc.document!, false)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-md hover:bg-gray-100 dark:hover:bg-gray-800"
                              >
                                <ExternalLink size={13} />
                                Open
                              </button>
                              <button
                                type="button"
                                onClick={() => openPatientUploadDocument(doc.document!, true)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-orange-600 hover:text-orange-700 rounded-md hover:bg-orange-50 dark:hover:bg-orange-900/20"
                              >
                                <Printer size={13} />
                                Print
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">No file</span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center gap-2">
                  <Stethoscope size={15} className="text-gray-500" />
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Medical Diagnosis</h3>
                </div>
                {(patientHistory?.diagnosis_entries || []).length === 0 ? (
                  <div className="p-4 text-sm text-gray-500">No diagnosis entries found.</div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-gray-700">
                    {(patientHistory?.diagnosis_entries || []).map((entry) => {
                      const isExpanded = expandedDiagnosisEntries.has(entry.name);
                      const label = entry.diagnosis_name || entry.diagnosis || entry.name;
                      return (
                        <div key={entry.name} className="bg-white dark:bg-gray-900">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedDiagnosisEntries((prev) => {
                                const next = new Set(prev);
                                next.has(entry.name) ? next.delete(entry.name) : next.add(entry.name);
                                return next;
                              })
                            }
                            className="w-full flex items-center gap-2 px-4 py-3 text-left hover:bg-gray-50 dark:hover:bg-gray-800/50 transition-colors"
                          >
                            <span className={`text-gray-400 transition-transform duration-150 flex-shrink-0 ${isExpanded ? "rotate-0" : "-rotate-90"}`}>
                              <ChevronDown size={15} />
                            </span>
                            <span className="font-semibold text-sm text-gray-800 dark:text-white flex-1 truncate">{label}</span>
                            {entry.posting_date ? (
                              <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">
                                {String(entry.posting_date).slice(0, 10)}
                              </span>
                            ) : null}
                          </button>
                          {isExpanded && (
                            <div className="px-4 pb-4 pt-0 ml-7 space-y-2 text-sm border-t border-gray-100 dark:border-gray-800">
                              {entry.practitioner_name ? (
                                <div><span className="text-gray-500">Practitioner:</span> <span className="font-medium">{entry.practitioner_name}</span></div>
                              ) : null}
                              {entry.visit_num ? (
                                <div><span className="text-gray-500">Visit:</span> <span className="font-mono text-xs">{entry.visit_num}</span></div>
                              ) : null}
                              {entry.inpatient_admission ? (
                                <div><span className="text-gray-500">Admission:</span> <span className="font-mono text-xs">{entry.inpatient_admission}</span></div>
                              ) : null}
                              {entry.details ? (
                                <div className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{entry.details}</div>
                              ) : (
                                <div className="text-gray-400">No additional details.</div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Recent Visits</h3>
                </div>
                {(patientHistory?.visits || []).length === 0 ? (
                  <div className="p-4 text-sm text-gray-500">No recent visits.</div>
                ) : (
                  <div className="divide-y divide-gray-100 dark:divide-gray-700">
                    {(patientHistory?.visits || []).slice(0, 5).map((visit, idx) => (
                      <div key={`${visit.name}-${idx}`} className="px-4 py-3 text-sm flex justify-between gap-3">
                        <div>
                          <div className="font-medium text-gray-900 dark:text-white">{String(visit.name)}</div>
                          <div className="text-xs text-gray-500">{String(visit.doctype || "Visit")} · {String(visit.visit_type || "—")}</div>
                        </div>
                        <div className="text-xs text-gray-500 tabular-nums">
                          {String(visit.visit_date || visit.encounter_date || visit.posting_date || "")}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
                  <h3 className="text-sm font-bold text-gray-900 dark:text-white">Past Medication Orders</h3>
                </div>
                {(patientHistory?.medication_orders || []).length === 0 ? (
                  <div className="p-4 text-sm text-gray-500">No past medication orders.</div>
                ) : (
                  <div className="space-y-2 p-2">
                    {(patientHistory?.medication_orders || []).slice(0, 10).map((order) => {
                      const isExpanded = expandedPatientHistoryOrders.has(order.name);
                      return (
                        <div
                          key={order.name}
                          className="border border-orange-200 dark:border-orange-800/60 rounded-xl overflow-hidden bg-orange-50/40 dark:bg-orange-900/10"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedPatientHistoryOrders((prev) => {
                                const next = new Set(prev);
                                next.has(order.name) ? next.delete(order.name) : next.add(order.name);
                                return next;
                              })
                            }
                            className="w-full flex items-center gap-2 px-4 py-3 bg-orange-100/70 dark:bg-orange-900/20 text-left"
                          >
                            <span className={`text-gray-400 transition-transform duration-150 flex-shrink-0 ${isExpanded ? "rotate-0" : "-rotate-90"}`}>
                              <ChevronDown size={15} />
                            </span>
                            <span className="font-semibold text-sm text-gray-800 dark:text-white flex-1 truncate">{order.name}</span>
                            {order.posting_date ? (
                              <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">
                                {new Date(order.posting_date).toLocaleDateString()}
                              </span>
                            ) : null}
                            <StatusBadge
                            status={order.status}
                            hideStatuses={["Draft", "Completed", "Unsigned"]}
                          />
                          </button>
                          {isExpanded && order.items && order.items.length > 0 && (
                            <div className="px-4 py-3 border-t border-orange-200 dark:border-orange-800/40 bg-white/70 dark:bg-gray-900/20">
                              <ItemsTable
                                items={order.items}
                                orderName={order.name}
                                hospitalMode={isHospitalMode}
                                defaultUom={defaultUom}
                              />
                            </div>
                          )}
                          {isExpanded && (!order.items || order.items.length === 0) && (
                            <div className="px-4 py-4 border-t border-orange-200 dark:border-orange-800/40 text-sm text-gray-400 text-center bg-white/70 dark:bg-gray-900/20">
                              No items in this order.
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 overflow-hidden">
                <div className="px-4 py-3 bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-800/40 flex items-center gap-2">
                  <AlertTriangle size={15} className="text-amber-600 dark:text-amber-400" />
                  <h3 className="text-sm font-bold text-amber-900 dark:text-amber-100">Warnings &amp; Allergies</h3>
                </div>
                <div className="p-4 space-y-4 bg-white dark:bg-gray-900">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">Allergies</h4>
                    {patientHistory?.patient?.allergies ? (
                      <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{String(patientHistory.patient.allergies)}</p>
                    ) : (
                      <p className="text-sm text-gray-400">No allergies recorded on patient file.</p>
                    )}
                  </div>
                  {patientHistory?.patient?.medication ? (
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">Current Medication</h4>
                      <p className="text-sm text-gray-800 dark:text-gray-200 whitespace-pre-wrap">{String(patientHistory.patient.medication)}</p>
                    </div>
                  ) : null}
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500 mb-2">Warning Messages</h4>
                    {(patientHistory?.warning_messages || []).length === 0 ? (
                      <p className="text-sm text-gray-400">No warning messages on file.</p>
                    ) : (
                      <div className="space-y-2">
                        {(patientHistory?.warning_messages || []).map((warning) => (
                          <div
                            key={warning.name}
                            className="rounded-lg border border-amber-100 dark:border-amber-900/40 bg-amber-50/50 dark:bg-amber-900/10 px-3 py-2 text-sm"
                          >
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              {warning.type_of_warning ? (
                                <span className="text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-200/80 dark:bg-amber-800/50 text-amber-900 dark:text-amber-100">
                                  {warning.type_of_warning}
                                </span>
                              ) : null}
                              {warning.posting_date ? (
                                <span className="text-xs text-gray-500 tabular-nums">{String(warning.posting_date).slice(0, 10)}</span>
                              ) : null}
                              {warning.practitioner_name ? (
                                <span className="text-xs text-gray-500">Dr: {warning.practitioner_name}</span>
                              ) : null}
                            </div>
                            <p className="text-gray-800 dark:text-gray-200 whitespace-pre-wrap">
                              {warning.high_risk_text || warning.warning || "—"}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* ── DISPENSED MEDICINE (POS + legacy) ── */}
          {isHospitalMode && activeTab === "legacy_dispensed" && (
            dispensedHistory.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-gray-400 dark:text-gray-500">
                <Package size={40} className="mb-3 opacity-30" />
                <p className="text-sm font-medium">No dispensed medicine found.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {dispensedHistory.map((row) => {
                  const isExpanded = expandedLegacyOrders.has(row.key);
                  if (row.source === "pos") {
                    const txn = row.txn;
                    const dateLabel = txn.transaction_date ? String(txn.transaction_date).slice(0, 10) : null;
                    const mappedItems = (txn.items || []).map(posDispensedItemToLegacyShape);
                    return (
                      <div
                        key={row.key}
                        className="border border-emerald-200 dark:border-emerald-800/50 rounded-xl overflow-hidden bg-emerald-50/40 dark:bg-emerald-950/20"
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedLegacyOrders((prev) => {
                              const next = new Set(prev);
                              next.has(row.key) ? next.delete(row.key) : next.add(row.key);
                              return next;
                            })
                          }
                          className="w-full flex items-center gap-2 px-4 py-3 bg-emerald-100/70 dark:bg-emerald-900/30 text-left"
                        >
                          <span className={`text-gray-400 transition-transform duration-150 flex-shrink-0 ${isExpanded ? "rotate-0" : "-rotate-90"}`}>
                            <ChevronDown size={15} />
                          </span>
                          <span className="font-semibold text-sm text-gray-800 dark:text-white truncate font-mono">
                            {txn.name}
                          </span>
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-200/80 dark:bg-emerald-800/50 text-emerald-800 dark:text-emerald-200 flex-shrink-0">
                            POS
                          </span>
                          <DispenseVisitTypeBadge
                            visitType={txn.visit_type}
                            referenceType={txn.custom_reference_type}
                          />
                          {dateLabel ? (
                            <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">{dateLabel}</span>
                          ) : null}
                          {txn.set_warehouse ? (
                            <span className="text-xs text-gray-500 dark:text-gray-400 truncate flex-shrink-0">
                              {txn.set_warehouse}
                            </span>
                          ) : null}
                          {txn.custom_reference_name ? (
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex-shrink-0">
                              {txn.custom_reference_name}
                            </span>
                          ) : null}
                          <span className="ml-auto text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                            {(txn.item_count ?? txn.items?.length ?? 0)} item(s)
                            {txn.grand_total != null ? ` · ${formatLegacyAmount(txn.grand_total)}` : ""}
                          </span>
                        </button>

                        {isExpanded && mappedItems.length > 0 && (
                          <div className="px-4 py-3 border-t border-emerald-200 dark:border-emerald-800/50 bg-white/80 dark:bg-gray-900/30">
                            <LegacyItemsTable
                              items={mappedItems}
                              txnName={txn.name}
                              selectable={!!onToggleLegacyItem}
                              selectedKeys={selectedLegacyItems}
                              onToggle={onToggleLegacyItem}
                              productAvailability={productAvailability}
                              alternativeDrugs={legacyAlternativeDrugs}
                              alternativeDrugLabels={legacyAlternativeDrugLabels}
                              lineKeyFn={(name, idx) => posDispensedLineKey(name, idx, txn.items[idx] || {})}
                              onAlternativeChange={(key, value, itemName) => {
                                setLegacyAlternativeDrugs((prev) => {
                                  const next = { ...prev };
                                  if (value) next[key] = value;
                                  else delete next[key];
                                  return next;
                                });
                                setLegacyAlternativeDrugLabels((prev) => {
                                  const next = { ...prev };
                                  if (value && itemName) next[key] = itemName;
                                  else delete next[key];
                                  return next;
                                });
                              }}
                            />
                            {txn.custom_remarks ? (
                              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 whitespace-pre-wrap">
                                {txn.custom_remarks}
                              </p>
                            ) : null}
                          </div>
                        )}

                        {isExpanded && mappedItems.length === 0 && (
                          <div className="px-4 py-4 border-t border-emerald-200 dark:border-emerald-800/50 text-sm text-gray-400 dark:text-gray-500 text-center bg-white/80 dark:bg-gray-900/30">
                            No line items on this dispense.
                          </div>
                        )}
                      </div>
                    );
                  }

                  const txn = row.txn;
                  const title = txn.trans_no || txn.name;
                  const dateLabel = txn.trans_date
                    ? String(txn.trans_date).slice(0, 10)
                    : txn.date_created
                      ? String(txn.date_created).slice(0, 10)
                      : null;
                  return (
                    <div
                      key={row.key}
                      className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-slate-50/50 dark:bg-slate-900/20"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedLegacyOrders((prev) => {
                            const next = new Set(prev);
                            next.has(row.key) ? next.delete(row.key) : next.add(row.key);
                            return next;
                          })
                        }
                        className="w-full flex items-center gap-2 px-4 py-3 bg-slate-100/80 dark:bg-slate-800/50 text-left"
                      >
                        <span className={`text-gray-400 transition-transform duration-150 flex-shrink-0 ${isExpanded ? "rotate-0" : "-rotate-90"}`}>
                          <ChevronDown size={15} />
                        </span>
                        <span className="font-semibold text-sm text-gray-800 dark:text-white truncate font-mono">
                          {title}
                        </span>
                        <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex-shrink-0">
                          Legacy
                        </span>
                        {dateLabel ? (
                          <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">{dateLabel}</span>
                        ) : null}
                        {txn.branch ? (
                          <span className="text-xs text-gray-500 dark:text-gray-400 truncate flex-shrink-0">
                            {txn.branch}
                          </span>
                        ) : null}
                        {txn.visit_num || txn.patient_visit ? (
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 flex-shrink-0">
                            Visit {txn.visit_num || txn.patient_visit}
                          </span>
                        ) : null}
                        {txn.admission_num || txn.admission ? (
                          <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 flex-shrink-0">
                            Adm {txn.admission_num || txn.admission}
                          </span>
                        ) : null}
                        <span className="ml-auto text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                          {(txn.item_count ?? txn.items?.length ?? 0)} item(s)
                          {txn.net_bill_amount != null ? ` · ${formatLegacyAmount(txn.net_bill_amount)}` : ""}
                        </span>
                      </button>

                      {isExpanded && (txn.items?.length ?? 0) > 0 && (
                        <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-700 bg-white/80 dark:bg-gray-900/30">
                          <LegacyItemsTable
                            items={txn.items}
                            txnName={txn.name}
                            selectable={!!onToggleLegacyItem}
                            selectedKeys={selectedLegacyItems}
                            onToggle={onToggleLegacyItem}
                            productAvailability={productAvailability}
                            alternativeDrugs={legacyAlternativeDrugs}
                            alternativeDrugLabels={legacyAlternativeDrugLabels}
                            onAlternativeChange={(key, value, itemName) => {
                              setLegacyAlternativeDrugs((prev) => {
                                const next = { ...prev };
                                if (value) next[key] = value;
                                else delete next[key];
                                return next;
                              });
                              setLegacyAlternativeDrugLabels((prev) => {
                                const next = { ...prev };
                                if (value && itemName) next[key] = itemName;
                                else delete next[key];
                                return next;
                              });
                            }}
                          />
                          {txn.trans_remarks ? (
                            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 whitespace-pre-wrap">
                              {txn.trans_remarks}
                            </p>
                          ) : null}
                        </div>
                      )}

                      {isExpanded && (!txn.items || txn.items.length === 0) && (
                        <div className="px-4 py-4 border-t border-slate-200 dark:border-slate-700 text-sm text-gray-400 dark:text-gray-500 text-center bg-white/80 dark:bg-gray-900/30">
                          No line items on this transaction.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* ── MONTHLY MEDICATION (Subscription Medication Plan) ── */}
          {isHospitalMode && activeTab === "monthly_medication" && (
            subscriptionPlans.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-gray-400 dark:text-gray-500">
                <CalendarDays size={40} className="mb-3 opacity-30" />
                <p className="text-sm font-medium">No monthly medication plans found.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {subscriptionPlans.map((plan) => {
                  const isExpanded = expandedSubscriptionPlans.has(plan.name);
                  const startLabel = plan.start_date ? String(plan.start_date).slice(0, 10) : null;
                  const nextLabel = plan.next_run_date ? String(plan.next_run_date).slice(0, 10) : null;
                  return (
                    <div
                      key={plan.name}
                      className="border border-teal-200 dark:border-teal-800/50 rounded-xl overflow-hidden bg-teal-50/40 dark:bg-teal-950/20"
                    >
                      <div className="w-full flex items-center gap-2 px-4 py-3 bg-teal-100/70 dark:bg-teal-900/30 transition-colors hover:bg-teal-200/60 dark:hover:bg-teal-900/50">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedSubscriptionPlans((prev) => {
                              const next = new Set(prev);
                              next.has(plan.name) ? next.delete(plan.name) : next.add(plan.name);
                              return next;
                            })
                          }
                          className="flex items-center gap-2 min-w-0 flex-1 text-left rounded-lg"
                        >
                          <span className={`text-teal-500 transition-transform duration-150 flex-shrink-0 ${isExpanded ? "rotate-0" : "-rotate-90"}`}>
                            <ChevronDown size={15} />
                          </span>
                          <span className="font-semibold text-sm text-gray-800 dark:text-white truncate font-mono">
                            {plan.name}
                          </span>
                          {plan.frequency ? (
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-teal-200/80 dark:bg-teal-800/50 text-teal-800 dark:text-teal-200 flex-shrink-0">
                              {plan.frequency}
                            </span>
                          ) : null}
                          {plan.status ? (
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex-shrink-0">
                              {plan.status}
                            </span>
                          ) : null}
                          {startLabel ? (
                            <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">Start {startLabel}</span>
                          ) : null}
                          {nextLabel ? (
                            <span className="text-xs text-gray-400 tabular-nums flex-shrink-0">Next {nextLabel}</span>
                          ) : null}
                          {(plan.practitioner_name || plan.practitioner) ? (
                            <span className="text-xs text-gray-500 dark:text-gray-400 truncate flex-shrink-0">
                              {plan.practitioner_name || plan.practitioner}
                            </span>
                          ) : null}
                          <span className="ml-auto text-xs text-gray-500 dark:text-gray-400 flex-shrink-0">
                            {(plan.item_count ?? plan.medications?.length ?? 0)} med(s)
                          </span>
                        </button>
                        <button
                          type="button"
                          title="Send WhatsApp reminder"
                          onClick={() => setReminderPlan(plan)}
                          className="flex-shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-green-600 text-white hover:bg-green-700 transition-colors"
                        >
                          <MessageCircle size={14} />
                          Reminder
                        </button>
                      </div>

                      {isExpanded && (plan.medications?.length ?? 0) > 0 && (
                        <div className="px-4 py-3 border-t border-teal-200 dark:border-teal-800/50 bg-white/80 dark:bg-gray-900/30">
                          <SubscriptionItemsTable
                            items={plan.medications}
                            planName={plan.name}
                            selectable={!!onToggleSubscriptionItem}
                            selectedKeys={selectedSubscriptionItems}
                            onToggle={onToggleSubscriptionItem}
                            productAvailability={productAvailability}
                            alternativeDrugs={subscriptionAlternativeDrugs}
                            alternativeDrugLabels={subscriptionAlternativeDrugLabels}
                            onAlternativeChange={(key, value, itemName) => {
                              setSubscriptionAlternativeDrugs((prev) => {
                                const next = { ...prev };
                                if (value) next[key] = value;
                                else delete next[key];
                                return next;
                              });
                              setSubscriptionAlternativeDrugLabels((prev) => {
                                const next = { ...prev };
                                if (value && itemName) next[key] = itemName;
                                else delete next[key];
                                return next;
                              });
                            }}
                          />
                        </div>
                      )}

                      {isExpanded && (!plan.medications || plan.medications.length === 0) && (
                        <div className="px-4 py-4 border-t border-teal-200 dark:border-teal-800/50 text-sm text-gray-400 dark:text-gray-500 text-center bg-white/80 dark:bg-gray-900/30">
                          No medications on this plan.
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          )}

          {/* ── VISIT ── */}
          {isHospitalMode && activeTab === "visit" && (
            <div className="max-w-lg mx-auto py-6 space-y-4">
              {lastCreatedVisit?.name && (
                <div className="rounded-2xl border-2 border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/80 dark:bg-emerald-900/20 overflow-hidden">
                  <div className="px-5 py-4 flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-600 flex items-center justify-center flex-shrink-0">
                      <CheckCircle size={22} className="text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-emerald-900 dark:text-emerald-100">Patient visit ready</p>
                      <p className="text-xs text-emerald-800/80 dark:text-emerald-200/80 mt-1">
                        This visit is linked when you press <span className="font-semibold">Dispense</span> on the cart.
                      </p>
                      <div className="mt-3 space-y-1.5 text-sm">
                        <div className="flex flex-wrap gap-x-2 gap-y-1">
                          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700/70 dark:text-emerald-300/70">Type</span>
                          <span className="font-mono text-emerald-900 dark:text-emerald-100">
                            {lastCreatedVisit.visit_type || "—"}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-x-2 gap-y-1 items-baseline">
                          <span className="text-xs font-semibold uppercase tracking-wider text-emerald-700/70 dark:text-emerald-300/70">Name</span>
                          <span className="font-mono font-semibold text-emerald-950 dark:text-emerald-50 break-all">{lastCreatedVisit.name}</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openDocPrint(lastCreatedVisit.doctype, lastCreatedVisit.name)}
                        className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-bold text-orange-600 bg-white dark:bg-gray-900 border-2 border-orange-600 rounded-xl hover:bg-orange-50 dark:hover:bg-orange-900/20 transition-colors"
                      >
                        <Printer size={16} />
                        Print visit
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-6 py-4 bg-sky-50 dark:bg-sky-900/20 border-b border-sky-100 dark:border-sky-800/30">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-sky-600 flex items-center justify-center flex-shrink-0">
                        <ClipboardList size={17} className="text-white" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="font-bold text-gray-900 dark:text-white text-base">
                          {includeClosedVisits ? "Open & closed visits" : "Open patient visits"}
                        </h3>
                        <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {(includeClosedVisits
                            ? `Open visits plus closed visits from ${closedVisitFrom} to ${closedVisitTo}`
                            : "Reuse a visit already opened by reception — avoids duplicates") +
                            (includeAllVisitTypes ? " · all visit types" : "")}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 flex-shrink-0">
                      <div className="flex flex-wrap items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={!patientId || loadingOpenVisits}
                          onClick={() => void toggleAllVisitTypes()}
                          className={`px-3 py-1.5 text-xs font-bold rounded-lg border-2 transition-colors whitespace-nowrap disabled:opacity-50 ${
                            includeAllVisitTypes
                              ? "border-violet-600 bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200"
                              : "border-violet-600 text-violet-700 bg-white hover:bg-violet-50"
                          }`}
                          title={
                            includeAllVisitTypes
                              ? "Showing every visit type — click to show Pharmacy visit types only"
                              : "Show every visit type, not just Pharmacy visit types"
                          }
                        >
                          {includeAllVisitTypes ? "Pharmacy types" : "All visit types"}
                        </button>
                        <button
                          type="button"
                          disabled={!patientId || loadingOpenVisits}
                          onClick={() => {
                            if (includeClosedVisits) {
                              void clearClosedVisitFilter();
                            } else {
                              const range = defaultClosedVisitRange();
                              setClosedVisitFrom(range.from);
                              setClosedVisitTo(range.to);
                              setShowClosedVisitRangeModal(true);
                            }
                          }}
                          className={`px-3 py-1.5 text-xs font-bold rounded-lg border-2 transition-colors whitespace-nowrap disabled:opacity-50 ${
                            includeClosedVisits
                              ? "border-sky-600 bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200"
                              : "border-sky-600 text-sky-700 bg-white hover:bg-sky-50"
                          }`}
                          title="Include closed visits in a date range"
                        >
                          {includeClosedVisits ? "Open only" : "Include closed…"}
                        </button>
                      </div>
                      {includeClosedVisits ? (
                        <button
                          type="button"
                          className="text-[11px] font-semibold text-sky-700 hover:underline"
                          onClick={() => setShowClosedVisitRangeModal(true)}
                        >
                          Change dates
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="px-4 py-3">
                  {!patientId ? (
                    <p className="text-sm text-gray-500 px-2 py-3">Select a patient to see open visits.</p>
                  ) : loadingOpenVisits ? (
                    <div className="flex items-center justify-center gap-2 py-6 text-sm text-gray-500">
                      <span className="w-4 h-4 border-2 border-sky-600/30 border-t-sky-600 rounded-full animate-spin" />
                      Loading visits…
                    </div>
                  ) : openPharmacyVisits.length === 0 ? (
                    <p className="text-sm text-gray-500 px-2 py-3">
                      {includeAllVisitTypes
                        ? includeClosedVisits
                          ? "No visits of any type in this date range. Create one below if needed."
                          : "No open visits of any type for this patient. Create one below if needed."
                        : includeClosedVisits
                        ? "No matching visits in this date range. Create one below if needed."
                        : "No open visits for this patient. Create one below if needed."}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {openPharmacyVisits.map((visit) => {
                        const visitDate = String(
                          visit.encounter_date || visit.visit_date || visit.posting_date || ""
                        ).slice(0, 10);
                        const isSelected = lastCreatedVisit?.name === visit.name;
                        const isClosed = ["Completed", "External Referral", "Cancelled"].includes(
                          String(visit.status || "")
                        );
                        return (
                          <div
                            key={visit.name}
                            className={`rounded-xl border px-4 py-3 flex items-start gap-3 ${
                              isSelected
                                ? "border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-900/20"
                                : "border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900/40"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="font-mono text-sm font-semibold text-gray-900 dark:text-white break-all">
                                {visit.name}
                              </div>
                              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500 dark:text-gray-400">
                                {visitDate ? <span>Date: <span className="tabular-nums font-medium text-gray-700 dark:text-gray-200">{visitDate}</span></span> : null}
                                {visit.status ? (
                                  <span>
                                    Status:{" "}
                                    <span
                                      className={`font-medium ${
                                        isClosed
                                          ? "text-amber-700 dark:text-amber-300"
                                          : "text-gray-700 dark:text-gray-200"
                                      }`}
                                    >
                                      {visit.status}
                                    </span>
                                  </span>
                                ) : null}
                                {visit.visit_type ? <span>Type: <span className="font-medium text-gray-700 dark:text-gray-200">{visit.visit_type}</span></span> : null}
                              </div>
                              {visit.practitioner_name ? (
                                <div className="mt-1 text-xs text-gray-500">
                                  Practitioner: <span className="font-medium text-gray-700 dark:text-gray-200">{visit.practitioner_name}</span>
                                </div>
                              ) : null}
                            </div>
                            <button
                              type="button"
                              disabled={!onSelectVisit || isSelected}
                              onClick={() =>
                                onSelectVisit?.({
                                  doctype: visit.doctype || "Patient Visit",
                                  name: visit.name,
                                  visit_type: visit.visit_type || null,
                                  visit_date: visitDate || null,
                                })
                              }
                              className={`flex-shrink-0 px-3 py-2 text-xs font-bold rounded-lg border-2 transition-colors ${
                                isSelected
                                  ? "border-emerald-500 text-emerald-700 bg-emerald-100 cursor-default"
                                  : "border-sky-600 text-sky-700 bg-white hover:bg-sky-50 disabled:opacity-50"
                              }`}
                            >
                              {isSelected ? "Selected" : "Use visit"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              <div className="rounded-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                <div className="px-6 py-5 bg-beveren-50 dark:bg-beveren-900/20 border-b border-beveren-100 dark:border-beveren-800/30">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-orange-600 flex items-center justify-center">
                      <UserPlus size={17} className="text-white" />
                    </div>
                    <div>
                      <h3 className="font-bold text-gray-900 dark:text-white text-base">
                        {lastCreatedVisit?.name ? "Create another visit" : "Create Patient Visit"}
                      </h3>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                        Creates a Pharmacy visit. Use only if there is no open visit to reuse.
                      </p>
                    </div>
                  </div>
                </div>
                <div className="px-6 py-5 space-y-4">
                  <div className="text-sm text-gray-600 dark:text-gray-300">
                    Patient: <span className="font-semibold text-gray-900 dark:text-white">{patientName || "—"}</span>
                    {patientId ? (
                      <span className="text-gray-500 dark:text-gray-400"> · ID: <span className="font-mono">{patientId}</span></span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={onCreateVisit}
                    disabled={creatingVisit}
                    className="w-full px-4 py-3 text-sm font-bold text-orange-600 bg-white border-2 border-orange-600 rounded-xl hover:bg-orange-50 active:scale-[0.99] disabled:opacity-50 disabled:cursor-not-allowed transition-all shadow-sm"
                  >
                    {creatingVisit ? (
                      <span className="flex items-center justify-center gap-2">
                        <span className="w-4 h-4 border-2 border-orange-600/30 border-t-orange-600 rounded-full animate-spin" />
                        Creating…
                      </span>
                    ) : lastCreatedVisit?.name ? "Create another Patient Visit" : "Create Patient Visit"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-8 py-4 border-t border-gray-200 dark:border-gray-700 bg-beveren-100 dark:bg-beveren-900/20">
          <div className="text-xs font-medium text-gray-400 dark:text-gray-500">
            {!isHospitalMode
              ? `${selectedOrders.size} of ${pendingOrders.length} order(s) selected`
              : activeTab === "pending"
              ? `${selectedOrders.size} of ${pendingOrders.length} pending selected`
              : activeTab === "history"
              ? `${selectedHistoryItems.size} item(s) selected`
              : activeTab === "patient_history"
              ? "Diagnosis, visits, warnings and allergies"
              : activeTab === "legacy_dispensed"
              ? `${selectedLegacyItems.size} item(s) selected`
              : activeTab === "monthly_medication"
              ? `${selectedSubscriptionItems.size} monthly item(s) selected`
              : lastCreatedVisit?.name
              ? "Visit linked — used when you dispense"
              : openPharmacyVisits.length > 0
              ? includeAllVisitTypes
                ? "Select a visit of any type, or create a new Pharmacy visit"
                : "Select an open visit, or create a new Pharmacy visit"
              : "Create a new encounter above"}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={onClose}
              className="px-4 py-2 text-sm font-semibold text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              Cancel
            </button>
            {(activeTab === "pending" || !isHospitalMode) && (
              <button
                onClick={() => onAddToCart(alternativeDrugs)}
                disabled={selectedOrders.size === 0}
                className="px-5 py-2 text-sm font-bold text-orange-600 bg-white border-2 border-orange-600 rounded-lg hover:bg-orange-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm active:scale-[0.99]"
              >
                Add to Cart {selectedOrders.size > 0 && `(${selectedOrders.size})`}
              </button>
            )}
            {isHospitalMode && activeTab === "history" && (
              <button
                onClick={() => onAddHistoryItemsToCart(historyAlternativeDrugs)}
                disabled={selectedHistoryItems.size === 0}
                className="px-5 py-2 text-sm font-bold text-orange-600 bg-white border-2 border-orange-600 rounded-lg hover:bg-orange-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm active:scale-[0.99]"
              >
                Add Selected {selectedHistoryItems.size > 0 && `(${selectedHistoryItems.size})`}
              </button>
            )}
            {isHospitalMode && activeTab === "legacy_dispensed" && onAddLegacyItemsToCart && (
              <button
                onClick={() => onAddLegacyItemsToCart(legacyAlternativeDrugs)}
                disabled={selectedLegacyItems.size === 0}
                className="px-5 py-2 text-sm font-bold text-orange-600 bg-white border-2 border-orange-600 rounded-lg hover:bg-orange-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm active:scale-[0.99]"
              >
                Add Selected {selectedLegacyItems.size > 0 && `(${selectedLegacyItems.size})`}
              </button>
            )}
            {isHospitalMode && activeTab === "monthly_medication" && onAddSubscriptionItemsToCart && (
              <button
                onClick={() => onAddSubscriptionItemsToCart(subscriptionAlternativeDrugs)}
                disabled={selectedSubscriptionItems.size === 0}
                className="px-5 py-2 text-sm font-bold text-orange-600 bg-white border-2 border-orange-600 rounded-lg hover:bg-orange-50 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-sm active:scale-[0.99]"
              >
                Add Selected {selectedSubscriptionItems.size > 0 && `(${selectedSubscriptionItems.size})`}
              </button>
            )}
          </div>
        </div>

        {printMenu}

        {showClosedVisitRangeModal && typeof document !== "undefined"
          ? createPortal(
              <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
                <div
                  className="absolute inset-0 bg-black/50 backdrop-blur-sm"
                  onClick={() => setShowClosedVisitRangeModal(false)}
                />
                <div
                  className="relative bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-sm border border-gray-200 dark:border-gray-700 p-5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    Include closed visits
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Show open visits plus closed visits in this date range (default: last 7 days).
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                        From
                      </label>
                      <input
                        type="date"
                        value={closedVisitFrom}
                        onChange={(e) => setClosedVisitFrom(e.target.value)}
                        className="w-full h-9 px-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                        To
                      </label>
                      <input
                        type="date"
                        value={closedVisitTo}
                        onChange={(e) => setClosedVisitTo(e.target.value)}
                        className="w-full h-9 px-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="text-xs font-semibold text-sky-700 hover:underline"
                      onClick={() => {
                        const range = defaultClosedVisitRange();
                        setClosedVisitFrom(range.from);
                        setClosedVisitTo(range.to);
                      }}
                    >
                      Last 7 days
                    </button>
                  </div>
                  <div className="mt-5 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowClosedVisitRangeModal(false)}
                      className="px-3 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => void applyClosedVisitRange()}
                      className="px-3 py-2 text-xs font-bold rounded-lg border-2 border-sky-600 text-sky-700 bg-sky-50 hover:bg-sky-100"
                    >
                      Apply
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}

        {showDispenseExportModal && typeof document !== "undefined"
          ? createPortal(
              <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
                <div
                  className="absolute inset-0 bg-black/50 backdrop-blur-sm"
                  onClick={() => !exportingDispenseHistory && setShowDispenseExportModal(false)}
                />
                <div
                  className="relative bg-white dark:bg-gray-900 rounded-xl shadow-2xl w-full max-w-sm border border-gray-200 dark:border-gray-700 p-5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <h3 className="text-base font-bold text-gray-900 dark:text-white">
                    {dispenseExportFormat === "excel" ? "Export Excel" : "Print PDF"}
                  </h3>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">
                    Choose the date range for this dispensed medicine report.
                  </p>
                  <div className="mt-4 grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                        From
                      </label>
                      <input
                        type="date"
                        value={dispenseExportFrom}
                        max={dispenseExportTo || undefined}
                        onChange={(e) => setDispenseExportFrom(e.target.value)}
                        className="w-full h-9 px-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-gray-600 dark:text-gray-300 mb-1">
                        To
                      </label>
                      <input
                        type="date"
                        value={dispenseExportTo}
                        min={dispenseExportFrom || undefined}
                        onChange={(e) => setDispenseExportTo(e.target.value)}
                        className="w-full h-9 px-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
                      />
                    </div>
                  </div>
                  <div className="mt-5 flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={exportingDispenseHistory}
                      onClick={() => setShowDispenseExportModal(false)}
                      className="px-3 py-2 text-xs font-semibold rounded-lg border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={exportingDispenseHistory}
                      onClick={() => void confirmDispenseHistoryExport()}
                      className="px-3 py-2 text-xs font-bold rounded-lg border-2 border-beveren-600 text-beveren-700 bg-beveren-50 hover:bg-beveren-100 disabled:opacity-50"
                    >
                      {exportingDispenseHistory
                        ? "Preparing…"
                        : dispenseExportFormat === "excel"
                          ? "Export Excel"
                          : "Print PDF"}
                    </button>
                  </div>
                </div>
              </div>,
              document.body
            )
          : null}

        {reminderPlan && (
          <SendSubscriptionMedicationWhatsAppModal
            plan={reminderPlan}
            onClose={() => setReminderPlan(null)}
            onSuccess={() => {
              toast.success(
                `WhatsApp reminder sent to ${reminderPlan.patient_name || patientName || reminderPlan.patient || reminderPlan.name}`
              );
            }}
          />
        )}
      </div>
    </div>
  );
}
