// src/InvoiceGenerator.jsx
import React, { useMemo, useRef, useState, useEffect } from "react";
import { Download, Plus, Trash2, Printer, FileSignature, Upload, RefreshCw, History } from "lucide-react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import QRCode from "qrcode.react";

/* ========== Helpers ========== */
const emptyItem = () => ({ description: "", quantity: 1, unitPrice: 0, taxPct: 0 });

const toDateTimeLocalString = (d = new Date()) => {
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatHumanDate = (dateStr) => {
  if (!dateStr) return "—";
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
};

const formatMoney = (value, currency = "USD") => {
  const n = Number(value) || 0;
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${n.toFixed(2)}`;
  }
};

const numberToWordsEn = (numIn) => {
  let num = Math.round(Number(numIn) || 0);
  const a = ["","one","two","three","four","five","six","seven","eight","nine","ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
  const b = ["","","twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
  const g = ["","thousand","million","billion","trillion"];
  if (num === 0) return "zero";
  let words = "", grp = 0;
  while (num > 0) {
    let chunk = num % 1000;
    if (chunk) {
      let cw = "";
      let h = Math.floor(chunk/100), r = chunk%100;
      if (h) cw += a[h] + " hundred" + (r ? " " : "");
      if (r < 20) cw += a[r];
      else cw += b[Math.floor(r/10)] + (r%10 ? " " + a[r%10] : "");
      words = cw + (g[grp] ? " " + g[grp] : "") + (words ? " " + words : "");
    }
    num = Math.floor(num/1000); grp++;
  }
  return words.trim();
};

/* ========== Component ========== */
export default function InvoiceGenerator() {
  /* Parties */
  const [seller, setSeller] = useState({ name: "Sellslab", email: "hello@sellslab.io", phone: "+880-1XXXXXXXXX", address: "Dhaka, Bangladesh" });
  const [buyer, setBuyer] = useState({ name: "Client Co.", email: "client@example.com", phone: "", address: "" });

  /* Meta */
  const [meta, setMeta] = useState({
    invoiceNo: localStorage.getItem("invoiceNo") || "INV-1001",
    issueDate: toDateTimeLocalString(),
    dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
    poNumber: "",
    currency: "USD",
    billToWho: "",
    notes: "Thank you for your business!",
    terms: "Payment due within 7 days via bank transfer or card.",
  });

  /* Items & totals */
  const [items, setItems] = useState(() =>
    JSON.parse(localStorage.getItem("items") || "null") || [
      { description: "Google Ads Setup & Tracking", quantity: 1, unitPrice: 300, taxPct: 0 },
      { description: "Monthly Optimization (Retainer)", quantity: 1, unitPrice: 200, taxPct: 0 },
    ]
  );
  const [discountPct, setDiscountPct] = useState(Number(localStorage.getItem("discountPct")) || 0);
  const [shipping, setShipping] = useState(Number(localStorage.getItem("shipping")) || 0);
  const [rounding, setRounding] = useState(Number(localStorage.getItem("rounding")) || 0);

  /* Logo */
  const [logoDataUrl, setLogoDataUrl] = useState(localStorage.getItem("logo") || null);

  /* Optional sections */
  const [showNotes, setShowNotes] = useState(localStorage.getItem("showNotes") !== "false");
  const [showTerms, setShowTerms] = useState(localStorage.getItem("showTerms") !== "false");
  const [showSignature, setShowSignature] = useState(localStorage.getItem("showSignature") !== "false");
  const [showQR, setShowQR] = useState(localStorage.getItem("showQR") !== "false");
  const [enableDiscount, setEnableDiscount] = useState(localStorage.getItem("enableDiscount") !== "false");

  /* Payment (PayPal / Stripe) */
  const [paymentMethod, setPaymentMethod] = useState(localStorage.getItem("paymentMethod") || "PayPal");
  const [paymentDetails, setPaymentDetails] = useState(() =>
    JSON.parse(localStorage.getItem("paymentDetails") || "null") || {
      paypal: { link: "https://www.paypal.com/paypalme/yourid" },
      stripe: { link: "https://buy.stripe.com/test_XXXXXXXXXXXX" },
    }
  );

  /* History */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState(() => JSON.parse(localStorage.getItem("invoiceHistory") || "[]"));

  const invoiceRef = useRef(null);

  /* Persist */
  useEffect(() => localStorage.setItem("invoiceNo", meta.invoiceNo), [meta.invoiceNo]);
  useEffect(() => localStorage.setItem("items", JSON.stringify(items)), [items]);
  useEffect(() => localStorage.setItem("discountPct", String(discountPct)), [discountPct]);
  useEffect(() => localStorage.setItem("shipping", String(shipping)), [shipping]);
  useEffect(() => localStorage.setItem("rounding", String(rounding)), [rounding]);
  useEffect(() => { if (logoDataUrl) localStorage.setItem("logo", logoDataUrl); }, [logoDataUrl]);
  useEffect(() => localStorage.setItem("showNotes", String(showNotes)), [showNotes]);
  useEffect(() => localStorage.setItem("showTerms", String(showTerms)), [showTerms]);
  useEffect(() => localStorage.setItem("showSignature", String(showSignature)), [showSignature]);
  useEffect(() => localStorage.setItem("showQR", String(showQR)), [showQR]);
  useEffect(() => {
    localStorage.setItem("paymentMethod", paymentMethod);
    localStorage.setItem("paymentDetails", JSON.stringify(paymentDetails));
  }, [paymentMethod, paymentDetails]);

  /* Calc */
  const calc = useMemo(() => {
    const rows = items.map((it) => {
      const qty = Math.max(0, Math.round(Number(it.quantity) || 0));
      const price = Math.max(0, Math.round(Number(it.unitPrice) || 0));
      const taxPct = Number(it.taxPct) || 0;
      const line = qty * price;
      const tax = line * (taxPct / 100);
      const total = line + tax;
      return { ...it, quantity: qty, unitPrice: price, line, tax, total };
    });
    const subtotal = rows.reduce((s, r) => s + r.line, 0);
    const taxTotal = rows.reduce((s, r) => s + r.tax, 0);
    const discount = enableDiscount ? subtotal * (Number(discountPct) / 100) : 0;
    const grand = subtotal - discount + taxTotal + Number(shipping || 0) + Number(rounding || 0);
    return { rows, subtotal, taxTotal, discount, grand };
  }, [items, discountPct, shipping, rounding, enableDiscount]);

  /* Item ops */
  const addItem = () => setItems((x) => [...x, emptyItem()]);
  const removeItem = (idx) => setItems((x) => x.filter((_, i) => i !== idx));
  const updateItem = (idx, key, value) => setItems((x) => x.map((it, i) => (i === idx ? { ...it, [key]: value } : it)));

  /* Logo upload */
  const handleLogoUpload = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fr = new FileReader();
    fr.onload = (ev) => setLogoDataUrl(ev.target?.result);
    fr.readAsDataURL(f);
  };

  /* Reset + auto-increment invoice no */
  const resetForm = () => {
    const prev = meta.invoiceNo;
    const n = parseInt(prev.split("-")[1] || "1000", 10);
    const next = isNaN(n) ? 1001 : n + 1;
    setSeller({ name: "Sellslab", email: "hello@sellslab.io", phone: "+880-1XXXXXXXXX", address: "Dhaka, Bangladesh" });
    setBuyer({ name: "Client Co.", email: "client@example.com", phone: "", address: "" });
    setMeta((m) => ({
      ...m,
      invoiceNo: `INV-${next}`,
      issueDate: toDateTimeLocalString(),
      dueDate: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10),
      poNumber: "",
      billToWho: "",
    }));
    setItems([
      { description: "Google Ads Setup & Tracking", quantity: 1, unitPrice: 300, taxPct: 0 },
      { description: "Monthly Optimization (Retainer)", quantity: 1, unitPrice: 200, taxPct: 0 },
    ]);
    setDiscountPct(0);
    setShipping(0);
    setRounding(0);
    setLogoDataUrl(null);
  };

  /* History save on PDF */
  const pushHistory = () => {
    const entry = { invoiceNo: meta.invoiceNo, date: new Date().toISOString(), buyer: buyer.name || "", total: calc.grand, currency: meta.currency };
    const list = [entry, ...history].slice(0, 200);
    setHistory(list);
    localStorage.setItem("invoiceHistory", JSON.stringify(list));
  };

  /* PDF fit-to-page */
  const downloadPDF = async () => {
    const node = invoiceRef.current;
    if (!node) return;
    const canvas = await html2canvas(node, { scale: 2, backgroundColor: "#ffffff", useCORS: true });
    const img = canvas.toDataURL("image/png");
    const pdf = new jsPDF({ unit: "pt", format: "a4" });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const ratio = Math.min((pageW - 40) / canvas.width, (pageH - 40) / canvas.height);
    const w = canvas.width * ratio, h = canvas.height * ratio;
    const x = (pageW - w) / 2, y = (pageH - h) / 2;
    pdf.addImage(img, "PNG", x, y, w, h);
    pdf.save(`${meta.invoiceNo || "invoice"}.pdf`);
    pushHistory();
  };

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="sticky top-0 z-10 bg-white/80 backdrop-blur border-b">
        <div className="max-w-6xl mx-auto px-4 py-3 flex flex-wrap items-center gap-3 justify-between">
          <h1 className="text-xl md:text-2xl font-bold tracking-tight">Invoice Generator</h1>
          <div className="flex gap-2">
            <button onClick={() => setHistoryOpen((s) => !s)} className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border hover:bg-gray-50 shadow-sm text-sm">
              <History className="w-4 h-4" /> History
            </button>
            <button onClick={resetForm} className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border hover:bg-gray-50 shadow-sm text-sm">
              <RefreshCw className="w-4 h-4" /> Reset
            </button>
            <button onClick={window.print} className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border hover:bg-gray-50 shadow-sm text-sm">
              <Printer className="w-4 h-4" /> Print
            </button>
            <button onClick={downloadPDF} className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-black text-white hover:opacity-90 shadow-sm text-sm">
              <Download className="w-4 h-4" /> Download PDF
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 grid md:grid-cols-5 gap-6">
        {/* Controls */}
        <section className="md:col-span-2 space-y-6">
          <div className="bg-white rounded-2xl shadow p-4">
            <h2 className="font-semibold mb-3">Settings</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2 grid grid-cols-2 gap-2">
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={enableDiscount} onChange={(e) => setEnableDiscount(e.target.checked)} />
                  Discount
                </label>
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={showNotes} onChange={(e) => setShowNotes(e.target.checked)} />
                  Notes
                </label>
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={showTerms} onChange={(e) => setShowTerms(e.target.checked)} />
                  Terms
                </label>
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={showSignature} onChange={(e) => setShowSignature(e.target.checked)} />
                  Signature
                </label>
                <label className="inline-flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={showQR} onChange={(e) => setShowQR(e.target.checked)} />
                  Payment QR
                </label>
              </div>

              {enableDiscount && (
                <label className="text-sm text-gray-600 col-span-1">
                  Discount (%)
                  <input type="number" className="mt-1 w-full rounded-xl border px-3 py-2" value={discountPct} onChange={(e) => setDiscountPct(Number(e.target.value))} min={0} max={100} step="1" />
                </label>
              )}
              <label className="text-sm text-gray-600 col-span-1">
                Shipping
                <input type="number" className="mt-1 w-full rounded-xl border px-3 py-2" value={shipping} onChange={(e) => setShipping(Number(e.target.value))} step="1" />
              </label>
              <label className="text-sm text-gray-600 col-span-1">
                Rounding (+/-)
                <input type="number" className="mt-1 w-full rounded-xl border px-3 py-2" value={rounding} onChange={(e) => setRounding(Number(e.target.value))} step="1" />
              </label>

              <label className="text-sm text-gray-600 col-span-1">
                Payment Method
                <select className="mt-1 w-full rounded-xl border px-3 py-2" value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)}>
                  <option value="PayPal">PayPal</option>
                  <option value="Stripe">Stripe</option>
                </select>
              </label>
              {paymentMethod === "PayPal" ? (
                <label className="text-sm text-gray-600 col-span-1">
                  PayPal Link
                  <input className="mt-1 w-full rounded-xl border px-3 py-2" value={paymentDetails.paypal.link} onChange={(e) => setPaymentDetails({ ...paymentDetails, paypal: { ...paymentDetails.paypal, link: e.target.value } })} placeholder="https://www.paypal.com/paypalme/yourid" />
                </label>
              ) : (
                <label className="text-sm text-gray-600 col-span-1">
                  Stripe Payment Link
                  <input className="mt-1 w-full rounded-xl border px-3 py-2" value={paymentDetails.stripe.link} onChange={(e) => setPaymentDetails({ ...paymentDetails, stripe: { ...paymentDetails.stripe, link: e.target.value } })} placeholder="https://buy.stripe.com/..." />
                </label>
              )}

              {/* Logo */}
              <div className="col-span-2">
                <label className="text-sm text-gray-600">Upload Logo</label>
                <div className="mt-1 flex items-center gap-3">
                  <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" id="logoUpload" />
                  <label htmlFor="logoUpload" className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border hover:bg-gray-50 shadow-sm text-sm cursor-pointer">
                    <Upload className="w-4 h-4" /> Choose Image
                  </label>
                  {logoDataUrl && <img src={logoDataUrl} alt="logo" className="h-10 object-contain" />}
                </div>
              </div>
            </div>
          </div>

          {/* Seller / Buyer */}
          <div className="bg-white rounded-2xl shadow p-4 space-y-3">
            <h2 className="font-semibold">Seller (From)</h2>
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Company / Name" value={seller.name} onChange={(e) => setSeller({ ...seller, name: e.target.value })} />
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Email" value={seller.email} onChange={(e) => setSeller({ ...seller, email: e.target.value })} />
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Phone" value={seller.phone} onChange={(e) => setSeller({ ...seller, phone: e.target.value })} />
            <textarea className="w-full rounded-xl border px-3 py-2" placeholder="Address" value={seller.address} onChange={(e) => setSeller({ ...seller, address: e.target.value })} />
          </div>

          <div className="bg-white rounded-2xl shadow p-4 space-y-3">
            <h2 className="font-semibold">Buyer (Bill To)</h2>
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Company / Name" value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} />
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Email" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} />
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Phone" value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} />
            <textarea className="w-full rounded-xl border px-3 py-2" placeholder="Address" value={buyer.address} onChange={(e) => setBuyer({ ...buyer, address: e.target.value })} />
          </div>

          <div className="bg-white rounded-2xl shadow p-4 space-y-3">
            <h2 className="font-semibold">Invoice Meta</h2>
            <div className="grid grid-cols-2 gap-3">
              <input className="rounded-xl border px-3 py-2" placeholder="Invoice No" value={meta.invoiceNo} onChange={(e) => setMeta({ ...meta, invoiceNo: e.target.value })} />
              <input className="rounded-xl border px-3 py-2" placeholder="PO Number" value={meta.poNumber} onChange={(e) => setMeta({ ...meta, poNumber: e.target.value })} />
              <label className="text-sm text-gray-600">
                Issue Date
                <input type="datetime-local" className="mt-1 w-full rounded-xl border px-3 py-2" value={meta.issueDate} onChange={(e) => setMeta({ ...meta, issueDate: e.target.value })} />
              </label>
              <label className="text-sm text-gray-600">
                Due Date
                <input type="date" className="mt-1 w-full rounded-xl border px-3 py-2" value={meta.dueDate} onChange={(e) => setMeta({ ...meta, dueDate: e.target.value })} />
              </label>
            </div>
            {/* Bill To Who */}
            <input className="w-full rounded-xl border px-3 py-2" placeholder="Bill To Who (e.g., Accounts Dept / Attn: John)" value={meta.billToWho} onChange={(e) => setMeta({ ...meta, billToWho: e.target.value })} />
          </div>
        </section>

        {/* Preview */}
        <section className="md:col-span-3">
          <div ref={invoiceRef} className="bg-white rounded-2xl shadow p-6 md:p-8 print:p-0 print:shadow-none print:rounded-none">
            {/* Top */}
            <div className="flex items-start justify-between gap-6">
              <div className="flex items-center gap-4">
                {logoDataUrl ? (
                  <img src={logoDataUrl} alt="Logo" className="w-16 h-16 object-contain" />
                ) : (
                  <div className="w-16 h-16 rounded-2xl bg-gray-100 grid place-items-center text-gray-400">LOGO</div>
                )}
                <div>
                  <h2 className="text-2xl font-bold">{seller.name || "Company"}</h2>
                  <p className="text-sm text-gray-600">{seller.email}</p>
                  <p className="text-sm text-gray-600">{seller.phone}</p>
                  <p className="text-sm text-gray-600 whitespace-pre-line">{seller.address}</p>
                </div>
              </div>
              <div className="text-right">
                <h3 className="text-3xl font-extrabold tracking-tight">INVOICE</h3>
                <p className="text-sm text-gray-600">No: {meta.invoiceNo || "—"}</p>
                <p className="text-sm text-gray-600">PO: {meta.poNumber || "—"}</p>
                <p className="text-sm text-gray-600">Issue: {formatHumanDate(meta.issueDate)}</p>
                <p className="text-sm text-gray-600">Due: {formatHumanDate(meta.dueDate)}</p>
                {meta.billToWho && <p className="text-sm text-gray-700 mt-2"><span className="font-semibold">Bill To Who:</span> {meta.billToWho}</p>}
              </div>
            </div>

            {/* Items */}
            <div className="mt-6">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-gray-50 text-left">
                      <th className="p-3 rounded-l-xl">Description</th>
                      <th className="p-3 w-28">Qty</th>
                      <th className="p-3 w-36">Unit Price</th>
                      <th className="p-3 w-24">Tax %</th>
                      <th className="p-3 w-32 text-right rounded-r-xl">Line Total</th>
                      <th className="p-3 w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {calc.rows.map((row, idx) => (
                      <tr key={idx} className="border-b last:border-none align-top">
                        <td className="p-2">
                          <textarea className="w-full px-3 py-2 rounded-xl border min-h-[64px]" value={row.description} onChange={(e) => updateItem(idx, "description", e.target.value)} placeholder="Service or item description" />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            step="1"
                            className="w-20 px-2 py-2 rounded-xl border text-right"
                            value={row.quantity}
                            onChange={(e) => updateItem(idx, "quantity", Number(e.target.value))}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            step="1"
                            className="w-28 px-2 py-2 rounded-xl border text-right"
                            value={row.unitPrice}
                            onChange={(e) => updateItem(idx, "unitPrice", Number(e.target.value))}
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="number"
                            min={0}
                            max={100}
                            step="0.01"
                            className="w-20 px-3 py-2 rounded-xl border text-right"
                            value={row.taxPct}
                            onChange={(e) => updateItem(idx, "taxPct", Number(e.target.value))}
                          />
                        </td>
                        <td className="p-2 text-right font-medium">{formatMoney(row.total, meta.currency)}</td>
                        <td className="p-2 text-right">
                          <button onClick={() => removeItem(idx)} className="p-2 rounded-xl hover:bg-red-50 text-red-600" title="Remove">
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button onClick={addItem} className="mt-3 inline-flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border hover:bg-gray-50 shadow-sm text-sm">
                <Plus className="w-4 h-4" /> Add Item
              </button>
            </div>

            {/* Totals & Optional sections */}
            <div className="mt-6 grid md:grid-cols-2 gap-6 items-start">
              <div className="space-y-3">
                {showNotes && (
                  <div>
                    <h4 className="font-semibold flex items-center gap-2"><FileSignature className="w-4 h-4" /> Notes</h4>
                    <p className="text-sm text-gray-700 whitespace-pre-line min-h-[3rem] bg-gray-50 rounded-xl p-3">{meta.notes}</p>
                  </div>
                )}
                {showTerms && (
                  <div>
                    <h4 className="font-semibold">Terms</h4>
                    <p className="text-sm text-gray-700 whitespace-pre-line bg-gray-50 rounded-xl p-3">{meta.terms}</p>
                  </div>
                )}
                {showSignature && (
                  <div>
                    <h4 className="font-semibold">Signature / Stamp</h4>
                    <div className="h-16 border border-dashed rounded-xl flex items-center justify-center text-gray-400">Sign / Stamp Here</div>
                  </div>
                )}
                {showQR && (
                  <div>
                    <h4 className="font-semibold">Payment</h4>
                    <div className="flex items-center gap-3">
                      <QRCode
                        value={paymentMethod === "PayPal" ? (paymentDetails.paypal.link || "https://paypal.com") : (paymentDetails.stripe.link || "https://stripe.com")}
                        size={96}
                      />
                      <div className="text-xs text-gray-600 break-all max-w-[240px]">
                        <div className="font-medium">{paymentMethod}</div>
                        {paymentMethod === "PayPal" ? paymentDetails.paypal.link : paymentDetails.stripe.link}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <div className="bg-gray-50 rounded-2xl p-4">
                  <div className="flex justify-between py-1"><span>Subtotal</span><span>{formatMoney(calc.subtotal, meta.currency)}</span></div>
                  {enableDiscount && <div className="flex justify-between py-1"><span>Discount ({discountPct || 0}%)</span><span>- {formatMoney(calc.discount, meta.currency)}</span></div>}
                  <div className="flex justify-between py-1"><span>Tax</span><span>{formatMoney(calc.taxTotal, meta.currency)}</span></div>
                  <div className="flex justify-between py-1"><span>Shipping</span><span>{formatMoney(Number(shipping || 0), meta.currency)}</span></div>
                  <div className="flex justify-between py-1 border-t mt-2 pt-2 font-semibold text-lg"><span>Total</span><span>{formatMoney(calc.grand, meta.currency)}</span></div>
                  <p className="text-xs text-gray-600 mt-2 italic">{`${numberToWordsEn(calc.grand)} only`}</p>
                </div>
              </div>
            </div>

            <div className="mt-6 text-center text-xs text-gray-500">This invoice was generated with the Invoice Generator web app.</div>
          </div>
        </section>
      </main>

      {/* History Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 bg-black/30 z-20" onClick={() => setHistoryOpen(false)}>
          <div className="absolute right-0 top-0 h-full w-full max-w-md bg-white shadow-xl p-4 overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-lg font-semibold flex items-center gap-2"><History className="w-4 h-4" /> History</h3>
              <button className="text-sm underline" onClick={() => { setHistory([]); localStorage.removeItem("invoiceHistory"); }}>Clear</button>
            </div>
            {Object.entries(history.reduce((acc, h) => {
              const d = new Date(h.date);
              const key = d.toLocaleString("en-US", { month: "long", year: "numeric" });
              (acc[key] = acc[key] || []).push(h);
              return acc;
            }, {})).map(([month, list]) => (
              <div key={month} className="mb-4">
                <h4 className="font-medium mb-2">{month}</h4>
                <div className="divide-y border rounded-xl">
                  {list.map((h, i) => (
                    <div key={i} className="p-3 flex items-center justify-between">
                      <div>
                        <div className="font-medium">{h.invoiceNo}</div>
                        <div className="text-xs text-gray-500">{new Date(h.date).toLocaleString()}</div>
                        {h.buyer && <div className="text-xs text-gray-600">Buyer: {h.buyer}</div>}
                      </div>
                      <div className="text-sm font-medium">{formatMoney(h.total, h.currency)}</div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <style>{`@media print { header, section:first-child { display: none !important; } main { padding: 0 !important; } body { background: #fff !important; } }`}</style>
    </div>
  );
}