import React, { useState, useEffect, useMemo, useRef } from "react";
import { ShoppingBag, X, Package, ChevronDown, Search, Check, Info, TrendingUp, AlertTriangle, CheckCircle2, Eye, Send, Download, Loader2, Plus, Trash2 } from "lucide-react";
import { formatRWF, formatWithCommas, parseNumericInput, numberToWordsEnglish } from "../../../utils/currencyWords";
import CustomSelect from "../../common/CustomSelect";
import SendDocumentModal from "../documents/SendDocumentModal";
import DocumentPreviewModal from "../documents/DocumentPreviewModal";
import { downloadDocumentFile } from "../documents/documentUtils";
import { useExbos } from "../../../context/ExbosContext";
import BarcodeScannerModal from "../../common/BarcodeScannerModal";
import { exbosApi } from "../../../utils/apiClient";
import { computeVatSplit, DEFAULT_RRA_TAX_PROFILE } from "../../../utils/rraTaxUtils";
import { readCachedTaxProfile, writeCachedTaxProfile } from "../../../utils/offlineStorage";
import { printThermalReceipt } from "../../../utils/printDocument";

export default function SaleModal({
  isOpen,
  onClose,
  recordedProducts = [],
  existingCustomers = [],
  activeArchId = "buy-and-sell",
  currentArch = { shortName: "Retail" },
  activePage = "Sales",
  onSaveSale
}) {
  const { addDemoRecord, activeBranchId = "main", isBranchManager, activeBranchPermissions } = useExbos();
  const [saleProductId, setSaleProductId] = useState("");
  const [saleQuantity, setSaleQuantity] = useState("1");
  const [saleUnitPrice, setSaleUnitPrice] = useState("");
  const [saleCustomerName, setSaleCustomerName] = useState("");
  const [saleCustomerPhone, setSaleCustomerPhone] = useState("");
  const [salePaymentMethod, setSalePaymentMethod] = useState("Cash");
  const [salePaymentStatus, setSalePaymentStatus] = useState("Paid in Full");
  const [saleProductDropdownOpen, setSaleProductDropdownOpen] = useState(false);
  const [saleProductSearch, setSaleProductSearch] = useState("");
  const [saleUpdateCatalogPrice, setSaleUpdateCatalogPrice] = useState(false);
  const [savedSaleDoc, setSavedSaleDoc] = useState(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [taxProfile, setTaxProfile] = useState(() => {
    try {
      const raw = localStorage.getItem("exbos_user");
      const u = raw ? JSON.parse(raw) : null;
      const scope = String(u?.ownerScopeKey || u?.email || "").trim().toLowerCase();
      const cached = readCachedTaxProfile(scope);
      return cached ? { ...DEFAULT_RRA_TAX_PROFILE, ...cached } : DEFAULT_RRA_TAX_PROFILE;
    } catch {
      return DEFAULT_RRA_TAX_PROFILE;
    }
  });
  const [saleCustomerTin, setSaleCustomerTin] = useState("");
  const [saleEbmNumber, setSaleEbmNumber] = useState("");
  const [salePriceTier, setSalePriceTier] = useState("retail"); // 'retail' | 'wholesale'
  const [saleSerialNumber, setSaleSerialNumber] = useState("");
  const [saleVariant, setSaleVariant] = useState("");
  const [cartItems, setCartItems] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let mounted = true;
    const getScope = () => {
      try {
        const raw = localStorage.getItem("exbos_user");
        const u = raw ? JSON.parse(raw) : null;
        const base = String(u?.ownerScopeKey || u?.email || "").trim().toLowerCase();
        return base ? `${base}__${activeBranchId || "main"}` : "";
      } catch {
        return "";
      }
    };
    if (isOpen) {
      const cached = readCachedTaxProfile(getScope());
      if (cached) setTaxProfile({ ...DEFAULT_RRA_TAX_PROFILE, ...cached });
      exbosApi
        .getTaxProfile(activeBranchId || "main")
        .then((res) => {
          const fetchedProfile = res?.data?.data || (res?.data && "rraEnabled" in res.data ? res.data : null);
          if (mounted && res?.ok && fetchedProfile) {
            const merged = { ...DEFAULT_RRA_TAX_PROFILE, ...fetchedProfile };
            setTaxProfile(merged);
            writeCachedTaxProfile(getScope(), merged);
          }
        })
        .catch(() => {});
    }
    const onUpdated = (e) => {
      if (e?.detail) {
        const detailBranch = e.detail.branchId || "main";
        if (detailBranch === (activeBranchId || "main") || detailBranch === "main") {
          const merged = { ...DEFAULT_RRA_TAX_PROFILE, ...e.detail };
          setTaxProfile(merged);
          writeCachedTaxProfile(getScope(), merged);
        }
      }
    };
    window.addEventListener("exbos:tax-profile-updated", onUpdated);
    return () => {
      mounted = false;
      window.removeEventListener("exbos:tax-profile-updated", onUpdated);
    };
  }, [isOpen, activeBranchId]);

  const handleBarcodeDetectedForSale = (code) => {
    const q = String(code || "").trim().toLowerCase();
    if (!q) return;
    const match = (recordedProducts || []).find(
      (p) =>
        String(p.sku || "").trim().toLowerCase() === q ||
        String(p.barcode || "").trim().toLowerCase() === q ||
        String(p.id || "").trim().toLowerCase() === q ||
        String(p.name || p.title || "").trim().toLowerCase().includes(q)
    );
    if (match) {
      setSaleProductId(match.id);
      setSaleProductSearch(match.name || match.title || code);
      const price = Number(match.sellingPriceRWF || match.sellingPrice || match.priceRWF || match.price || 0);
      if (price > 0) setSaleUnitPrice(String(price));
      setSaleProductDropdownOpen(false);
    } else {
      setSaleProductSearch(code);
      setSaleProductDropdownOpen(true);
    }
  };
  const [previewOpen, setPreviewOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const saleProductDropdownRef = useRef(null);

  useEffect(() => {
    if (!isOpen) {
      setSaleProductId("");
      setSaleQuantity("1");
      setSaleUnitPrice("");
      setSaleCustomerName("");
      setSaleCustomerPhone("");
      setSaleCustomerTin("");
      setSaleEbmNumber("");
      setSalePriceTier("retail");
      setSaleSerialNumber("");
      setSaleVariant("");
      setCartItems([]);
      setSalePaymentMethod("Cash");
      setSalePaymentStatus("Paid in Full");
      setSaleProductDropdownOpen(false);
      setSaleProductSearch("");
      setSavedSaleDoc(null);
      setPreviewOpen(false);
      setSendOpen(false);
    }
  }, [isOpen]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (saleProductDropdownRef.current && !saleProductDropdownRef.current.contains(e.target)) {
        setSaleProductDropdownOpen(false);
      }
    };
    if (saleProductDropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [saleProductDropdownOpen]);

  const saleItemPickerConfig = useMemo(() => {
    switch (activeArchId) {
      case "make-and-sell":
        return {
          label: "Select Finished Goods to Sell",
          placeholder: "-- Select finished bakery or manufactured batch --",
          searchPlaceholder: "Search finished goods...",
          emptyTitle: "No finished goods recorded in stock",
          emptySub: "Record finished goods in Stock first to sell."
        };
      case "agriculture":
      case "agriculture-livestock":
        return {
          label: "Select Livestock or Harvest to Sell",
          placeholder: "-- Select live animal, batch, or harvested yield --",
          searchPlaceholder: "Search live animals, batches, or produce...",
          emptyTitle: "No livestock or farm produce available",
          emptySub: "Register animals or log harvest in Livestock module first."
        };
      case "food-hospitality":
        return {
          label: "Select Menu Dish / Beverage to Sell",
          placeholder: "-- Select dish or beverage --",
          searchPlaceholder: "Search menu dishes...",
          emptyTitle: "No menu items recorded in stock",
          emptySub: "Register dishes in Kitchen Menu / Inventory first."
        };
      default:
        return {
          label: "Select Recorded Product to Sell",
          placeholder: "-- Select a product from inventory --",
          searchPlaceholder: "Search products by name or SKU...",
          emptyTitle: "No products recorded in stock",
          emptySub: "Record products in the Products module first to sell."
        };
    }
  }, [activeArchId]);

  const selectedSaleProduct = useMemo(() => {
    return (recordedProducts || []).find((p) => p.id === saleProductId) || null;
  }, [recordedProducts, saleProductId]);

  const filteredSaleProducts = useMemo(() => {
    const list = recordedProducts || [];
    if (!saleProductSearch.trim()) return list;
    const q = saleProductSearch.toLowerCase();
    return list.filter(
      (p) =>
        (p.title && String(p.title).toLowerCase().includes(q)) ||
        (p.sku && String(p.sku).toLowerCase().includes(q)) ||
        (p.category && String(p.category?.name || p.category).toLowerCase().includes(q))
    );
  }, [recordedProducts, saleProductSearch]);

  const handleSelectProduct = (prod) => {
    setSaleProductId(prod.id);
    setSalePriceTier("retail");
    setSaleSerialNumber(Array.isArray(prod.serialNumbers) && prod.serialNumbers[0] ? prod.serialNumbers[0] : "");
    setSaleVariant(Array.isArray(prod.variants) && prod.variants[0] ? (typeof prod.variants[0] === "string" ? prod.variants[0] : prod.variants[0]?.label || "") : "");
    setSaleUnitPrice(prod.sellingPriceRWF ? String(prod.sellingPriceRWF) : (prod.amountRWF ? String(prod.amountRWF) : ""));
    setSaleProductDropdownOpen(false);
    setSaleProductSearch("");
  };

  const handleSelectSaleProduct = (prodId) => {
    const prod = (recordedProducts || []).find((p) => p.id === prodId);
    if (prod) {
      handleSelectProduct(prod);
    }
  };

  const qtyNum = Number(saleQuantity) || 0;
  const unitPriceNum = parseNumericInput(saleUnitPrice) || 0;
  const unitCostNum = Number(selectedSaleProduct?.purchasePriceRWF ?? selectedSaleProduct?.unitCostRWF) || 0;
  const totalSaleAmount = qtyNum * unitPriceNum;
  const totalCostAmount = qtyNum * unitCostNum;
  const totalProfit = totalSaleAmount - totalCostAmount;
  const profitMarginPct = totalSaleAmount > 0 ? Math.round((totalProfit / totalSaleAmount) * 100) : 0;
  const isOutOfStock = selectedSaleProduct && (Number(selectedSaleProduct.quantity) || 0) <= 0;

  const isAgri = activeArchId === 'agriculture' || activeArchId === 'agriculture-livestock';
  const defaultUnit = isAgri ? 'head' : 'piece';
  const saleAvailableStock = Number(selectedSaleProduct?.quantity ?? selectedSaleProduct?.currentStock) || 0;
  const saleUnit = selectedSaleProduct?.unit || defaultUnit;
  const saleUnitCost = unitCostNum;
  const saleOriginalCatalogPrice = Number(selectedSaleProduct?.sellingPriceRWF ?? selectedSaleProduct?.amountRWF) || 0;
  const saleQtyNum = qtyNum;
  const salePriceNum = unitPriceNum;
  const isSalePriceChanged = Boolean(
    selectedSaleProduct &&
    salePriceNum > 0 &&
    salePriceNum !== saleOriginalCatalogPrice
  );
  const saleTotalAmount = totalSaleAmount;
  const saleTotalProfit = totalProfit;
  const saleProfitMarginPct = profitMarginPct;

  const cartTotalAmount = useMemo(
    () => cartItems.reduce((sum, item) => sum + (Number(item.totalAmount) || 0), 0),
    [cartItems]
  );
  const cartTotalProfit = useMemo(
    () => cartItems.reduce((sum, item) => sum + (Number(item.profitRWF) || 0), 0),
    [cartItems]
  );
  const exceedsAvailableStock = Boolean(selectedSaleProduct && qtyNum > saleAvailableStock);
  const hasValidDraftItem = Boolean(saleProductId && selectedSaleProduct && qtyNum > 0 && unitPriceNum > 0 && !exceedsAvailableStock);
  const grandTotalAmount = cartTotalAmount + (hasValidDraftItem ? totalSaleAmount : 0);
  const grandTotalProfit = cartTotalProfit + (hasValidDraftItem ? totalProfit : 0);
  const grandProfitMarginPct = grandTotalAmount > 0 ? Math.round((grandTotalProfit / grandTotalAmount) * 100) : 0;
  const totalCartLineCount = cartItems.length + (hasValidDraftItem ? 1 : 0);

  const handleAddCurrentItemToCart = () => {
    if (!hasValidDraftItem) return;
    const effectiveUnit = selectedSaleProduct.unit || defaultUnit;
    setCartItems((prev) => {
      const existingIdx = prev.findIndex(
        (it) => it.productId === selectedSaleProduct.id && Number(it.unitPriceRWF) === unitPriceNum && it.variant === saleVariant.trim()
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        const prevItem = next[existingIdx];
        const mergedQty = Number(prevItem.quantity) + qtyNum;
        next[existingIdx] = {
          ...prevItem,
          quantity: mergedQty,
          totalAmount: mergedQty * unitPriceNum,
          profitRWF: mergedQty * (unitPriceNum - unitCostNum)
        };
        return next;
      }
      return [
        ...prev,
        {
          cartKey: `${selectedSaleProduct.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          product: selectedSaleProduct,
          productId: selectedSaleProduct.id,
          productTitle: selectedSaleProduct.title,
          unit: effectiveUnit,
          quantity: qtyNum,
          unitPriceRWF: unitPriceNum,
          unitCostRWF: unitCostNum,
          totalAmount: totalSaleAmount,
          profitRWF: totalProfit,
          priceTier: salePriceTier,
          serialNumber: saleSerialNumber.trim(),
          variant: saleVariant.trim(),
          updateCatalogPrice: Boolean(saleUpdateCatalogPrice)
        }
      ];
    });
    setSaleProductId("");
    setSaleQuantity("1");
    setSaleUnitPrice("");
    setSaleSerialNumber("");
    setSaleVariant("");
    setSaleUpdateCatalogPrice(false);
    setSaleProductSearch("");
  };

  const handleRemoveCartItem = (cartKey) => {
    setCartItems((prev) => prev.filter((it) => it.cartKey !== cartKey));
  };

  const handleCreateSale = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    const finalItems = [...cartItems];
    if (hasValidDraftItem) {
      finalItems.push({
        cartKey: `draft-${selectedSaleProduct.id}`,
        product: selectedSaleProduct,
        productId: selectedSaleProduct.id,
        productTitle: selectedSaleProduct.title,
        unit: selectedSaleProduct.unit || defaultUnit,
        quantity: qtyNum,
        unitPriceRWF: unitPriceNum,
        unitCostRWF: unitCostNum,
        totalAmount: totalSaleAmount,
        profitRWF: totalProfit,
        priceTier: salePriceTier,
        serialNumber: saleSerialNumber.trim(),
        variant: saleVariant.trim(),
        updateCatalogPrice: Boolean(saleUpdateCatalogPrice)
      });
    }
    if (finalItems.length === 0) return;

    setIsSubmitting(true);
    try {
      const custName = saleCustomerName.trim() || "Walk-in Client";
      const custPhone = saleCustomerPhone.trim();
      const todayStr = new Date().toISOString().split("T")[0];
      const baseTs = Date.now();
      const orderGroupId = `ORD-${baseTs}`;
      const combinedTotal = finalItems.reduce((sum, it) => sum + (Number(it.totalAmount) || 0), 0);

      for (let idx = 0; idx < finalItems.length; idx++) {
        const item = finalItems[idx];
        const uniqueSaleId = `SALE-${baseTs}-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`;
        const itemVatSplit = taxProfile.rraEnabled
          ? computeVatSplit(item.totalAmount, taxProfile.regime, taxProfile.priceMode, "standard")
          : { netAmount: item.totalAmount, vatAmount: 0, totalAmount: item.totalAmount };

        const salePayload = {
          id: uniqueSaleId,
          title: `${item.quantity} ${item.unit} × ${item.productTitle}`,
          subPage: activePage || "All Sales",
          category: custPhone ? `${custName} (${custPhone})` : custName,
          account: salePaymentMethod,
          orderGroupId: finalItems.length > 1 ? orderGroupId : undefined,
          productId: item.productId,
          productTitle: item.productTitle,
          quantity: item.quantity,
          unit: item.unit,
          unitPriceRWF: item.unitPriceRWF,
          unitCostRWF: item.unitCostRWF,
          amountRWF: item.totalAmount,
          profitRWF: item.profitRWF,
          customer: custPhone ? `${custName} (${custPhone})` : custName,
          customerName: custName,
          customerPhone: custPhone,
          priceTier: item.priceTier || "retail",
          ...(item.serialNumber ? { serialNumber: item.serialNumber } : {}),
          ...(item.variant ? { variant: item.variant } : {}),
          ...(taxProfile.rraEnabled
            ? {
                customerTin: saleCustomerTin.trim(),
                ebmNumber: saleEbmNumber.trim(),
                netAmount: itemVatSplit.netAmount,
                vatAmount: itemVatSplit.vatAmount,
                taxCategory: taxProfile.regime === "vat_18" ? "standard" : "non_vat"
              }
            : {}),
          paymentMethod: salePaymentMethod,
          status: salePaymentStatus,
          type: "in",
          updateCatalogPrice: Boolean(item.updateCatalogPrice),
          newSellingPriceRWF: item.unitPriceRWF,
          date: todayStr
        };

        if (onSaveSale) {
          await Promise.resolve(
            onSaveSale(salePayload, item.product, {
              keepModalOpen: true,
              isCartFinal: idx === finalItems.length - 1,
              cartCount: finalItems.length,
              combinedTotalRWF: combinedTotal
            })
          );
        }
      }

      const vatSplit = taxProfile.rraEnabled
        ? computeVatSplit(combinedTotal, taxProfile.regime, taxProfile.priceMode, "standard")
        : { netAmount: combinedTotal, vatAmount: 0, totalAmount: combinedTotal };

      const isPaid = salePaymentStatus === "Paid in Full";
      const isPartial = salePaymentStatus === "Part-paid";
      const paidAmt = isPaid ? combinedTotal : (isPartial ? Math.round(combinedTotal / 2) : 0);
      const outstandingAmt = Math.max(0, combinedTotal - paidAmt);
      const invId = `INV-${Math.floor(100 + Math.random() * 900)}`;

      const newInvoiceDoc = {
        id: invId,
        type: "Invoice",
        title: `Commercial Tax Invoice #${invId}`,
        recipientName: custName,
        recipientPhone: custPhone,
        recipientEmail: "",
        amount: combinedTotal,
        paidAmount: paidAmt,
        outstandingAmount: outstandingAmt,
        date: todayStr,
        dueDate: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split("T")[0],
        status: outstandingAmt === 0 ? "Paid" : (paidAmt > 0 ? "Partial" : "Unpaid"),
        items: finalItems.map((it) => ({
          name: it.productTitle,
          quantity: it.quantity,
          unit: it.unit,
          unitPrice: it.unitPriceRWF,
          total: it.totalAmount
        })),
        notes: [
          `Sale recorded via ${salePaymentMethod} (${finalItems.length} item${finalItems.length === 1 ? "" : "s"}). Payment status: ${salePaymentStatus}.`,
          taxProfile.rraEnabled && taxProfile.showOnReceipts && taxProfile.tin
            ? `Seller TIN: ${taxProfile.tin}.`
            : "",
          taxProfile.rraEnabled && taxProfile.showOnReceipts && vatSplit.vatAmount > 0
            ? `Net: ${formatRWF(vatSplit.netAmount)} · VAT 18%: ${formatRWF(vatSplit.vatAmount)}.`
            : "",
          taxProfile.rraEnabled && saleCustomerTin.trim()
            ? `Buyer TIN: ${saleCustomerTin.trim()}.`
            : "",
          taxProfile.rraEnabled && saleEbmNumber.trim()
            ? `EBM Ref: ${saleEbmNumber.trim()}.`
            : ""
        ]
          .filter(Boolean)
          .join(" ")
      };

      if (addDemoRecord) {
        await Promise.resolve(addDemoRecord(activeArchId, "Documents", newInvoiceDoc));
      }

      setCartItems([]);
      setSavedSaleDoc(newInvoiceDoc);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020617]/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={onClose}
    >
                  <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-3xl bg-gradient-to-b from-[#0B215E] via-[#071644] to-[#040C26] border-2 border-[#218DFF]/40 shadow-2xl text-white animate-in zoom-in-95 duration-150 overflow-hidden my-auto"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-white/15 p-5 sm:p-6 shrink-0 bg-white/5">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#218DFF]/20 border border-[#9EDCFF]/30 flex items-center justify-center text-[#9EDCFF]">
                    <ShoppingBag className="w-5 h-5 text-[#9EDCFF]" />
                  </div>
                  <div>
                    <h3 className="font-orbitron text-base sm:text-lg font-bold text-white">
                      New sales
                    </h3>
                    <p className="text-[11px] text-slate-300">
                      Record a customer sale, auto-fill price &amp; track profit
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    className="px-2.5 py-1.5 rounded-xl bg-[#218DFF]/20 hover:bg-[#218DFF]/35 border border-[#9EDCFF]/30 text-[#9EDCFF] hover:text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                    title="Scan Product Barcode / QR"
                  >
                    <span>Scan</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                    }}
                    className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white cursor-pointer transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <BarcodeScannerModal
                  isOpen={scannerOpen}
                  onClose={() => setScannerOpen(false)}
                  onDetected={handleBarcodeDetectedForSale}
                  title="Scan Product for Sale"
                />
              </div>

              {/* Form Body or Success Invoice Actions */}
              {savedSaleDoc ? (
                <div className="p-6 sm:p-8 flex flex-col items-center text-center space-y-5 animate-in zoom-in-95 duration-200">
                  <div className="w-16 h-16 rounded-full bg-emerald-500/20 border-2 border-emerald-400 text-emerald-400 flex items-center justify-center shadow-lg">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-orbitron text-xl sm:text-2xl font-extrabold text-white">
                      Sale Recorded Successfully
                    </h3>
                    <p className="text-xs text-slate-300">
                      Commercial Tax Invoice <span className="font-mono text-[#9EDCFF] font-bold">#{savedSaleDoc.id}</span> generated and synced with your ledger.
                    </p>
                  </div>

                  {/* Summary Card */}
                  <div className="w-full p-4 rounded-2xl bg-white/5 border border-white/10 text-xs space-y-2 text-left">
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Customer:</span>
                      <strong className="text-white">{savedSaleDoc.recipientName}</strong>
                    </div>
                    <div className="flex justify-between items-center">
                      <span className="text-slate-400">Total Billed:</span>
                      <strong className="font-orbitron text-white text-sm">{formatRWF(savedSaleDoc.amount)}</strong>
                    </div>
                    {savedSaleDoc.outstandingAmount > 0 && (
                      <div className="flex justify-between items-center text-amber-300 pt-1.5 border-t border-white/10">
                        <span className="font-bold">Outstanding Balance:</span>
                        <strong className="font-orbitron font-bold text-sm">{formatRWF(savedSaleDoc.outstandingAmount)}</strong>
                      </div>
                    )}
                  </div>

                  {/* Action Buttons: [View Invoice] [Send Invoice] [Download PDF] */}
                  <div className="flex flex-wrap items-center justify-center gap-2.5 w-full pt-2">
                    <button
                      type="button"
                      onClick={() => setPreviewOpen(true)}
                      className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-[#9EDCFF] hover:text-white flex items-center gap-1.5 cursor-pointer transition-all"
                    >
                      <Eye className="w-4 h-4 text-[#218DFF]" />
                      <span>View Invoice</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSendOpen(true)}
                      className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-500 hover:to-teal-600 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shadow-lg transition-all"
                    >
                      <Send className="w-4 h-4" />
                      <span>Send Invoice</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => downloadDocumentFile(savedSaleDoc)}
                      className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/20 text-xs font-bold text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer transition-all"
                    >
                      <Download className="w-4 h-4" />
                      <span>Download PDF</span>
                    </button>
                  </div>

                  <div className="pt-2 w-full">
                    <button
                      type="button"
                      onClick={() => {
                        setSavedSaleDoc(null);
                        onClose();
                      }}
                      className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs text-slate-400 hover:text-white cursor-pointer transition-colors"
                    >
                      Done &amp; Return to Dashboard
                    </button>
                  </div>
                </div>
              ) : (
              <form onSubmit={handleCreateSale} className="flex flex-col flex-1 overflow-hidden min-h-0">
                <div className="overflow-y-auto p-5 sm:p-6 space-y-4 flex-1">
                {/* 1. Select Recorded Product (Custom Dropdown Design) */}
                <div className="space-y-1.5 relative" ref={saleProductDropdownRef}>
                  <label className="block text-xs font-semibold text-slate-200">
                    {saleItemPickerConfig.label} <span className="text-rose-400">*</span>
                  </label>
                  
                  {/* Custom Dropdown Trigger Button matching existing design */}
                  <button
                    type="button"
                    onClick={() => setSaleProductDropdownOpen((prev) => !prev)}
                    style={{ backgroundColor: '#071644', borderColor: '#218DFF', color: '#ffffff' }}
                    className="w-full px-3.5 py-2.5 rounded-xl exbos-modal-input text-xs sm:text-sm text-white flex items-center justify-between gap-2 cursor-pointer transition-all hover:border-[#218DFF] focus:outline-none text-left"
                  >
                    {selectedSaleProduct ? (
                      <div className="flex items-center gap-2 truncate">
                        <Package className="w-4 h-4 text-[#218DFF] shrink-0" />
                        <span className="font-bold text-white truncate">{selectedSaleProduct.title}</span>
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-mono shrink-0">
                          {saleAvailableStock} {saleUnit} left
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[#218DFF]/20 text-[#9EDCFF] text-[10px] font-orbitron font-bold shrink-0">
                          {formatRWF(selectedSaleProduct.sellingPriceRWF || selectedSaleProduct.unitCostRWF || 0)}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-400 text-xs sm:text-sm flex items-center gap-2">
                        <Package className="w-4 h-4 text-slate-500" />
                        <span>{saleItemPickerConfig.placeholder}</span>
                      </span>
                    )}
                    <ChevronDown
                      className={`w-4 h-4 text-[#218DFF] shrink-0 transition-transform duration-200 ${
                        saleProductDropdownOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {/* Custom Dropdown Menu Panel */}
                  {saleProductDropdownOpen && (
                    <div className="spring-dropdown-panel absolute left-0 right-0 top-full mt-1.5 rounded-2xl bg-[#06143b] border-2 border-[#218DFF]/70 shadow-[0_20px_50px_rgba(0,0,0,0.95),0_0_30px_rgba(33,141,255,0.35)] z-50 p-2.5 max-h-72 flex flex-col space-y-2 backdrop-blur-xl">
                      {recordedProducts.length > 3 && (
                        <div className="relative shrink-0">
                          <Search className="w-3.5 h-3.5 text-[#218DFF] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={saleProductSearch}
                            onChange={(e) => setSaleProductSearch(e.target.value)}
                            placeholder={saleItemPickerConfig.searchPlaceholder}
                            className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-[#040C26] border border-white/15 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
                            onClick={(e) => e.stopPropagation()}
                          />
                        </div>
                      )}

                      <div className="overflow-y-auto space-y-1 pr-1 max-h-56">
                        {filteredSaleProducts.length === 0 ? (
                          <div className="py-4 text-center text-xs text-slate-400">
                            No matching products found.
                          </div>
                        ) : (
                          filteredSaleProducts.map((p) => {
                            const isSelected = p.id === saleProductId
                            const pStock = Number(p.quantity) || 0
                            const pPrice = Number(p.sellingPriceRWF) || Number(p.unitCostRWF) || 0
                            return (
                              <button
                                key={p.id}
                                type="button"
                                onClick={() => {
                                  handleSelectSaleProduct(p.id)
                                  setSaleProductDropdownOpen(false)
                                }}
                                className={`w-full text-left p-2.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer transition-all border ${
                                  isSelected
                                    ? 'bg-gradient-to-r from-[#1045CA] to-[#0A2786] border-[#9EDCFF]/60 text-white shadow-sapphire-glow'
                                    : 'bg-white/5 border-transparent hover:bg-white/10 hover:border-[#218DFF]/50 text-slate-200'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-2">
                                    <Package className="w-3.5 h-3.5 text-[#218DFF] shrink-0" />
                                    <span className="font-bold text-xs text-white truncate">{p.title}</span>
                                    {p.category && (
                                      <span className="text-[10px] text-slate-400 font-normal truncate">({p.category})</span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-300">
                                    <span className={pStock <= (Number(p.lowStockAlert) || 5) ? 'text-amber-400 font-bold' : 'text-emerald-400 font-medium'}>
                                      Stock: {pStock} {p.unit || 'units'}
                                    </span>
                                    <span>•</span>
                                    <span>Cost: {formatRWF(p.purchasePriceRWF || p.unitCostRWF || 0)}</span>
                                  </div>
                                </div>
                                <div className="text-right shrink-0">
                                  <div className="font-orbitron font-extrabold text-xs text-[#9EDCFF]">
                                    {formatRWF(pPrice)}
                                  </div>
                                  {isSelected && (
                                    <span className="inline-flex items-center gap-1 text-[10px] text-emerald-300 font-bold">
                                      <Check className="w-3 h-3" /> Selected
                                    </span>
                                  )}
                                </div>
                              </button>
                            )
                          })
                        )}
                      </div>
                    </div>
                  )}

                  {/* Stock & Cost info pill if product selected */}
                  {selectedSaleProduct && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between text-[11px] px-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-slate-300">
                        <span className="flex items-center gap-1.5">
                          <Package className="w-3.5 h-3.5 text-[#218DFF]" />
                          <span>In Stock: <strong className="text-white">{saleAvailableStock} {saleUnit}</strong></span>
                        </span>
                        <span>Unit Cost: <strong className="text-slate-200">{formatRWF(saleUnitCost)}</strong></span>
                        <span>Catalog Price: <strong className="text-[#9EDCFF]">{formatRWF(saleOriginalCatalogPrice)}</strong></span>
                      </div>

                      {/* Dual Retail / Wholesale Price Tier Toggle */}
                      {Number(selectedSaleProduct.wholesalePriceRWF || 0) > 0 && (
                        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#218DFF]/10 border border-[#218DFF]/30 text-[11px]">
                          <span className="text-[#9EDCFF] font-semibold">
                            Pricing Mode (Wholesale min {selectedSaleProduct.wholesaleMinQty || 5} {saleUnit})
                          </span>
                          <div className="inline-flex rounded-lg bg-[#03091F] p-0.5 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setSalePriceTier("retail");
                                setSaleUnitPrice(String(selectedSaleProduct.sellingPriceRWF || selectedSaleProduct.amountRWF || 0));
                              }}
                              className={`px-2.5 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                                salePriceTier === "retail" ? "bg-[#218DFF] text-white" : "text-slate-400 hover:text-white"
                              }`}
                            >
                              Retail ({formatRWF(selectedSaleProduct.sellingPriceRWF || 0)})
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSalePriceTier("wholesale");
                                setSaleUnitPrice(String(selectedSaleProduct.wholesalePriceRWF));
                              }}
                              className={`px-2.5 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                                salePriceTier === "wholesale" ? "bg-emerald-500 text-slate-950" : "text-slate-400 hover:text-white"
                              }`}
                            >
                              Wholesale ({formatRWF(selectedSaleProduct.wholesalePriceRWF)})
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Variant & Serial / IMEI Picker */}
                      {(Boolean(selectedSaleProduct.trackSerialNumbers) ||
                        (Array.isArray(selectedSaleProduct.serialNumbers) && selectedSaleProduct.serialNumbers.length > 0) ||
                        (Array.isArray(selectedSaleProduct.variants) && selectedSaleProduct.variants.length > 0)) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          {Array.isArray(selectedSaleProduct.variants) && selectedSaleProduct.variants.length > 0 && (
                            <div>
                              <label className="block text-[10px] font-bold text-[#9EDCFF] mb-1">Select Variant</label>
                              <select
                                value={saleVariant}
                                onChange={(e) => setSaleVariant(e.target.value)}
                                className="w-full px-3 py-2 rounded-xl bg-[#071644] border border-white/15 text-xs text-white"
                              >
                                {selectedSaleProduct.variants.map((v, i) => {
                                  const label = typeof v === "string" ? v : v?.label || "";
                                  return (
                                    <option key={i} value={label}>
                                      {label}
                                    </option>
                                  );
                                })}
                              </select>
                            </div>
                          )}
                          {(Boolean(selectedSaleProduct.trackSerialNumbers) ||
                            (Array.isArray(selectedSaleProduct.serialNumbers) && selectedSaleProduct.serialNumbers.length > 0)) && (
                            <div>
                              <label className="block text-[10px] font-bold text-[#9EDCFF] mb-1">IMEI / Serial Number</label>
                              {Array.isArray(selectedSaleProduct.serialNumbers) && selectedSaleProduct.serialNumbers.length > 0 ? (
                                <select
                                  value={saleSerialNumber}
                                  onChange={(e) => setSaleSerialNumber(e.target.value)}
                                  className="w-full px-3 py-2 rounded-xl bg-[#071644] border border-white/15 text-xs font-mono text-white"
                                >
                                  {selectedSaleProduct.serialNumbers.map((sn, i) => (
                                    <option key={i} value={sn}>
                                      {sn}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  type="text"
                                  value={saleSerialNumber}
                                  onChange={(e) => setSaleSerialNumber(e.target.value)}
                                  placeholder="Scan or enter IMEI / Serial"
                                  className="w-full px-3 py-2 rounded-xl bg-[#071644] border border-white/15 text-xs font-mono text-white"
                                />
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 2. Quantity & Selling Price per Unit */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-200">
                      Quantity to sell <span className="text-rose-400">*</span>
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        required
                        value={saleQuantity}
                        onChange={(e) => setSaleQuantity(e.target.value)}
                        placeholder="e.g. 5"
                        style={{ backgroundColor: '#071644', color: '#ffffff' }}
                        className="w-full pl-3.5 pr-20 py-2.5 rounded-xl exbos-modal-input text-xs sm:text-sm text-white font-orbitron font-bold focus:outline-none"
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-[#9EDCFF] uppercase pointer-events-none">
                        {saleUnit}
                      </span>
                    </div>
                    {selectedSaleProduct && saleQtyNum > saleAvailableStock && (
                      <p className="text-[11px] text-rose-400 font-bold">
                        Insufficient stock: requested {saleQtyNum}, only {saleAvailableStock} {saleUnit} available.
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-200">
                      <span>
                        Selling price per unit <span className="text-rose-400">*</span>
                      </span>
                      {isBranchManager && activeBranchPermissions?.canEditPrices === false && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200">
                          Locked by HQ
                        </span>
                      )}
                    </label>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="numeric"
                        required={cartItems.length === 0}
                        readOnly={Boolean(isBranchManager && activeBranchPermissions?.canEditPrices === false)}
                        value={saleUnitPrice === '' ? '' : formatWithCommas(saleUnitPrice)}
                        onChange={(e) => {
                          if (isBranchManager && activeBranchPermissions?.canEditPrices === false) return
                          const raw = e.target.value.replace(/[^0-9]/g, '')
                          setSaleUnitPrice(raw === '' ? '' : Number(raw))
                        }}
                        placeholder="0"
                        style={{ backgroundColor: '#071644', color: '#ffffff' }}
                        className={`w-full pl-3.5 pr-14 py-2.5 rounded-xl exbos-modal-input text-xs sm:text-sm text-white font-orbitron font-bold focus:outline-none ${
                          isBranchManager && activeBranchPermissions?.canEditPrices === false ? 'opacity-80 cursor-not-allowed' : ''
                        }`}
                      />
                      <span className="absolute right-3.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400 pointer-events-none">
                        RWF
                      </span>
                    </div>
                  </div>
                </div>

                {/* 3. Price Changed Alert & Option to update catalog price or keep existing */}
                {isSalePriceChanged && (
                  <div className="p-3.5 rounded-2xl bg-[#071644] border-2 border-[#218DFF]/60 space-y-2 animate-in fade-in duration-150">
                    <div className="flex items-center gap-2 text-xs text-[#9EDCFF] font-bold">
                      <Info className="w-4 h-4 text-[#218DFF] shrink-0" />
                      <span>
                        Price adjusted from catalog ({formatRWF(saleOriginalCatalogPrice)}) to {formatRWF(salePriceNum)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1.5 border-t border-white/10">
                      <span className="text-slate-300 text-[11px]">
                        Update product catalog price for future sales?
                      </span>
                      <label className="flex items-center gap-2 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={saleUpdateCatalogPrice}
                          onChange={(e) => setSaleUpdateCatalogPrice(e.target.checked)}
                          className="w-4 h-4 rounded text-[#218DFF] focus:ring-0 cursor-pointer accent-[#218DFF]"
                        />
                        <span className={`text-xs font-bold ${saleUpdateCatalogPrice ? 'text-emerald-400' : 'text-slate-400'}`}>
                          {saleUpdateCatalogPrice ? 'Yes, update catalog' : 'No, keep catalog'}
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* 3B. Multi-Item Sale Cart Actions & Line Items */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={!hasValidDraftItem}
                    onClick={handleAddCurrentItemToCart}
                    className="w-full py-2.5 px-3.5 rounded-xl bg-[#218DFF]/20 hover:bg-[#218DFF]/30 disabled:opacity-40 disabled:cursor-not-allowed border border-[#9EDCFF]/35 text-[#9EDCFF] hover:text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Plus className="w-4 h-4" />
                    <span>Add Product to Customer Cart &amp; Pick Another</span>
                  </button>

                  {cartItems.length > 0 && (
                    <div className="rounded-2xl bg-[#040D29]/90 border border-[#218DFF]/40 p-3 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#9EDCFF] uppercase tracking-wider">
                        <span>Customer Cart ({cartItems.length} item{cartItems.length === 1 ? '' : 's'})</span>
                        <span className="font-orbitron text-white">{formatRWF(cartTotalAmount)}</span>
                      </div>
                      <div className="divide-y divide-white/10 max-h-40 overflow-y-auto">
                        {cartItems.map((it) => (
                          <div key={it.cartKey} className="py-1.5 flex items-center justify-between gap-2 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{it.productTitle}</div>
                              <div className="text-[10px] text-slate-400">
                                {it.quantity} {it.unit} × {formatRWF(it.unitPriceRWF)}
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="font-orbitron font-bold text-emerald-300 text-xs">
                                {formatRWF(it.totalAmount)}
                              </span>
                              <button
                                type="button"
                                onClick={() => handleRemoveCartItem(it.cartKey)}
                                className="p-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                                title="Remove item from cart"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* 4. Live Profit & Revenue Summary Card (Grand Total across Cart + Current Item) */}
                {grandTotalAmount > 0 && (
                  <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-300">
                        {totalCartLineCount > 1
                          ? `Grand Total (${totalCartLineCount} items):`
                          : 'Total Sale Amount:'}
                      </span>
                      <span className="font-orbitron font-extrabold text-base text-white">
                        {formatRWF(grandTotalAmount)}
                      </span>
                    </div>

                    {/* Amount in words */}
                    <p className="text-[10px] text-[#9EDCFF] font-medium italic truncate">
                      {numberToWordsEnglish(grandTotalAmount)}
                    </p>

                    {/* Expected Profit Banner */}
                    <div className="flex items-center justify-between pt-2 border-t border-white/10 bg-emerald-500/10 px-2.5 py-1.5 rounded-xl border border-emerald-500/20">
                      <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                        <TrendingUp className="w-4 h-4 text-emerald-400" />
                        <span>Expected Profit:</span>
                      </span>
                      <span className="font-orbitron font-extrabold text-sm text-emerald-400">
                        {grandTotalProfit >= 0 ? '+' : ''}{formatRWF(grandTotalProfit)} ({grandProfitMarginPct}%)
                      </span>
                    </div>
                  </div>
                )}

                {/* 5. Customer Details: Name & Phone Number */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-200">
                      Customer Name
                    </label>
                    <input
                      type="text"
                      value={saleCustomerName}
                      onChange={(e) => setSaleCustomerName(e.target.value)}
                      placeholder="e.g. Patrick Mugabo or Walk-in Client"
                      style={{ backgroundColor: '#071644', color: '#ffffff' }}
                      className="w-full px-3.5 py-2.5 rounded-xl exbos-modal-input text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-200">
                      Customer Phone Number <span className="text-slate-400 font-normal">(Optional)</span>
                    </label>
                    <input
                      type="tel"
                      value={saleCustomerPhone}
                      onChange={(e) => setSaleCustomerPhone(e.target.value)}
                      placeholder="e.g. +250 788 123 456"
                      style={{ backgroundColor: '#071644', color: '#ffffff' }}
                      className="w-full px-3.5 py-2.5 rounded-xl exbos-modal-input text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* 5b. Optional RRA Tax & EBM Fields (Only shown when user opted in) */}
                {taxProfile.rraEnabled && taxProfile.trackEbmNumbers && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1 p-3 rounded-2xl bg-[#218DFF]/10 border border-[#218DFF]/25">
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[#9EDCFF]">
                        Customer TIN <span className="text-slate-400 font-normal">(Optional B2B)</span>
                      </label>
                      <input
                        type="text"
                        maxLength={9}
                        value={saleCustomerTin}
                        onChange={(e) => setSaleCustomerTin(e.target.value.replace(/\D/g, "").slice(0, 9))}
                        placeholder="9-digit Buyer TIN"
                        style={{ backgroundColor: "#071644", color: "#ffffff" }}
                        className="w-full px-3 py-2 rounded-xl exbos-modal-input text-xs text-white font-mono placeholder-slate-400 focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-[#9EDCFF]">
                        RRA EBM Receipt # <span className="text-slate-400 font-normal">(Optional)</span>
                      </label>
                      <input
                        type="text"
                        value={saleEbmNumber}
                        onChange={(e) => setSaleEbmNumber(e.target.value)}
                        placeholder="e.g. SDC0012345"
                        style={{ backgroundColor: "#071644", color: "#ffffff" }}
                        className="w-full px-3 py-2 rounded-xl exbos-modal-input text-xs text-white font-mono placeholder-slate-400 focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {/* 6. Payment Method & Status */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-200">
                      Payment Method
                    </label>
                    <CustomSelect
                      value={salePaymentMethod}
                      onChange={setSalePaymentMethod}
                      options={[
                        "MTN MoMo Business",
                        "Cash",
                        "Airtel Money",
                        "Bank Transfer (BK / BPR)"
                      ]}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-200">
                      Payment Status
                    </label>
                    <select
                      value={salePaymentStatus}
                      onChange={(e) => setSalePaymentStatus(e.target.value)}
                      style={{ backgroundColor: '#071644', color: '#ffffff' }}
                      className="w-full px-3.5 py-2.5 rounded-xl exbos-modal-input text-xs sm:text-sm text-white focus:outline-none cursor-pointer"
                    >
                      <option value="Paid in Full" style={{ backgroundColor: '#071644', color: '#ffffff' }}>Paid in Full</option>
                      <option value="Unpaid (Credit Book / Debt)" style={{ backgroundColor: '#071644', color: '#ffffff' }}>Unpaid (Credit Book / Debt)</option>
                      <option value="Part-paid" style={{ backgroundColor: '#071644', color: '#ffffff' }}>Part-paid</option>
                    </select>
                  </div>
                </div>

                {/* Credit / Outstanding Debt Warning Banner */}
                {salePaymentStatus !== 'Paid in Full' && (
                  <div className="p-3.5 rounded-2xl bg-[#0d2354] border-2 border-amber-400/60 shadow-[0_4px_20px_rgba(245,158,11,0.15)] flex items-start gap-3 animate-in fade-in duration-200">
                    <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5 animate-pulse" />
                    <div className="space-y-1 text-xs">
                      <div className="font-bold text-amber-300 flex items-center gap-2">
                        <span>Notice: Credit Book &amp; Debt Ledger Sync</span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-[10px] font-mono text-amber-300 uppercase">
                          {salePaymentStatus}
                        </span>
                      </div>
                      <p className="text-slate-200 text-[11px] leading-relaxed">
                        Because this sale is not paid in full ({salePaymentStatus}), the system will automatically add{' '}
                        <strong className="text-white font-semibold">
                          {saleCustomerName.trim() || 'this customer'}
                        </strong>{' '}
                        to{' '}
                        <strong className="text-amber-300 font-semibold">
                          "Who Owes You Money" (Customer Debt Ledger)
                        </strong>{' '}
                        with an outstanding balance of{' '}
                        <strong className="text-white font-orbitron font-bold">
                          {formatRWF(grandTotalAmount)}
                        </strong>
                        .
                      </p>
                    </div>
                  </div>
                )}

                </div>

                {/* Modal Footer Actions (Pinned at Bottom) */}
                <div className="flex items-center justify-end gap-3 p-4 sm:p-5 border-t border-white/15 shrink-0 bg-[#040C26]/90">
                  <button
                    type="button"
                    onClick={() => {
                      onClose()
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-slate-300 hover:text-white cursor-pointer transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting || exceedsAvailableStock || (cartItems.length === 0 && !hasValidDraftItem)}
                    className="btn-sapphire-clean px-6 py-2.5 text-xs font-bold flex items-center gap-2 cursor-pointer shadow-lg disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 text-[#9EDCFF] animate-spin" />
                    ) : (
                      <Check className="w-4 h-4 text-[#9EDCFF]" />
                    )}
                    <span>
                      {isSubmitting
                        ? 'Recording Sale...'
                        : grandTotalAmount > 0
                        ? `Record Sale (${formatRWF(grandTotalAmount)})`
                        : 'Record Sale'}
                    </span>
                  </button>
                </div>
              </form>
              )}
            </div>

      {/* Linked Document Preview Modal */}
      <DocumentPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        document={savedSaleDoc}
        onOpenSendModal={() => {
          setPreviewOpen(false);
          setSendOpen(true);
        }}
      />

      {/* Linked Document Sending Modal */}
      <SendDocumentModal
        isOpen={sendOpen}
        onClose={() => setSendOpen(false)}
        document={savedSaleDoc}
      />
    </div>
  );
}
