import React, { useState, useEffect } from 'react';
import {
  ListPlus,
  ArrowLeft,
  Save,
  CheckCircle2,
  AlertTriangle,
  Globe,
  Calendar,
  IndianRupee,
  Building2,
  FileText,
  Clock,
  Eye,
  Send,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import dividendService from '../../services/dividendService';

export default function AdminAddDividendPage({ isEditMode = false, editId = null }) {
  const navigate = useNavigate();
  const { id: routeId } = useParams();
  const dividendId = editId || routeId;
  const isEditing = Boolean(isEditMode || dividendId);

  const [formData, setFormData] = useState({
    companyName: '',
    stockSymbol: '',
    exchange: 'NSE',
    dividendPerShare: '',
    currentPrice: '',
    dividendType: 'Interim',
    announcementDate: '',
    exDividendDate: '',
    recordDate: '',
    paymentDate: '',
    financialYear: `FY ${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`,
    sourceName: 'NSE/BSE Corporate Filings',
    sourceUrl: '',
    remarks: '',
    publicationStatus: 'Draft',
  });

  const [loading, setLoading] = useState(false);
  const [fetchingRecord, setFetchingRecord] = useState(isEditing);
  const [error, setError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [successMessage, setSuccessMessage] = useState(null);

  // If in edit mode, fetch existing record
  useEffect(() => {
    if (isEditing && dividendId) {
      const fetchRecord = async () => {
        setFetchingRecord(true);
        setError(null);
        try {
          const res = await dividendService.getAdminDividendById(dividendId);
          if (res?.success && res.data) {
            const d = res.data;
            setFormData({
              companyName: d.companyName || '',
              stockSymbol: d.stockSymbol || '',
              exchange: d.exchange || 'NSE',
              dividendPerShare: d.dividendPerShare ?? '',
              currentPrice: d.currentPrice ?? '',
              dividendType: d.dividendType || 'Interim',
              announcementDate: d.announcementDate ? d.announcementDate.split('T')[0] : '',
              exDividendDate: d.exDividendDate ? d.exDividendDate.split('T')[0] : '',
              recordDate: d.recordDate ? d.recordDate.split('T')[0] : '',
              paymentDate: d.paymentDate ? d.paymentDate.split('T')[0] : '',
              financialYear: d.financialYear || '',
              sourceName: d.dataSource || d.sourceName || 'NSE/BSE Corporate Filings',
              sourceUrl: d.sourceUrl || '',
              remarks: d.remarks || d.notes || '',
              publicationStatus: d.publicationStatus || 'Draft',
            });
          }
        } catch (err) {
          setError(err.message || 'Failed to load dividend record for editing.');
        } finally {
          setFetchingRecord(false);
        }
      };
      fetchRecord();
    }
  }, [isEditing, dividendId]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: name === 'stockSymbol' ? value.toUpperCase() : value,
    }));
    // Clear specific field error on edit
    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({ ...prev, [name]: null }));
    }
  };

  const validate = () => {
    const errors = {};

    if (!formData.companyName.trim()) {
      errors.companyName = 'Company name is required';
    }
    if (!formData.stockSymbol.trim()) {
      errors.stockSymbol = 'Stock symbol is required (e.g. TCS, INFY)';
    }
    if (!['NSE', 'BSE'].includes(formData.exchange)) {
      errors.exchange = 'Exchange must be NSE or BSE';
    }
    const dps = Number(formData.dividendPerShare);
    if (!formData.dividendPerShare || isNaN(dps) || dps <= 0) {
      errors.dividendPerShare = 'Dividend per share must be greater than 0';
    }
    if (!['Interim', 'Final', 'Special'].includes(formData.dividendType)) {
      errors.dividendType = 'Please select a valid dividend type';
    }
    if (!formData.announcementDate) {
      errors.announcementDate = 'Announcement date is required';
    }
    if (!formData.exDividendDate) {
      errors.exDividendDate = 'Ex-dividend date is required';
    }
    if (!formData.recordDate) {
      errors.recordDate = 'Record date is required';
    }
    if (!formData.financialYear.trim()) {
      errors.financialYear = 'Financial year is required (e.g. FY 2024-25)';
    }

    // Date sequence checks
    if (formData.announcementDate && formData.exDividendDate) {
      if (new Date(formData.announcementDate) > new Date(formData.exDividendDate)) {
        errors.announcementDate = 'Announcement date cannot be after ex-dividend date';
      }
    }
    if (formData.exDividendDate && formData.recordDate) {
      if (new Date(formData.exDividendDate) > new Date(formData.recordDate)) {
        errors.recordDate = 'Record date cannot be before ex-dividend date';
      }
    }
    if (formData.recordDate && formData.paymentDate) {
      if (new Date(formData.recordDate) > new Date(formData.paymentDate)) {
        errors.paymentDate = 'Payment date cannot be before record date';
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e, forcedStatus = null) => {
    if (e) e.preventDefault();
    setError(null);
    setSuccessMessage(null);

    if (!validate()) {
      setError('Please resolve validation errors highlighted below before saving.');
      return;
    }

    setLoading(true);
    try {
      const wantPublish = (forcedStatus || formData.publicationStatus) === 'Published';
      const payload = {
        ...formData,
        dividendPerShare: Number(formData.dividendPerShare),
        currentPrice: formData.currentPrice ? Number(formData.currentPrice) : 0,
        publicationStatus: 'Draft',
        paymentDate: formData.paymentDate || undefined,
      };

      let res;
      let targetId = dividendId;

      if (isEditing) {
        res = await dividendService.updateDividend(dividendId, payload);
        targetId = dividendId;
      } else {
        res = await dividendService.createDividend(payload);
        targetId = res?.data?._id;
      }

      // If publication was requested, invoke the dedicated publish endpoint
      if (wantPublish && targetId) {
        await dividendService.publishDividend(targetId);
      }

      if (res?.success) {
        const actionLabel = isEditing ? 'updated' : 'created';
        const pubLabel = wantPublish
          ? 'and is now live on the public tracker!'
          : 'and saved safely as a private Draft.';
        setSuccessMessage(`Dividend record successfully ${actionLabel} ${pubLabel}`);

        if (!isEditing) {
          // Reset form on new creation
          setFormData({
            companyName: '',
            stockSymbol: '',
            exchange: 'NSE',
            dividendPerShare: '',
            currentPrice: '',
            dividendType: 'Interim',
            announcementDate: '',
            exDividendDate: '',
            recordDate: '',
            paymentDate: '',
            financialYear: `FY ${new Date().getFullYear()}-${String(new Date().getFullYear() + 1).slice(-2)}`,
            sourceName: 'NSE/BSE Corporate Filings',
            sourceUrl: '',
            remarks: '',
            publicationStatus: 'Draft',
          });
        }
      }
    } catch (err) {
      console.error('[AdminAddDividend] Submit error:', err);
      setError(err.message || 'Failed to save dividend record. Please check server logs.');
    } finally {
      setLoading(false);
    }
  };

  if (fetchingRecord) {
    return (
      <div className="p-12 text-center">
        <div className="w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
        <p className="text-xs text-slate-400">Loading dividend filing details...</p>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Top Breadcrumb & Heading */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <Link
            to="/admin/dividends"
            className="inline-flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-medium hover:underline mb-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Dividend Announcements List
          </Link>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <ListPlus className="w-6 h-6 text-emerald-500" />
            <span>{isEditing ? 'Edit Dividend Announcement' : 'Add Corporate Dividend Announcement'}</span>
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            {isEditing
              ? `Update filing details for ${formData.companyName || formData.stockSymbol || 'corporate action'}.`
              : 'Record new corporate action filings with complete validation. Defaults to Draft to prevent premature exposure.'}
          </p>
        </div>
      </div>

      {/* Notifications */}
      {error && (
        <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0 text-rose-600" />
          <div>
            <strong className="font-semibold block mb-0.5">Filing Error</strong>
            <span>{error}</span>
          </div>
        </div>
      )}

      {successMessage && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300 flex items-start gap-2.5">
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0 text-emerald-600" />
          <div className="space-y-1">
            <strong className="font-semibold block">Filing Confirmed</strong>
            <span>{successMessage}</span>
            <div className="pt-2 flex gap-3">
              <Link
                to="/admin/dividends"
                className="font-semibold underline hover:text-emerald-800 dark:hover:text-emerald-200"
              >
                Go to Announcements List &rarr;
              </Link>
              <Link
                to="/"
                className="font-semibold underline hover:text-emerald-800 dark:hover:text-emerald-200"
              >
                View Public Live Dashboard &rarr;
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Form Container */}
      <form onSubmit={(e) => handleSubmit(e)} className="space-y-6">
        {/* Section 1: Stock & Company Details */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Building2 className="w-4 h-4 text-emerald-500" />
            <span>Corporate Identity & Exchange</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Company Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                name="companyName"
                value={formData.companyName}
                onChange={handleChange}
                placeholder="e.g. Tata Consultancy Services Ltd"
                className={`w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.companyName
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.companyName && (
                <p className="text-[11px] text-rose-500">{fieldErrors.companyName}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Stock Symbol <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                name="stockSymbol"
                value={formData.stockSymbol}
                onChange={handleChange}
                placeholder="e.g. TCS"
                className={`w-full px-3 py-2 text-xs uppercase font-mono font-bold rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.stockSymbol
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.stockSymbol && (
                <p className="text-[11px] text-rose-500">{fieldErrors.stockSymbol}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Exchange <span className="text-rose-500">*</span>
              </label>
              <select
                name="exchange"
                value={formData.exchange}
                onChange={handleChange}
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="NSE">NSE (National Stock Exchange)</option>
                <option value="BSE">BSE (Bombay Stock Exchange)</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Financial Year <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                name="financialYear"
                value={formData.financialYear}
                onChange={handleChange}
                placeholder="e.g. FY 2024-25"
                className={`w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.financialYear
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.financialYear && (
                <p className="text-[11px] text-rose-500">{fieldErrors.financialYear}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Stock Price (₹ Optional)
              </label>
              <input
                type="number"
                name="currentPrice"
                step="0.05"
                min="0"
                value={formData.currentPrice}
                onChange={handleChange}
                placeholder="Market price if known"
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        {/* Section 2: Dividend Parameters & Amount */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <IndianRupee className="w-4 h-4 text-emerald-500" />
            <span>Dividend Parameters & Amount</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Dividend Per Share (₹) <span className="text-rose-500">*</span>
              </label>
              <div className="relative">
                <span className="absolute left-3 top-2 text-xs text-slate-400 font-bold">₹</span>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  name="dividendPerShare"
                  value={formData.dividendPerShare}
                  onChange={handleChange}
                  placeholder="e.g. 28.00"
                  className={`w-full pl-7 pr-3 py-2 text-xs font-mono font-bold rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                    fieldErrors.dividendPerShare
                      ? 'border-rose-400 focus:ring-rose-500'
                      : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                  } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
                />
              </div>
              {fieldErrors.dividendPerShare && (
                <p className="text-[11px] text-rose-500">{fieldErrors.dividendPerShare}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Dividend Classification <span className="text-rose-500">*</span>
              </label>
              <select
                name="dividendType"
                value={formData.dividendType}
                onChange={handleChange}
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="Interim">Interim Dividend</option>
                <option value="Final">Final Dividend</option>
                <option value="Special">Special Dividend</option>
              </select>
            </div>
          </div>
        </div>

        {/* Section 3: Key Corporate Action Dates */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Calendar className="w-4 h-4 text-emerald-500" />
            <span>Corporate Action Dates</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Announcement Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                name="announcementDate"
                value={formData.announcementDate}
                onChange={handleChange}
                className={`w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.announcementDate
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.announcementDate && (
                <p className="text-[11px] text-rose-500">{fieldErrors.announcementDate}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Ex-Dividend Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                name="exDividendDate"
                value={formData.exDividendDate}
                onChange={handleChange}
                className={`w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.exDividendDate
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.exDividendDate && (
                <p className="text-[11px] text-rose-500">{fieldErrors.exDividendDate}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Record Date <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                name="recordDate"
                value={formData.recordDate}
                onChange={handleChange}
                className={`w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.recordDate
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.recordDate && (
                <p className="text-[11px] text-rose-500">{fieldErrors.recordDate}</p>
              )}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Payment Date (Optional)
              </label>
              <input
                type="date"
                name="paymentDate"
                value={formData.paymentDate}
                onChange={handleChange}
                className={`w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border ${
                  fieldErrors.paymentDate
                    ? 'border-rose-400 focus:ring-rose-500'
                    : 'border-slate-200 dark:border-slate-700 focus:ring-emerald-500'
                } text-slate-900 dark:text-white focus:outline-none focus:ring-2`}
              />
              {fieldErrors.paymentDate && (
                <p className="text-[11px] text-rose-500">{fieldErrors.paymentDate}</p>
              )}
            </div>
          </div>
        </div>

        {/* Section 4: Source Verification & Remarks */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Globe className="w-4 h-4 text-emerald-500" />
            <span>Regulatory Source & Administrative Remarks</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Source Document Name
              </label>
              <input
                type="text"
                name="sourceName"
                value={formData.sourceName}
                onChange={handleChange}
                placeholder="e.g. NSE Circular Ref 2026/04"
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Official Circular URL
              </label>
              <input
                type="url"
                name="sourceUrl"
                value={formData.sourceUrl}
                onChange={handleChange}
                placeholder="https://www.nseindia.com/..."
                className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              Administrative Remarks / Notes
            </label>
            <textarea
              name="remarks"
              rows={2}
              value={formData.remarks}
              onChange={handleChange}
              placeholder="Internal verification notes, AGM details, or tax deduction notes..."
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {/* Section 5: Publication Status & Action Buttons */}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <Eye className="w-4 h-4 text-emerald-500" />
            <span>Publication & Visibility Control</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label
              className={`p-4 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                formData.publicationStatus === 'Draft'
                  ? 'border-amber-500 bg-amber-50/50 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="publicationStatus"
                value="Draft"
                checked={formData.publicationStatus === 'Draft'}
                onChange={handleChange}
                className="mt-1 text-amber-600 focus:ring-amber-500"
              />
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-amber-500" />
                  Save as Draft (Private)
                </span>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Safe default. Record is stored in MongoDB for administrative review and will NOT appear on the public website.
                </p>
              </div>
            </label>

            <label
              className={`p-4 rounded-xl border flex items-start gap-3 cursor-pointer transition ${
                formData.publicationStatus === 'Published'
                  ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20'
                  : 'border-slate-200 dark:border-slate-700 hover:border-slate-300'
              }`}
            >
              <input
                type="radio"
                name="publicationStatus"
                value="Published"
                checked={formData.publicationStatus === 'Published'}
                onChange={handleChange}
                className="mt-1 text-emerald-600 focus:ring-emerald-500"
              />
              <div>
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  Publish Immediately (Public)
                </span>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Instantly makes this dividend announcement visible across the public tracker, calendar, and statistics.
                </p>
              </div>
            </label>
          </div>

          {/* Action Buttons */}
          <div className="pt-4 flex flex-col sm:flex-row items-center justify-end gap-3 border-t border-slate-100 dark:border-slate-800">
            <Link
              to="/admin/dividends"
              className="w-full sm:w-auto px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 transition text-center"
            >
              Cancel
            </Link>

            <button
              type="button"
              disabled={loading}
              onClick={(e) => handleSubmit(e, 'Draft')}
              className="w-full sm:w-auto px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{loading ? 'Saving...' : 'Save as Draft'}</span>
            </button>

            <button
              type="button"
              disabled={loading}
              onClick={(e) => handleSubmit(e, 'Published')}
              className="w-full sm:w-auto px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-sm transition disabled:opacity-50 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{loading ? 'Publishing...' : isEditing ? 'Save & Publish' : 'Publish Announcement'}</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
