import React, { useState, useEffect, useRef, useMemo } from "react";
import { Box, X, Camera, VideoOff, TrendingUp, Percent, Tag, Plus, Check, Barcode, QrCode, Loader2 } from "lucide-react";
import { formatRWF, formatWithCommas, parseNumericInput, numberToWordsEnglish } from "../../../utils/currencyWords";
import { renderBarcodeSvg } from "../../../utils/barcodeUtils";
import BarcodeScannerModal from "../../common/BarcodeScannerModal";
import ProductQrCode from "../../../utils/qrCodeGenerator";
import CustomSelect from "../../common/CustomSelect";

export default function ProductModal({
  isOpen,
  onClose,
  editRow = null,
  activeArchId = "buy-and-sell",
  activePage = "Products",
  categoryOptions = [],
  onAddCategory = () => {},
  onSaveProduct
}) {
  const DEFAULT_CATEGORIES = [
    "General",
    "Building Materials",
    "Tiles & Ceramics",
    "Paints & Coatings",
    "Plumbing & Hardware",
    "Electrical Supplies",
    "Fast Moving Consumer Goods"
  ];

  const [title, setTitle] = useState("");
  const [productSku, setProductSku] = useState("");
  const [productColor, setProductColor] = useState("");
  const [productStyle, setProductStyle] = useState("");
  const [productCategory, setProductCategory] = useState("General");
  const [customCategories, setCustomCategories] = useState([]);
  const [showInlineCategoryInput, setShowInlineCategoryInput] = useState(false);
  const [inlineCategoryName, setInlineCategoryName] = useState("");
  const [productUnit, setProductUnit] = useState("piece");
  const [productPurchasePrice, setProductPurchasePrice] = useState("");
  const [productSellingPrice, setProductSellingPrice] = useState("");
  const [productCurrentStock, setProductCurrentStock] = useState("0");
  const [productLowStockAlert, setProductLowStockAlert] = useState("5");
  const [productIsApproximateQty, setProductIsApproximateQty] = useState(false);
  const [productThresholdLow, setProductThresholdLow] = useState("5");
  const [productThresholdMed, setProductThresholdMed] = useState("20");
  const [productThresholdHigh, setProductThresholdHigh] = useState("50");
  const [wholesalePrice, setWholesalePrice] = useState("");
  const [wholesaleMinQty, setWholesaleMinQty] = useState("5");
  const [batchNumber, setBatchNumber] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [trackSerialNumbers, setTrackSerialNumbers] = useState(false);
  const [serialNumbersText, setSerialNumbersText] = useState("");
  const [variantsText, setVariantsText] = useState("");
  const [showAdvancedRetail, setShowAdvancedRetail] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState("");
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    const resolveCatName = (val) => {
      if (!val) return "General";
      if (typeof val === "string") return val;
      return val.name || val.title || val.label || "General";
    };
    if (editRow) {
      setTitle(editRow.title || editRow.name || "");
      setProductSku(editRow.sku || editRow.barcode || "");
      setProductColor(editRow.color || "");
      setProductStyle(editRow.style || editRow.variant || "");
      setProductCategory(resolveCatName(editRow.category));
      setProductUnit(editRow.unit || "piece");
      setProductPurchasePrice(editRow.purchasePriceRWF ? String(editRow.purchasePriceRWF) : "");
      setProductSellingPrice(editRow.sellingPriceRWF ? String(editRow.sellingPriceRWF) : "");
      setProductCurrentStock(editRow.quantity !== undefined ? String(editRow.quantity) : "0");
      setProductLowStockAlert(editRow.lowStockAlert !== undefined ? String(editRow.lowStockAlert) : "5");
      setProductIsApproximateQty(Boolean(editRow.isApproximateQty));
      setWholesalePrice(editRow.wholesalePriceRWF ? String(editRow.wholesalePriceRWF) : "");
      setWholesaleMinQty(editRow.wholesaleMinQty ? String(editRow.wholesaleMinQty) : "5");
      setBatchNumber(editRow.batchNumber || "");
      setExpiryDate(editRow.expiryDate ? String(editRow.expiryDate).slice(0, 10) : "");
      setTrackSerialNumbers(Boolean(editRow.trackSerialNumbers || (Array.isArray(editRow.serialNumbers) && editRow.serialNumbers.length > 0)));
      setSerialNumbersText(Array.isArray(editRow.serialNumbers) ? editRow.serialNumbers.join(", ") : "");
      setVariantsText(Array.isArray(editRow.variants) ? editRow.variants.map((v) => (typeof v === "string" ? v : v?.label || "")).filter(Boolean).join(", ") : "");
      setShowAdvancedRetail(
        Boolean(
          editRow.wholesalePriceRWF ||
            editRow.batchNumber ||
            editRow.expiryDate ||
            editRow.trackSerialNumbers ||
            (Array.isArray(editRow.variants) && editRow.variants.length > 0)
        )
      );
    } else if (isOpen) {
      setTitle("");
      setProductSku("");
      setProductColor("");
      setProductStyle("");
      setProductCategory(resolveCatName(categoryOptions[0]));
      setProductUnit("piece");
      setProductPurchasePrice("");
      setProductSellingPrice("");
      setProductCurrentStock("0");
      setProductLowStockAlert("5");
      setProductIsApproximateQty(false);
      setWholesalePrice("");
      setWholesaleMinQty("5");
      setBatchNumber("");
      setExpiryDate("");
      setTrackSerialNumbers(false);
      setSerialNumbersText("");
      setVariantsText("");
      setShowAdvancedRetail(false);
      setShowInlineCategoryInput(false);
      setInlineCategoryName("");
    }
  }, [editRow, isOpen]);

  const allCategoryNames = useMemo(() => {
    const names = new Set();
    DEFAULT_CATEGORIES.forEach((c) => names.add(c));
    (categoryOptions || []).forEach((c) => {
      const n = typeof c === "string" ? c : c?.name || c?.title;
      if (n && n.trim()) names.add(n.trim());
    });
    customCategories.forEach((c) => {
      if (c && c.trim()) names.add(c.trim());
    });
    return Array.from(names);
  }, [categoryOptions, customCategories]);

  const handleCreateInlineCategory = (e) => {
    if (e) e.preventDefault();
    const trimmed = inlineCategoryName.trim();
    if (!trimmed) return;
    setCustomCategories((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    setProductCategory(trimmed);
    if (onAddCategory) {
      onAddCategory({ name: trimmed, status: "Active" });
    }
    setInlineCategoryName("");
    setShowInlineCategoryInput(false);
  };

  const startCameraScan = () => {
    setCameraError("");
    setCameraActive(true);
  };

  const stopCameraScan = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
    setCameraError("");
  };

  const handleSimulateScan = (code) => {
    setProductSku(code);
    stopCameraScan();
  };

  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen && cameraActive) {
      stopCameraScan();
    }
    return () => {
      stopCameraScan();
    };
  }, [isOpen, cameraActive]);

  if (!isOpen) return null;

  const cost = parseNumericInput(productPurchasePrice) || 0;
  const price = parseNumericInput(productSellingPrice) || 0;
  const stock = Number(productCurrentStock) || 0;
  const lowStock = Number(productLowStockAlert) || 5;
  const unitIncome = Math.max(0, price - cost);
  const marginPct = price > 0 ? Math.round((unitIncome / price) * 100) : 0;
  const activeBarcodePreview = productSku.trim() || "600123456789";

  const handleCreateProduct = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!title.trim()) return;
    setIsSubmitting(true);
    try {

    const generatedSku = productSku.trim() || `600${Math.floor(1000000000 + Math.random() * 9000000000)}`;

    const payload = {
      id: editRow ? editRow.id : `PROD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: title.trim(),
      subPage: activePage,
      category: typeof productCategory === "object" ? (productCategory?.name || "General") : (productCategory || "General"),
      sku: generatedSku,
      barcode: generatedSku,
      unit: productUnit,
      color: productColor.trim(),
      style: productStyle.trim(),
      purchasePriceRWF: cost,
      unitCostRWF: cost,
      sellingPriceRWF: price,
      wholesalePriceRWF: parseNumericInput(wholesalePrice) || 0,
      wholesaleMinQty: Math.max(1, Number(wholesaleMinQty) || 5),
      batchNumber: batchNumber.trim(),
      expiryDate: expiryDate ? String(expiryDate).slice(0, 10) : "",
      trackSerialNumbers: Boolean(trackSerialNumbers),
      serialNumbers: serialNumbersText
        .split(/[\n,|]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      variants: variantsText
        .split(/[,|]+/)
        .map((v) => v.trim())
        .filter(Boolean),
      expectedUnitProfitRWF: unitIncome,
      expectedMarginPct: marginPct,
      amountRWF: price * stock,
      quantity: stock,
      currentStock: stock,
      lowStockAlert: lowStock,
      isApproximateQty: productIsApproximateQty,
      approximateThresholds: productIsApproximateQty ? {
        low: Number(productThresholdLow) || 5,
        medium: Number(productThresholdMed) || 20,
        high: Number(productThresholdHigh) || 50
      } : null,
      status: stock <= lowStock ? "Low Stock" : "Active",
      type: "in",
      date: editRow?.date || new Date().toISOString().split("T")[0]
    };

    stopCameraScan();
    if (onSaveProduct) {
      await Promise.resolve(onSaveProduct(payload, Boolean(editRow)));
    }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#020617]/80 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      onClick={() => {
        stopCameraScan();
        onClose();
      }}
    >
      <BarcodeScannerModal
        isOpen={cameraActive}
        onClose={stopCameraScan}
        onDetected={(code) => {
          setProductSku(code);
          stopCameraScan();
        }}
        title="Scan Product SKU / Barcode"
      />
                  <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-3xl bg-gradient-to-b from-[#0B215E] via-[#071644] to-[#040C26] border-2 border-[#218DFF]/40 shadow-2xl text-white animate-in zoom-in-95 duration-150 overflow-hidden my-auto"
            >
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-white/15 p-5 sm:p-6 shrink-0 bg-white/5">
                <div className="flex items-center gap-2.5">
                  <Box className="w-5 h-5 text-[#9EDCFF]" />
                  <h3 className="font-orbitron text-base sm:text-lg font-bold text-white">
                    {editRow
                      ? 'Edit product'
                      : activeArchId === 'agriculture'
                      ? 'Register New Farm Input'
                      : 'New product'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    stopCameraScan()
                    onClose()
                  }}
                  className="p-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-rose-300 cursor-pointer transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Form Body */}
              <form onSubmit={handleCreateProduct} className="flex flex-col flex-1 overflow-hidden min-h-0">
                <div className="overflow-y-auto p-5 sm:p-6 space-y-4 flex-1">
                {/* Row 1: Product name & SKU / Barcode */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-200">
                      {activeArchId === 'agriculture' ? 'Farm Input / Item Name *' : 'Product name *'}
                    </label>
                    <input
                      type="text"
                      required
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder={
                        activeArchId === 'agriculture'
                          ? 'e.g. Tunga Balanced Pig Feed 50kg'
                          : 'e.g. Twyford Ceramic Floor Tiles'
                      }
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white focus:outline-none focus:border-[#218DFF] focus:bg-white/15 transition-all"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-200">
                        SKU / Barcode
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const autoCode = `600${Math.floor(1000000000 + Math.random() * 9000000000)}`
                          setProductSku(autoCode)
                        }}
                        className="text-[10px] text-[#9EDCFF] hover:underline"
                      >
                        Auto-generate
                      </button>
                    </div>
                    <div className="relative">
                      <input
                        type="text"
                        value={productSku}
                        onChange={(e) => setProductSku(e.target.value)}
                        placeholder="Auto-generated if empty"
                        className="w-full pl-3.5 pr-10 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white placeholder:text-slate-400 focus:outline-none focus:border-[#218DFF] focus:bg-white/15 transition-all font-mono"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (cameraActive) {
                            stopCameraScan()
                          } else {
                            startCameraScan()
                          }
                        }}
                        title="Scan with Camera"
                        className={`absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg border transition-all cursor-pointer ${
                          cameraActive
                            ? 'bg-[#218DFF] text-white border-white shadow-[0_0_10px_rgba(33,141,255,0.6)]'
                            : 'bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white border-white/20'
                        }`}
                      >
                        <Camera className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Optional Color & Style / Piece Variant (helps WhatsApp AI & stock matching) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-[11px] font-bold text-[#9EDCFF] uppercase tracking-wider mb-1.5">
                      Color <span className="text-slate-400 font-normal normal-case">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={productColor}
                      onChange={(e) => setProductColor(e.target.value)}
                      placeholder="e.g. Red, Black, Blue..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder-slate-400 text-xs sm:text-sm focus:border-[#218DFF] focus:bg-white/15 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-[#9EDCFF] uppercase tracking-wider mb-1.5">
                      Style / Size / Piece <span className="text-slate-400 font-normal normal-case">(optional)</span>
                    </label>
                    <input
                      type="text"
                      value={productStyle}
                      onChange={(e) => setProductStyle(e.target.value)}
                      placeholder="e.g. Medium, Size 42, 4G, 1kg..."
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-white placeholder-slate-400 text-xs sm:text-sm focus:border-[#218DFF] focus:bg-white/15 focus:outline-none"
                    />
                  </div>
                </div>

                {/* Live Real Scannable Barcode & QR Code Preview */}
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#9EDCFF] uppercase tracking-wider flex items-center gap-1.5">
                      <QrCode className="w-4 h-4 text-[#218DFF]" />
                      <span>Scannable Product Codes (Barcode &amp; QR)</span>
                    </span>
                    <span className="text-[10px] text-slate-400 font-medium">
                      Scan with any smartphone camera
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    {/* 1D Barcode Graphic */}
                    <div className="p-3 rounded-xl bg-white flex flex-col items-center justify-center shadow-inner min-h-[140px]">
                      <div className="w-full flex items-center justify-center">
                        {renderBarcodeSvg(activeBarcodePreview, 48)}
                      </div>
                      <span className="font-mono text-xs font-bold text-slate-800 tracking-[0.2em] mt-1.5 block">
                        {activeBarcodePreview}
                      </span>
                      <span className="text-[9px] text-slate-400 font-semibold uppercase tracking-wider">
                        1D Retail Barcode
                      </span>
                    </div>

                    {/* 2D Real Scannable QR Code */}
                    <ProductQrCode
                      product={{
                        title: title.trim() || 'New Product Item',
                        sku: activeBarcodePreview,
                        category: typeof productCategory === 'object' ? (productCategory?.name || 'General') : (productCategory || 'General'),
                        sellingPriceRWF: productSellingPrice || 0,
                        unitCostRWF: productPurchasePrice || 0,
                        quantity: productCurrentStock || 0,
                        unit: productUnit || 'piece'
                      }}
                      size={110}
                      showActions={false}
                      className="min-h-[140px]"
                    />
                  </div>
                </div>

                {/* Real Camera Scanner Viewport (Shows when camera button clicked) */}
                {cameraActive && (
                  <div className="p-3 rounded-2xl bg-black/60 border-2 border-[#218DFF]/60 space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-[#9EDCFF] flex items-center gap-1.5">
                        <Camera className="w-4 h-4 text-[#218DFF] animate-pulse" />
                        <span>Live Barcode Scanner Camera</span>
                      </span>
                      <button
                        type="button"
                        onClick={stopCameraScan}
                        className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="relative w-full h-44 rounded-xl overflow-hidden bg-black flex items-center justify-center border border-white/10">
                      <video
                        ref={videoRef}
                        playsInline
                        muted
                        className="w-full h-full object-cover"
                      />
                      {/* Aiming Reticle Overlay */}
                      <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                        <div className="w-48 h-24 border-2 border-[#218DFF] rounded-lg shadow-[0_0_15px_rgba(33,141,255,0.8)] relative">
                          <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-white -translate-x-1 -translate-y-1" />
                          <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-white translate-x-1 -translate-y-1" />
                          <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-white -translate-x-1 translate-y-1" />
                          <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-white translate-x-1 translate-y-1" />
                          <div className="w-full h-0.5 bg-rose-500 absolute top-1/2 -translate-y-1/2 shadow-[0_0_8px_#f43f5e] animate-pulse" />
                        </div>
                      </div>

                      {cameraError && (
                        <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center p-3 text-center space-y-2">
                          <VideoOff className="w-6 h-6 text-amber-400" />
                          <p className="text-[11px] text-slate-300">{cameraError}</p>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span>Point camera at any barcode or SKU</span>
                      <button
                        type="button"
                        onClick={() => handleSimulateScan(`600${Math.floor(1000000000 + Math.random() * 9000000000)}`)}
                        className="px-2.5 py-1 rounded-lg bg-[#218DFF]/25 border border-[#9EDCFF]/40 text-[#9EDCFF] hover:text-white font-bold cursor-pointer"
                      >
                        Capture Barcode
                      </button>
                    </div>
                  </div>
                )}

                {/* Row 2: Category & Unit */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-semibold text-slate-200">
                        Category
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowInlineCategoryInput(!showInlineCategoryInput)}
                        className="text-[11px] font-bold text-[#218DFF] hover:text-[#9EDCFF] cursor-pointer flex items-center gap-1 transition-colors"
                      >
                        <Plus className="w-3 h-3" />
                        <span>+ New Category</span>
                      </button>
                    </div>

                    {showInlineCategoryInput ? (
                      <div className="p-2.5 rounded-xl bg-[#0B215E]/60 border border-[#218DFF]/40 space-y-2 animate-in fade-in duration-150 shadow-inner">
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            autoFocus
                            value={inlineCategoryName}
                            onChange={(e) => setInlineCategoryName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleCreateInlineCategory(e);
                              } else if (e.key === "Escape") {
                                setShowInlineCategoryInput(false);
                              }
                            }}
                            placeholder="New category name (e.g. Beverages, Solar)..."
                            className="flex-1 px-3 py-1.5 rounded-lg bg-[#071644] border border-white/20 text-xs text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
                          />
                          <button
                            type="button"
                            onClick={handleCreateInlineCategory}
                            disabled={!inlineCategoryName.trim()}
                            className="px-2.5 py-1.5 rounded-lg bg-[#218DFF] hover:bg-[#1045CA] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer transition-colors shadow-sm"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowInlineCategoryInput(false)}
                            className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-400 hover:text-white cursor-pointer transition-colors"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <p className="text-[10px] text-slate-300">
                          Press Enter or click Save to instantly create and assign this category.
                        </p>
                      </div>
                    ) : (
                      <select
                        value={productCategory}
                        onChange={(e) => {
                          if (e.target.value === "__create_new__") {
                            setShowInlineCategoryInput(true);
                          } else {
                            setProductCategory(e.target.value);
                          }
                        }}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#071644] border border-white/20 text-xs sm:text-sm text-white focus:outline-none focus:border-[#218DFF] cursor-pointer"
                      >
                        {allCategoryNames.map((catName) => (
                          <option key={catName} value={catName}>
                            {catName}
                          </option>
                        ))}
                        <option value="__create_new__">+ Create New Category...</option>
                      </select>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-200">
                      Unit
                    </label>
                    <CustomSelect
                      value={productUnit}
                      onChange={setProductUnit}
                      options={[
                        { value: "piece", label: "piece (pc)" },
                        { value: "kg", label: "kilogram (kg)" },
                        { value: "gram", label: "gram (g)" },
                        { value: "liter", label: "liter (L)" },
                        { value: "box", label: "box" },
                        { value: "carton", label: "carton" },
                        { value: "bag", label: "bag / sack" },
                        { value: "meter", label: "meter (m)" },
                        { value: "square_meter", label: "square meter (m²)" },
                        { value: "roll", label: "roll" },
                        { value: "pair", label: "pair" },
                        { value: "bundle", label: "bundle" }
                      ]}
                    />
                  </div>
                </div>

                {/* Row 3: Purchase price & Selling price with Live Profit/Income Calculation & Words */}
                <div className="p-3.5 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    {/* Purchase Price Input */}
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-slate-200">
                        Purchase price (Cost)
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={productPurchasePrice === '' ? '' : formatWithCommas(productPurchasePrice)}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9]/g, '')
                            setProductPurchasePrice(raw === '' ? '' : Number(raw))
                          }}
                          placeholder="0"
                          className="w-full pl-3.5 pr-14 py-2 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white font-orbitron font-bold focus:outline-none focus:border-[#218DFF]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold pointer-events-none">
                          RWF
                        </span>
                      </div>
                      {/* Price in words */}
                      {Number(productPurchasePrice) > 0 && (
                        <p className="text-[10px] text-[#9EDCFF]/90 font-medium italic truncate pt-0.5">
                          {numberToWordsEnglish(productPurchasePrice)}
                        </p>
                      )}
                    </div>

                    {/* Selling Price Input */}
                    <div className="space-y-1">
                      <label className="block text-xs font-semibold text-slate-200">
                        Selling price
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={productSellingPrice === '' ? '' : formatWithCommas(productSellingPrice)}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9]/g, '')
                            setProductSellingPrice(raw === '' ? '' : Number(raw))
                          }}
                          placeholder="0"
                          className="w-full pl-3.5 pr-14 py-2 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white font-orbitron font-bold focus:outline-none focus:border-[#218DFF]"
                        />
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-bold pointer-events-none">
                          RWF
                        </span>
                      </div>
                      {/* Price in words */}
                      {Number(productSellingPrice) > 0 && (
                        <p className="text-[10px] text-[#9EDCFF]/90 font-medium italic truncate pt-0.5">
                          {numberToWordsEnglish(productSellingPrice)}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Dynamic Expected Income / Margin Calculation Banner */}
                  {(Number(productSellingPrice) > 0 || Number(productPurchasePrice) > 0) && (
                    <div className="pt-2 border-t border-white/10 flex items-center justify-between text-xs">
                      <div className="flex items-center gap-1.5 text-slate-300">
                        <TrendingUp className="w-3.5 h-3.5 text-[#218DFF]" />
                        <span>Expected Unit Profit:</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={`font-orbitron font-extrabold ${
                          (Number(productSellingPrice) - Number(productPurchasePrice)) >= 0
                            ? 'text-emerald-400'
                            : 'text-rose-400'
                        }`}>
                          {(Number(productSellingPrice) - Number(productPurchasePrice)) >= 0 ? '+' : ''}
                          {formatRWF(Math.max(0, Number(productSellingPrice) - Number(productPurchasePrice)))}
                        </span>
                        {Number(productSellingPrice) > 0 && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-[#218DFF]/20 border border-[#218DFF]/40 text-[#9EDCFF] font-bold">
                            {Math.round(((Number(productSellingPrice) - Number(productPurchasePrice)) / Number(productSellingPrice)) * 100)}% margin
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Row 4: Current stock & Low stock alert level */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-200">
                      Current stock
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={productCurrentStock}
                      onChange={(e) => setProductCurrentStock(e.target.value)}
                      placeholder="0"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white font-orbitron font-bold focus:outline-none focus:border-[#218DFF]"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-slate-200">
                      Low stock alert level
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={productLowStockAlert}
                      onChange={(e) => setProductLowStockAlert(e.target.value)}
                      placeholder="5"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white font-orbitron font-bold focus:outline-none focus:border-[#218DFF]"
                    />
                  </div>
                </div>

                {/* Checkbox: Approximate quantity (bulk items) */}
                <label className="flex items-center gap-2.5 cursor-pointer select-none pt-1">
                  <input
                    type="checkbox"
                    checked={productIsApproximateQty}
                    onChange={(e) => setProductIsApproximateQty(e.target.checked)}
                    className="w-4 h-4 rounded border-white/30 text-[#218DFF] focus:ring-0 focus:outline-none bg-white/10 cursor-pointer"
                  />
                  <span className="text-xs text-slate-200 font-medium">
                    This item has approximate quantity (e.g., bulk items)
                  </span>
                </label>

                {/* Approximate stock thresholds setting (Shown when checkbox is checked) */}
                {productIsApproximateQty && (
                  <div className="p-3.5 rounded-2xl bg-white/5 border border-[#218DFF]/30 space-y-2.5 animate-in fade-in zoom-in-95 duration-150">
                    <div className="text-xs font-bold text-[#9EDCFF] flex items-center gap-1.5">
                      <Percent className="w-3.5 h-3.5 text-[#218DFF]" />
                      <span>Approximate stock thresholds (for badges)</span>
                    </div>
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-rose-300">
                          Low (&lt;)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={productThresholdLow}
                          onChange={(e) => setProductThresholdLow(e.target.value)}
                          placeholder="5"
                          className="w-full px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white focus:outline-none focus:border-[#218DFF]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-amber-300">
                          Medium (&lt;)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={productThresholdMed}
                          onChange={(e) => setProductThresholdMed(e.target.value)}
                          placeholder="20"
                          className="w-full px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white focus:outline-none focus:border-[#218DFF]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-emerald-300">
                          High (&gt;)
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={productThresholdHigh}
                          onChange={(e) => setProductThresholdHigh(e.target.value)}
                          placeholder="50"
                          className="w-full px-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-bold text-white focus:outline-none focus:border-[#218DFF]"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Advanced Retail / Pharmacy / Electronics Options (Wholesale, Batch/Expiry, Serial/IMEI, Variants) */}
                <div className="rounded-2xl bg-white/[0.04] border border-white/10 p-3.5 space-y-3">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedRetail((prev) => !prev)}
                    className="w-full flex items-center justify-between text-left text-xs font-bold text-[#9EDCFF] cursor-pointer"
                  >
                    <span>Wholesale Price, Expiry Date, IMEI / Serial &amp; Variants (Optional)</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/10 text-white">
                      {showAdvancedRetail ? "Hide" : "Configure"}
                    </span>
                  </button>

                  {showAdvancedRetail && (
                    <div className="space-y-3 pt-2 border-t border-white/10 text-xs">
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-300 mb-1">Wholesale Price (RWF)</label>
                          <input
                            type="text"
                            inputMode="numeric"
                            value={wholesalePrice}
                            onChange={(e) => setWholesalePrice(formatWithCommas(e.target.value))}
                            placeholder="e.g. 18,000"
                            className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/15 text-white text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-300 mb-1">Min Qty for Wholesale</label>
                          <input
                            type="number"
                            min="1"
                            value={wholesaleMinQty}
                            onChange={(e) => setWholesaleMinQty(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/15 text-white text-xs"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-slate-300 mb-1">Batch Number (Pharmacy/Food)</label>
                          <input
                            type="text"
                            value={batchNumber}
                            onChange={(e) => setBatchNumber(e.target.value)}
                            placeholder="e.g. BATCH-2026A"
                            className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/15 text-white text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-slate-300 mb-1">Expiry Date (30d Alert)</label>
                          <input
                            type="date"
                            value={expiryDate}
                            onChange={(e) => setExpiryDate(e.target.value)}
                            className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/15 text-white text-xs"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">
                          Product Variants (Comma-separated, e.g. Size M, Size L, Black)
                        </label>
                        <input
                          type="text"
                          value={variantsText}
                          onChange={(e) => setVariantsText(e.target.value)}
                          placeholder="e.g. Black 128GB, Blue 256GB"
                          className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/15 text-white text-xs"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="inline-flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={trackSerialNumbers}
                            onChange={(e) => setTrackSerialNumbers(e.target.checked)}
                          />
                          Track Serial Numbers / IMEI (Electronics &amp; Appliances)
                        </label>
                        {trackSerialNumbers && (
                          <textarea
                            rows={2}
                            value={serialNumbersText}
                            onChange={(e) => setSerialNumbersText(e.target.value)}
                            placeholder="Enter IMEI / Serial numbers separated by commas or new lines"
                            className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/15 text-white text-xs font-mono"
                          />
                        )}
                      </div>
                    </div>
                  )}
                </div>

                </div>

                {/* Action Buttons - Brand Sapphire Blue Button */}
                <div className="flex items-center justify-end gap-3 p-4 sm:p-5 border-t border-white/15 shrink-0 bg-[#040C26]/90">
                  <button
                    type="button"
                    onClick={() => {
                      stopCameraScan()
                      onClose()
                    }}
                    className="px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 text-xs text-slate-300 font-semibold transition-colors cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="btn-sapphire-clean px-6 py-2.5 text-xs font-bold cursor-pointer inline-flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isSubmitting && <Loader2 className="w-4 h-4 animate-spin text-[#9EDCFF]" />}
                    <span>
                      {isSubmitting
                        ? editRow
                          ? 'Saving Changes...'
                          : 'Creating Product...'
                        : editRow
                        ? 'Save Changes'
                        : 'Create product'}
                    </span>
                  </button>
                </div>
              </form>
            </div>
    </div>
  );
}
