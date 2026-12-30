import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowDownCircle,
  ArrowLeft,
  ArrowUp,
  ArrowUpCircle,
  Building2,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  FilePlus2,
  GripVertical,
  HardHat,
  Image as ImageIcon,
  Link2,
  Loader2,
  Phone,
  Plus,
  Printer,
  Share2,
  Trash2,
  Truck,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import {
  addProjectSupplier,
  ConstructionProjectDetail,
  CONTRACT_TYPE_LABELS,
  createProjectMilestone,
  createProjectTransaction,
  createProjectVariation,
  deleteProjectMilestone,
  deleteProjectTransaction,
  deleteProjectVariation,
  DesignPickerItem,
  EffectivePermissions,
  EXPENSE_CATEGORIES,
  formatDateVN,
  formatVnd,
  formatVndHumanWords,
  getTxCategoryLabel,
  INCOME_CATEGORIES,
  MyContactItem,
  PHASE_LABELS,
  PROJECT_STATUS_LABELS,
  ProjectMilestoneItem,
  ProjectTransactionItem,
  ProjectVariationItem,
  removeProjectSupplier,
  reorderProjectMilestones,
  resolveCompanyImageUrl,
  updateCompanyProject,
  updateProjectMilestone,
  updateProjectTransaction,
  updateProjectVariation,
  uploadCompanyImage,
  uploadMilestonePhoto,
} from '../services/companyApi';

interface CompanyProjectDetailViewProps {
  project: ConstructionProjectDetail;
  allContacts: MyContactItem[];
  designsPicker: DesignPickerItem[];
  permissions: EffectivePermissions | null;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenDesign3D: (designId: string) => void;
  onEditProjectInfo: () => void;
  onQuickCreateSupplier: () => void;
  onNotify: (msg: string) => void;
}

const todayIso = () => new Date().toISOString().slice(0, 10);

export const CompanyProjectDetailView: React.FC<CompanyProjectDetailViewProps> = ({
  project,
  allContacts,
  designsPicker,
  permissions,
  onBack,
  onRefresh,
  onOpenDesign3D,
  onEditProjectInfo,
  onQuickCreateSupplier,
  onNotify,
}) => {
  const [innerTab, setInnerTab] = useState<'timeline' | 'finance' | 'variations' | 'info'>('timeline');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [uploadingPhotoForMsId, setUploadingPhotoForMsId] = useState<string | null>(null);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [uploadingVarImg, setUploadingVarImg] = useState(false);
  const [copiedClientLink, setCopiedClientLink] = useState(false);
  const [printMenuOpen, setPrintMenuOpen] = useState(false);

  const escapeHtml = (val: unknown) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const handlePrintSettlementReport = (mode: 'client' | 'internal') => {
    setPrintMenuOpen(false);
    const win = window.open('', '_blank', 'width=960,height=840');
    if (!win) {
      onNotify('Trình duyệt đang chặn cửa sổ in — vui lòng cho phép mở cửa sổ mới.');
      return;
    }

    const fin = project.finance;
    const approvedVars = (project.variations || []).filter((v) => v.status === 'approved');
    const incomeTxs = (project.transactions || []).filter((t) => t.tx_type === 'income');
    const activeMs = orderedMilestones.filter((m) => m.status !== 'skipped');
    const contractLabel = CONTRACT_TYPE_LABELS[project.contract_type]?.label || project.contract_type;
    const isInternal = mode === 'internal';
    const docTitle = isInternal
      ? `BÁO CÁO TỔNG HỢP THU CHI & LÃI LỖ CÔNG TRÌNH — ${project.code}`
      : `PHIẾU XÁC NHẬN TIẾN ĐỘ & QUYẾT TOÁN CÔNG TRÌNH — ${project.code}`;

    const varRowsHtml =
      approvedVars.length > 0
        ? approvedVars
            .map(
              (v, idx) => `
          <tr>
            <td style="text-align:center">${idx + 1}</td>
            <td><strong>${escapeHtml(v.title)}</strong>${v.description ? `<br/><span style="color:#666;font-size:11px">${escapeHtml(v.description)}</span>` : ''}</td>
            <td style="text-align:center">${v.variation_type === 'addition' ? 'Phát sinh tăng (+)' : 'Giảm trừ (−)'}</td>
            <td style="text-align:center">${escapeHtml(formatDateVN(v.approved_date || v.recorded_date))}</td>
            <td style="text-align:right;font-weight:700;color:${v.variation_type === 'addition' ? '#047857' : '#b91c1c'}">${v.variation_type === 'addition' ? '+' : '−'}${escapeHtml(formatVnd(v.amount))}</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="5" style="text-align:center;color:#777;padding:10px">Không có hạng mục phát sinh đã duyệt.</td></tr>`;

    const incomeRowsHtml =
      incomeTxs.length > 0
        ? incomeTxs
            .map(
              (t, idx) => `
          <tr>
            <td style="text-align:center">${idx + 1}</td>
            <td>${escapeHtml(formatDateVN(t.tx_date))}</td>
            <td><strong>${escapeHtml(t.title)}</strong>${t.milestone_title ? `<br/><span style="color:#666;font-size:11px">Mốc: ${escapeHtml(t.milestone_title)}</span>` : ''}</td>
            <td style="text-align:center">${t.status === 'paid' ? 'Đã thanh toán' : 'Dự kiến'}</td>
            <td style="text-align:right;font-weight:700">${escapeHtml(formatVnd(t.amount))}</td>
          </tr>`
            )
            .join('')
        : `<tr><td colspan="5" style="text-align:center;color:#777;padding:10px">Chưa có đợt thanh toán nào được ghi nhận.</td></tr>`;

    const milestoneRowsHtml = activeMs
      .map(
        (m, idx) => `
        <tr>
          <td style="text-align:center">${idx + 1}</td>
          <td><strong>${escapeHtml(m.title)}</strong></td>
          <td style="text-align:center">${escapeHtml(formatDateVN(m.planned_date))}</td>
          <td style="text-align:center">${escapeHtml(m.actual_date ? formatDateVN(m.actual_date) : '—')}</td>
          <td style="text-align:center">${m.status === 'completed' ? '✓ Hoàn thành' : m.status === 'in_progress' ? 'Đang làm' : 'Chưa làm'}</td>
        </tr>`
      )
      .join('');

    const internalSectionHtml = isInternal
      ? `
        <h3>V. TỔNG HỢP CHI PHÍ THI CÔNG &amp; BIÊN LỢI NHUẬN (NỘI BỘ NHÀ THẦU)</h3>
        <table>
          <thead>
            <tr>
              <th>Hạng mục chi phí</th>
              <th style="text-align:right">Số tiền đã chi (VNĐ)</th>
            </tr>
          </thead>
          <tbody>
            ${
              Object.entries(fin.expense_by_category || {}).length > 0
                ? Object.entries(fin.expense_by_category)
                    .map(
                      ([cat, amt]) => `
                <tr>
                  <td>${escapeHtml(getTxCategoryLabel(cat, 'expense'))}</td>
                  <td style="text-align:right;font-weight:700">${escapeHtml(formatVnd(amt))}</td>
                </tr>`
                    )
                    .join('')
                : `<tr><td colspan="2" style="text-align:center;color:#777">Chưa ghi nhận khoản chi nào.</td></tr>`
            }
            <tr style="background:#fef3c7">
              <td><strong>Tổng vốn đã chi thực tế</strong></td>
              <td style="text-align:right;font-weight:800;color:#b91c1c">${escapeHtml(formatVnd(fin.total_expense_paid))}</td>
            </tr>
            <tr style="background:#ecfdf5">
              <td><strong>Dòng tiền ròng hiện tại (Đã thu − Đã chi)</strong></td>
              <td style="text-align:right;font-weight:800;color:${fin.net_cashflow >= 0 ? '#047857' : '#b91c1c'}">${fin.net_cashflow >= 0 ? '+' : ''}${escapeHtml(formatVnd(fin.net_cashflow))}</td>
            </tr>
            <tr>
              <td><strong>Lợi nhuận gộp dự kiến (Tổng quyết toán − Vốn đã chi)</strong></td>
              <td style="text-align:right;font-weight:800">${escapeHtml(formatVnd(fin.adjusted_contract_value - fin.total_expense_paid))}</td>
            </tr>
          </tbody>
        </table>`
      : '';

    const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <title>${escapeHtml(docTitle)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1c1917; margin: 24px; font-size: 13px; line-height: 1.5; }
    .topbar { display:flex; justify-content:space-between; align-items:flex-start; border-bottom:2px solid #1c1917; padding-bottom:12px; margin-bottom:16px; }
    h1 { font-size: 18px; margin: 0 0 4px 0; text-transform: uppercase; }
    h3 { font-size: 13px; margin: 18px 0 8px 0; text-transform: uppercase; border-left: 4px solid #f59e0b; padding-left: 8px; }
    .meta-grid { display:grid; grid-template-columns:1fr 1fr; gap:8px 20px; background:#faf8f4; border:1px solid #e7e5e4; border-radius:10px; padding:12px; margin-bottom:14px; }
    .kpi-grid { display:grid; grid-template-columns:repeat(4,1fr); gap:10px; margin:12px 0; }
    .kpi { border:1px solid #d6d3d1; border-radius:10px; padding:10px; background:#fff; }
    .kpi .lbl { font-size:11px; color:#57534e; font-weight:700; }
    .kpi .val { font-size:15px; font-weight:800; margin-top:4px; }
    table { width:100%; border-collapse:collapse; margin-bottom:12px; font-size:12px; }
    th, td { border:1px solid #d6d3d1; padding:7px 8px; }
    th { background:#f5f5f4; font-weight:700; text-align:left; }
    .signs { display:grid; grid-template-columns:1fr 1fr; gap:40px; margin-top:32px; text-align:center; }
    .print-bar { display:flex; justify-content:flex-end; gap:8px; margin-bottom:14px; }
    .btn { padding:8px 16px; border-radius:8px; border:none; font-weight:700; cursor:pointer; font-size:13px; }
    .btn-primary { background:#1c1917; color:#fff; }
    @media print { .print-bar { display:none !important; } body { margin: 12mm; } }
  </style>
</head>
<body>
  <div class="print-bar">
    <button class="btn btn-primary" onclick="window.print()">🖨️ In / Lưu file PDF</button>
  </div>
  <div class="topbar">
    <div>
      <h1>${escapeHtml(docTitle)}</h1>
      <div style="color:#57534e;font-size:12px">Đơn vị thi công: <strong>${escapeHtml(project.owner_company_name || 'Đơn vị thi công')}</strong> · Ngày lập: ${escapeHtml(formatDateVN(todayIso()))}</div>
    </div>
    <div style="text-align:right;font-size:12px">
      <div>Mã công trình: <strong>${escapeHtml(project.code)}</strong></div>
      <div>Tiến độ hiện tại: <strong>${project.progress_percent}%</strong></div>
    </div>
  </div>

  <div class="meta-grid">
    <div><strong>Công trình:</strong> ${escapeHtml(project.name)}</div>
    <div><strong>Hình thức:</strong> ${escapeHtml(contractLabel)} (${project.floors} tầng)</div>
    <div><strong>Chủ đầu tư:</strong> ${escapeHtml(project.customer_name || 'Chưa cập nhật')}${project.customer_phone ? ` — ${escapeHtml(project.customer_phone)}` : ''}</div>
    <div><strong>Địa chỉ:</strong> ${escapeHtml(project.site_address || 'Chưa cập nhật')}</div>
    <div><strong>Thời gian:</strong> ${escapeHtml(formatDateVN(project.start_date))} → ${escapeHtml(formatDateVN(project.expected_end_date))}</div>
    <div><strong>Diện tích:</strong> ${project.land_area_m2 ? `Đất ${project.land_area_m2}m²` : '—'}${project.total_floor_area_m2 ? ` · Tổng sàn ${project.total_floor_area_m2}m²` : ''}</div>
  </div>

  <h3>I. TỔNG HỢP GIÁ TRỊ HỢP ĐỒNG &amp; QUYẾT TOÁN</h3>
  <div class="kpi-grid">
    <div class="kpi"><div class="lbl">Giá trị Hợp đồng gốc</div><div class="val">${escapeHtml(formatVnd(fin.contract_value))}</div></div>
    <div class="kpi"><div class="lbl">Phát sinh đã duyệt (+/-)</div><div class="val">${fin.approved_variation_net >= 0 ? '+' : ''}${escapeHtml(formatVnd(fin.approved_variation_net))}</div></div>
    <div class="kpi"><div class="lbl">Tổng giá trị Quyết toán</div><div class="val" style="color:#b45309">${escapeHtml(formatVnd(fin.adjusted_contract_value))}</div></div>
    <div class="kpi"><div class="lbl">Đã thu / Còn phải thu</div><div class="val" style="color:#047857">${escapeHtml(formatVnd(fin.total_income_paid))}</div><div style="font-size:11px;color:#c2410c;font-weight:700">Còn lại: ${escapeHtml(formatVnd(fin.customer_receivable))}</div></div>
  </div>

  <h3>II. CHI TIẾT PHỤ LỤC PHÁT SINH ĐÃ DUYỆT</h3>
  <table>
    <thead>
      <tr>
        <th style="width:40px;text-align:center">STT</th>
        <th>Nội dung phát sinh</th>
        <th style="width:120px;text-align:center">Loại</th>
        <th style="width:95px;text-align:center">Ngày duyệt</th>
        <th style="width:140px;text-align:right">Số tiền (VNĐ)</th>
      </tr>
    </thead>
    <tbody>${varRowsHtml}</tbody>
  </table>

  <h3>III. LỊCH SỬ THANH TOÁN CỦA CHỦ ĐẦU TƯ</h3>
  <table>
    <thead>
      <tr>
        <th style="width:40px;text-align:center">STT</th>
        <th style="width:95px">Ngày</th>
        <th>Nội dung đợt thanh toán</th>
        <th style="width:110px;text-align:center">Trạng thái</th>
        <th style="width:140px;text-align:right">Số tiền (VNĐ)</th>
      </tr>
    </thead>
    <tbody>${incomeRowsHtml}</tbody>
  </table>

  <h3>IV. BẢNG THEO DÕI TIẾN ĐỘ CÁC MỐC THI CÔNG</h3>
  <table>
    <thead>
      <tr>
        <th style="width:40px;text-align:center">STT</th>
        <th>Tên mốc thi công</th>
        <th style="width:100px;text-align:center">Ngày dự kiến</th>
        <th style="width:100px;text-align:center">Ngày thực tế</th>
        <th style="width:110px;text-align:center">Trạng thái</th>
      </tr>
    </thead>
    <tbody>${milestoneRowsHtml}</tbody>
  </table>

  ${internalSectionHtml}

  <div class="signs">
    <div>
      <strong>ĐẠI DIỆN CHỦ ĐẦU TƯ</strong>
      <div style="color:#777;font-size:11px;margin-top:4px">(Ký và ghi rõ họ tên)</div>
      <div style="height:64px"></div>
      <div>${escapeHtml(project.customer_name || '')}</div>
    </div>
    <div>
      <strong>ĐẠI DIỆN ĐƠN VỊ THI CÔNG</strong>
      <div style="color:#777;font-size:11px;margin-top:4px">(Ký, đóng dấu và ghi rõ họ tên)</div>
      <div style="height:64px"></div>
      <div>${escapeHtml(project.owner_company_name || '')}</div>
    </div>
  </div>
</body>
</html>`;

    win.document.open();
    win.document.write(html);
    win.document.close();
  };

  // Drag-and-drop milestone ordering (with optimistic local list + ▲/▼ touch support)
  const [orderedMilestones, setOrderedMilestones] = useState<ProjectMilestoneItem[]>(project.milestones || []);
  const [draggingMsId, setDraggingMsId] = useState<string | null>(null);
  const [dragOverMsId, setDragOverMsId] = useState<string | null>(null);
  const [reorderingMilestones, setReorderingMilestones] = useState(false);

  useEffect(() => {
    setOrderedMilestones(project.milestones || []);
  }, [project.milestones]);

  const commitMilestoneOrder = async (nextList: ProjectMilestoneItem[]) => {
    const prevList = orderedMilestones;
    setOrderedMilestones(nextList);
    setReorderingMilestones(true);
    setErrorMsg(null);
    try {
      await reorderProjectMilestones(
        project.id,
        nextList.map((item) => item.id)
      );
      await onRefresh();
      onNotify('✓ Đã lưu thứ tự mới cho các mốc thi công!');
    } catch (err) {
      setOrderedMilestones(prevList);
      setErrorMsg(err instanceof Error ? err.message : 'Không lưu được thứ tự mốc mới.');
    } finally {
      setReorderingMilestones(false);
    }
  };

  const handleDropMilestoneOn = (targetId: string) => {
    if (!draggingMsId || draggingMsId === targetId) {
      setDraggingMsId(null);
      setDragOverMsId(null);
      return;
    }
    const fromIdx = orderedMilestones.findIndex((x) => x.id === draggingMsId);
    const toIdx = orderedMilestones.findIndex((x) => x.id === targetId);
    setDraggingMsId(null);
    setDragOverMsId(null);
    if (fromIdx < 0 || toIdx < 0 || fromIdx === toIdx) return;
    const next = [...orderedMilestones];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    void commitMilestoneOrder(next);
  };

  const handleStepMoveMilestone = (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= orderedMilestones.length) return;
    const next = [...orderedMilestones];
    const [moved] = next.splice(index, 1);
    next.splice(targetIdx, 0, moved);
    void commitMilestoneOrder(next);
  };

  // Variation modal state
  const [variationModal, setVariationModal] = useState<{
    id?: string;
    title: string;
    description: string;
    variation_type: 'addition' | 'deduction';
    amount: string;
    status: 'pending' | 'approved' | 'rejected';
    recorded_date: string;
    evidence_url: string;
    notes: string;
  } | null>(null);
  const [savingVariation, setSavingVariation] = useState(false);

  // Payment prompt after completing a payment-trigger milestone
  const [paymentSuggestion, setPaymentSuggestion] = useState<{
    milestone: ProjectMilestoneItem;
    suggestedAmount: number;
  } | null>(null);

  // Milestone create/edit modal
  const [milestoneModal, setMilestoneModal] = useState<{
    id?: string;
    phase: string;
    title: string;
    description: string;
    planned_date: string;
    actual_date: string;
    status: string;
    weight_percent: number;
    payment_trigger_percent: string;
    payment_status: string;
    collected_amount: number;
    expected_payment_amount: number;
    notes: string;
    cascadeShift: boolean;
    originalPlanned?: string | null;
  } | null>(null);
  const [savingMilestone, setSavingMilestone] = useState(false);

  // Finance transaction modal & filter
  const [txFilter, setTxFilter] = useState<'all' | 'income' | 'expense'>('all');
  const [txModal, setTxModal] = useState<{
    id?: string;
    tx_type: 'income' | 'expense';
    category: string;
    title: string;
    amount: string;
    tx_date: string;
    status: 'paid' | 'planned';
    payment_method: 'bank_transfer' | 'cash' | 'other';
    milestone_id: string;
    counterparty_contact_id: string;
    counterparty_name: string;
    receipt_url: string;
    notes: string;
  } | null>(null);
  const [savingTx, setSavingTx] = useState(false);

  // Add supplier to project inline picker
  const [addingSupplierId, setAddingSupplierId] = useState('');
  const [addingSupplierScope, setAddingSupplierScope] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Quick attach/edit design link directly inside project detail
  const [editingDesignLink, setEditingDesignLink] = useState(false);
  const [designUrlDraft, setDesignUrlDraft] = useState(project.design_url || '');
  const [designIdDraft, setDesignIdDraft] = useState(project.design_id || '');
  const [savingDesignLink, setSavingDesignLink] = useState(false);

  const openAttachedDesign = () => {
    const rawUrl = (project.design_url || '').trim();
    if (rawUrl) {
      if (rawUrl.startsWith('/design/')) {
        onOpenDesign3D(rawUrl.replace(/^\/design\//, ''));
      } else {
        window.open(rawUrl, '_blank', 'noopener,noreferrer');
      }
      return;
    }
    if (project.design_id) {
      onOpenDesign3D(project.design_id);
    }
  };

  const handleSaveDesignLink = async () => {
    setSavingDesignLink(true);
    setErrorMsg(null);
    try {
      await updateCompanyProject(project.id, {
        design_url: designUrlDraft.trim() || null,
        design_id: designIdDraft || null,
      });
      await onRefresh();
      setEditingDesignLink(false);
      onNotify(
        designUrlDraft.trim() || designIdDraft
          ? '✓ Đã gắn link bản thiết kế vào công trình!'
          : 'Đã gỡ link bản thiết kế.'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không lưu được link thiết kế.');
    } finally {
      setSavingDesignLink(false);
    }
  };

  const canExportCsv =
    !permissions || permissions.is_unlimited || permissions.features.includes('export_finance_csv');
  const canPaymentTrigger =
    !permissions || permissions.is_unlimited || permissions.features.includes('milestone_payment_trigger');

  const supplierContacts = useMemo(
    () => allContacts.filter((c) => c.contact_role === 'supplier' || c.contact_role === 'subcontractor'),
    [allContacts]
  );

  const filteredTransactions = useMemo(() => {
    return (project.transactions || []).filter((t) =>
      txFilter === 'all' ? true : t.tx_type === txFilter
    );
  }, [project.transactions, txFilter]);

  const handleQuickCompleteMilestone = async (m: ProjectMilestoneItem) => {
    setBusyId(m.id);
    setErrorMsg(null);
    try {
      const today = todayIso();
      await updateProjectMilestone(project.id, m.id, {
        phase: m.phase,
        title: m.title,
        description: m.description,
        planned_date: m.planned_date || null,
        actual_date: today,
        status: 'completed',
        weight_percent: m.weight_percent,
        payment_trigger_percent: m.payment_trigger_percent ?? null,
        notes: m.notes,
      });
      await onRefresh();
      onNotify(`✓ Đã đánh dấu hoàn thành mốc "${m.title}"!`);
      if (canPaymentTrigger && m.payment_trigger_percent && m.payment_trigger_percent > 0 && project.contract_value > 0) {
        const amt = Math.round((project.contract_value * m.payment_trigger_percent) / 100);
        setPaymentSuggestion({ milestone: m, suggestedAmount: amt });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cập nhật mốc thất bại.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveMilestoneModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!milestoneModal) return;
    setSavingMilestone(true);
    setErrorMsg(null);
    try {
      let cascadeDays: number | undefined = undefined;
      if (
        milestoneModal.id &&
        milestoneModal.cascadeShift &&
        milestoneModal.originalPlanned &&
        (milestoneModal.actual_date || milestoneModal.planned_date)
      ) {
        const refDate = milestoneModal.actual_date || milestoneModal.planned_date;
        const diffMs = new Date(refDate).getTime() - new Date(milestoneModal.originalPlanned).getTime();
        const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
        if (diffDays !== 0) cascadeDays = diffDays;
      }

      const payload = {
        phase: milestoneModal.phase,
        title: milestoneModal.title.trim(),
        description: milestoneModal.description.trim(),
        planned_date: milestoneModal.planned_date || null,
        actual_date: milestoneModal.actual_date || null,
        status: milestoneModal.status,
        weight_percent: Number(milestoneModal.weight_percent) || 5,
        payment_trigger_percent:
          milestoneModal.payment_trigger_percent.trim() !== ''
            ? Number(milestoneModal.payment_trigger_percent)
            : null,
        payment_status: milestoneModal.payment_status || 'unpaid',
        notes: milestoneModal.notes.trim(),
        cascade_shift_days: cascadeDays,
      };

      if (milestoneModal.id) {
        await updateProjectMilestone(project.id, milestoneModal.id, payload);
        onNotify(
          cascadeDays
            ? `✓ Đã cập nhật mốc & tự động dịch chuyển các mốc sau ${cascadeDays > 0 ? `+${cascadeDays}` : cascadeDays} ngày!`
            : `✓ Đã cập nhật mốc "${payload.title}"!`
        );
      } else {
        await createProjectMilestone(project.id, payload);
        onNotify(`✓ Đã thêm mốc mới "${payload.title}"!`);
      }
      setMilestoneModal(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lưu mốc tiến độ thất bại.');
    } finally {
      setSavingMilestone(false);
    }
  };

  const handleDeleteMilestone = async (m: ProjectMilestoneItem) => {
    if (!window.confirm(`Xóa mốc "${m.title}" khỏi lịch trình công trình?`)) return;
    setBusyId(m.id);
    try {
      await deleteProjectMilestone(project.id, m.id);
      await onRefresh();
      onNotify(`Đã xóa mốc "${m.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Xóa mốc thất bại.');
    } finally {
      setBusyId(null);
    }
  };

  const openQuickTransactionModal = (
    txType: 'income' | 'expense',
    prefill?: { title?: string; amount?: number; milestoneId?: string; category?: string }
  ) => {
    setTxModal({
      tx_type: txType,
      category:
        prefill?.category || (txType === 'income' ? 'stage_payment' : 'materials_rough'),
      title: prefill?.title || '',
      amount: prefill?.amount ? String(prefill.amount) : '',
      tx_date: todayIso(),
      status: 'paid',
      payment_method: 'bank_transfer',
      milestone_id: prefill?.milestoneId || '',
      counterparty_contact_id:
        txType === 'income' && project.customer_contact_id ? project.customer_contact_id : '',
      counterparty_name:
        txType === 'income' && project.customer_name ? project.customer_name : '',
      receipt_url: '',
      notes: '',
    });
  };

  const openEditTransactionModal = (tx: ProjectTransactionItem) => {
    setTxModal({
      id: tx.id,
      tx_type: tx.tx_type,
      category: tx.category,
      title: tx.title,
      amount: String(tx.amount),
      tx_date: tx.tx_date.slice(0, 10),
      status: tx.status === 'planned' ? 'planned' : 'paid',
      payment_method:
        tx.payment_method === 'cash' || tx.payment_method === 'other'
          ? tx.payment_method
          : 'bank_transfer',
      milestone_id: tx.milestone_id || '',
      counterparty_contact_id: tx.counterparty_contact_id || '',
      counterparty_name: tx.counterparty_name || '',
      receipt_url: tx.receipt_url || '',
      notes: tx.notes || '',
    });
  };

  const handleSaveTransaction = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!txModal) return;
    const amt = Number(txModal.amount.replace(/[^\d.]/g, ''));
    if (!amt || amt <= 0) {
      setErrorMsg('Vui lòng nhập số tiền lớn hơn 0.');
      return;
    }
    setSavingTx(true);
    setErrorMsg(null);
    try {
      const payload = {
        tx_type: txModal.tx_type,
        category: txModal.category,
        title: txModal.title.trim() || getTxCategoryLabel(txModal.tx_type, txModal.category),
        amount: amt,
        tx_date: txModal.tx_date || todayIso(),
        status: txModal.status,
        payment_method: txModal.payment_method,
        milestone_id: txModal.milestone_id || null,
        counterparty_contact_id: txModal.counterparty_contact_id || null,
        counterparty_name: txModal.counterparty_name.trim() || null,
        receipt_url: txModal.receipt_url.trim() || null,
        notes: txModal.notes.trim(),
      };
      if (txModal.id) {
        await updateProjectTransaction(project.id, txModal.id, payload);
        onNotify('✓ Đã cập nhật khoản thu chi!');
      } else {
        await createProjectTransaction(project.id, payload);
        onNotify(
          txModal.tx_type === 'income'
            ? `✓ Đã ghi TIỀN VÀO ${formatVnd(amt)}!`
            : `✓ Đã ghi TIỀN RA ${formatVnd(amt)}!`
        );
      }
      setTxModal(null);
      setPaymentSuggestion(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lưu giao dịch thất bại.');
    } finally {
      setSavingTx(false);
    }
  };

  const handleDeleteTransaction = async (tx: ProjectTransactionItem) => {
    if (!window.confirm(`Xóa khoản "${tx.title}" (${formatVnd(tx.amount)})?`)) return;
    setBusyId(tx.id);
    try {
      await deleteProjectTransaction(project.id, tx.id);
      await onRefresh();
      onNotify('Đã xóa khoản thu chi.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Xóa giao dịch thất bại.');
    } finally {
      setBusyId(null);
    }
  };

  const handleExportFinanceCsv = () => {
    const headers = [
      'Ngày',
      'Loại',
      'Hạng mục',
      'Nội dung',
      'Số tiền (VNĐ)',
      'Trạng thái',
      'Hình thức',
      'Đối tượng (Khách/NCC)',
      'Mốc thi công',
      'Ghi chú',
    ];
    const rows = (project.transactions || []).map((t) => [
      formatDateVN(t.tx_date),
      t.tx_type === 'income' ? 'TIỀN VÀO' : 'TIỀN RA',
      getTxCategoryLabel(t.tx_type, t.category),
      t.title,
      String(Math.round(t.amount)),
      t.status === 'paid' ? 'Đã thanh toán' : 'Dự kiến / Công nợ',
      t.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản',
      t.counterparty_name || '',
      t.milestone_title || '',
      t.notes || '',
    ]);
    const csv =
      '\uFEFF' +
      [headers, ...rows]
        .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
        .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `So-Thu-Chi-${project.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`✓ Đã tải xuống bảng tính sổ thu chi công trình ${project.code}!`);
  };

  const handleAddSupplierLink = async () => {
    if (!addingSupplierId) return;
    setSavingSupplier(true);
    try {
      await addProjectSupplier(project.id, {
        contact_id: addingSupplierId,
        supply_scope: addingSupplierScope.trim(),
      });
      setAddingSupplierId('');
      setAddingSupplierScope('');
      await onRefresh();
      onNotify('✓ Đã gắn Nhà cung cấp vào công trình!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thêm được nhà cung cấp.');
    } finally {
      setSavingSupplier(false);
    }
  };

  const handleChangeProjectStatus = async (nextStatus: string) => {
    try {
      await updateCompanyProject(project.id, {
        status: nextStatus,
        ...(nextStatus === 'completed' && !project.actual_end_date ? { actual_end_date: todayIso() } : {}),
      });
      await onRefresh();
      onNotify('✓ Đã cập nhật trạng thái công trình!');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Cập nhật trạng thái thất bại.');
    }
  };

  const handleCopyClientProgressLink = async () => {
    if (!project.client_share_token) return;
    const url = `${window.location.origin}/tien-do/${project.client_share_token}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedClientLink(true);
      onNotify('🔗 Đã sao chép link xem tiến độ cho Chủ nhà (ẩn hoàn toàn sổ chi nội bộ)!');
      window.setTimeout(() => setCopiedClientLink(false), 3000);
    } catch {
      window.prompt('Sao chép đường dẫn gửi cho Chủ nhà:', url);
    }
  };

  const handleUploadMilestonePhoto = async (m: ProjectMilestoneItem, file: File | undefined) => {
    if (!file) return;
    setUploadingPhotoForMsId(m.id);
    setErrorMsg(null);
    try {
      await uploadMilestonePhoto(project.id, m.id, file);
      await onRefresh();
      onNotify(`📷 Đã tải ảnh nghiệm thu lên mốc "${m.title}"!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Tải ảnh hiện trường thất bại.');
    } finally {
      setUploadingPhotoForMsId(null);
    }
  };

  const handleRemoveMilestonePhoto = async (m: ProjectMilestoneItem, photoUrl: string) => {
    if (!window.confirm('Gỡ ảnh nghiệm thu này khỏi mốc thi công?')) return;
    setBusyId(m.id);
    try {
      const nextPhotos = (m.evidence_photos || []).filter((u) => u !== photoUrl);
      await updateProjectMilestone(project.id, m.id, {
        phase: m.phase,
        title: m.title,
        description: m.description,
        planned_date: m.planned_date || null,
        actual_date: m.actual_date || null,
        status: m.status,
        weight_percent: m.weight_percent,
        payment_trigger_percent: m.payment_trigger_percent ?? null,
        payment_status: m.payment_status === 'none' ? 'unpaid' : m.payment_status,
        evidence_photos: nextPhotos,
        notes: m.notes,
      });
      await onRefresh();
      onNotify('Đã gỡ ảnh nghiệm thu.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không gỡ được ảnh.');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveVariation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!variationModal) return;
    const amt = Number(variationModal.amount.replace(/[^\d.]/g, ''));
    if (!amt || amt <= 0) {
      setErrorMsg('Vui lòng nhập số tiền phát sinh lớn hơn 0.');
      return;
    }
    setSavingVariation(true);
    setErrorMsg(null);
    try {
      const payload = {
        title: variationModal.title.trim(),
        description: variationModal.description.trim(),
        variation_type: variationModal.variation_type,
        amount: amt,
        status: variationModal.status,
        recorded_date: variationModal.recorded_date || todayIso(),
        evidence_url: variationModal.evidence_url.trim() || null,
        notes: variationModal.notes.trim(),
      };
      if (variationModal.id) {
        await updateProjectVariation(project.id, variationModal.id, payload);
        onNotify('✓ Đã cập nhật phụ lục phát sinh!');
      } else {
        await createProjectVariation(project.id, payload);
        onNotify('✓ Đã thêm hạng mục phát sinh mới!');
      }
      setVariationModal(null);
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Lưu phát sinh thất bại.');
    } finally {
      setSavingVariation(false);
    }
  };

  const handleQuickApproveVariation = async (v: ProjectVariationItem) => {
    setBusyId(v.id);
    try {
      await updateProjectVariation(project.id, v.id, {
        title: v.title,
        description: v.description,
        variation_type: v.variation_type,
        amount: v.amount,
        status: 'approved',
        recorded_date: v.recorded_date.slice(0, 10),
        evidence_url: v.evidence_url || null,
        notes: v.notes,
      });
      await onRefresh();
      onNotify(`✓ Đã duyệt phát sinh "${v.title}" và tự cộng vào tổng hợp đồng!`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không duyệt được phát sinh.');
    } finally {
      setBusyId(null);
    }
  };

  const statusInfo = PROJECT_STATUS_LABELS[project.status] || {
    label: project.status,
    badgeClass: 'bg-stone-100 text-stone-700 border-stone-200',
  };
  const contractInfo = CONTRACT_TYPE_LABELS[project.contract_type] || CONTRACT_TYPE_LABELS.turnkey;

  return (
    <div className="space-y-5">
      {/* Top Project Header Card */}
      <div className="bg-white rounded-3xl border border-stone-200 p-4 sm:p-6 shadow-xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onBack}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Tất cả công trình
              </button>
              <span className="px-2.5 py-1 rounded-lg bg-stone-900 text-amber-300 font-mono text-xs font-bold">
                {project.code}
              </span>
              <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${statusInfo.badgeClass}`}>
                {statusInfo.label}
              </span>
              <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-stone-100 text-stone-700">
                {contractInfo.icon} {contractInfo.label} · {project.floors} tầng
              </span>
            </div>

            <h2 className="text-xl sm:text-2xl font-extrabold text-stone-900 leading-tight">
              {project.name}
            </h2>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs sm:text-sm text-stone-600">
              <span>
                📅 Khởi công: <strong>{formatDateVN(project.start_date)}</strong> → Dự kiến xong:{' '}
                <strong>{formatDateVN(project.expected_end_date)}</strong>
              </span>
              {project.customer_name && (
                <span>
                  👤 Chủ nhà: <strong>{project.customer_name}</strong>
                  {project.customer_phone ? ` (${project.customer_phone})` : ''}
                </span>
              )}
              {project.site_address && <span>📍 {project.site_address}</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <select
              value={project.status}
              onChange={(e) => handleChangeProjectStatus(e.target.value)}
              className="px-3 py-2 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold text-stone-800 cursor-pointer"
              title="Đổi trạng thái công trình"
            >
              {Object.entries(PROJECT_STATUS_LABELS).map(([k, info]) => (
                <option key={k} value={k}>
                  Trạng thái: {info.label}
                </option>
              ))}
            </select>

            {project.design_url || project.design_id ? (
              <button
                type="button"
                onClick={openAttachedDesign}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300 text-xs font-extrabold cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Mở bản thiết kế
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setInnerTab('info');
                  setDesignUrlDraft(project.design_url || '');
                  setDesignIdDraft(project.design_id || '');
                  setEditingDesignLink(true);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-extrabold cursor-pointer"
              >
                <Link2 className="w-3.5 h-3.5" />
                Gắn link thiết kế
              </button>
            )}

            {project.client_share_token && (
              <button
                type="button"
                onClick={handleCopyClientProgressLink}
                title="Sao chép link gửi Chủ nhà xem tiến độ & lịch đóng tiền (ẩn hoàn toàn sổ chi nội bộ)"
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold cursor-pointer transition-colors ${
                  copiedClientLink
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-900 border-emerald-300'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                {copiedClientLink ? '✓ Đã sao chép link!' : 'Gửi link Chủ nhà'}
              </button>
            )}

            <div className="relative">
              <button
                type="button"
                onClick={() => setPrintMenuOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-300 text-xs font-extrabold cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                In Quyết toán
              </button>
              {printMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-64 bg-white rounded-2xl shadow-xl border border-stone-200 p-1.5 z-30 space-y-1">
                  <button
                    type="button"
                    onClick={() => handlePrintSettlementReport('client')}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-emerald-50 text-xs font-bold text-stone-900 cursor-pointer"
                  >
                    <div>📄 Phiếu Quyết toán gửi Chủ nhà</div>
                    <div className="text-[11px] font-normal text-stone-500 mt-0.5">
                      Hợp đồng, phát sinh, lịch đóng tiền &amp; tiến độ (ẩn chi phí nội bộ)
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintSettlementReport('internal')}
                    className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-amber-50 text-xs font-bold text-stone-900 cursor-pointer"
                  >
                    <div>📊 Báo cáo Thu – Chi &amp; Lãi/Lỗ nội bộ</div>
                    <div className="text-[11px] font-normal text-stone-500 mt-0.5">
                      Đầy đủ bảng vốn chi vật tư, nhân công &amp; biên lợi nhuận
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onEditProjectInfo}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
            >
              <Edit3 className="w-3.5 h-3.5" />
              Sửa thông tin
            </button>
          </div>
        </div>

        {/* Big Clear Progress Bar */}
        <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <div className="space-y-0.5">
              <span className="font-bold text-stone-800">
                Tiến độ khối lượng: <span className="text-emerald-700 text-base font-extrabold">{project.progress_percent}%</span>{' '}
                <span className="text-stone-600 font-semibold">
                  (Đã xong {project.milestones_completed}/{project.milestones_total} mốc)
                </span>
              </span>
              <div className="text-[11px] text-stone-500">
                Tính theo tổng tỷ trọng % khối lượng công việc của các mốc đã hoàn thành (VD: mốc Ký HĐ chiếm 3%, Đổ móng 13%, Đổ mái 8%...).
              </div>
            </div>
            {project.delayed_milestones_count > 0 ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-red-100 text-red-800 font-bold text-xs">
                <AlertTriangle className="w-3.5 h-3.5" />
                Đang trễ {project.delayed_milestones_count} mốc!
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 font-bold text-xs">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Đang đúng tiến độ
              </span>
            )}
          </div>
          <div className="h-3.5 w-full rounded-full bg-stone-200 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500 transition-all duration-500"
              style={{ width: `${Math.min(100, project.progress_percent)}%` }}
            />
          </div>
        </div>

        {/* Cashflow & Projected Profit Status Bar */}
        {(() => {
          const fin = project.finance;
          const effectiveRevenue =
            fin.adjusted_contract_value > 0
              ? fin.adjusted_contract_value
              : Math.max(fin.contract_value, fin.total_income_paid + fin.total_income_planned);
          const committedExpense = fin.total_expense_paid + fin.total_expense_planned;
          const isFullyDelivered =
            project.status === 'completed' ||
            (project.milestones_total > 0 && project.progress_percent >= 100);
          const projectedTotalCost =
            isFullyDelivered && committedExpense > 0
              ? committedExpense
              : fin.estimated_cost > 0
                ? Math.max(fin.estimated_cost, committedExpense)
                : committedExpense;
          const projectedProfit = effectiveRevenue - projectedTotalCost;
          const projectedMarginPct =
            effectiveRevenue > 0 ? Math.round((projectedProfit / effectiveRevenue) * 1000) / 10 : 0;
          const isFinalProfit =
            isFullyDelivered && fin.customer_receivable <= 0 && fin.total_expense_planned <= 0;

          const incomePct =
            effectiveRevenue > 0
              ? Math.min(100, Math.round((fin.total_income_paid / effectiveRevenue) * 100))
              : 0;
          const denom = Math.max(effectiveRevenue, projectedTotalCost, 1);
          const spentBarPct = Math.min(100, (fin.total_expense_paid / denom) * 100);
          const remainingCost = Math.max(0, projectedTotalCost - fin.total_expense_paid);
          const remainingCostBarPct = Math.min(100 - spentBarPct, (remainingCost / denom) * 100);
          const profitBarPct =
            projectedProfit > 0
              ? Math.max(0, Math.min(100 - spentBarPct - remainingCostBarPct, (projectedProfit / denom) * 100))
              : 0;

          const healthBadge =
            projectedProfit < 0
              ? {
                  cls: 'bg-red-100 text-red-800 border-red-200',
                  label: '⚠️ Cảnh báo lỗ dự kiến / Vượt dự chi',
                }
              : fin.net_cashflow < 0
                ? {
                    cls: 'bg-amber-100 text-amber-900 border-amber-200',
                    label: '⏳ Đang ứng vốn thi công (Dòng tiền âm tạm thời)',
                  }
                : projectedMarginPct >= 12
                  ? {
                      cls: 'bg-emerald-100 text-emerald-800 border-emerald-200',
                      label: `✅ Dòng tiền tốt · Biên lãi ${projectedMarginPct}%`,
                    }
                  : {
                      cls: 'bg-sky-100 text-sky-900 border-sky-200',
                      label: `📊 Dòng tiền dương · Biên lãi ${projectedMarginPct}%`,
                    };

          return (
            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-3">
              {/* Top Row: Title + Health Badge + Shortcut */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-stone-900 text-xs sm:text-sm">
                    💰 Dòng tiền &amp; {isFinalProfit ? 'Lợi nhuận thực tế' : 'Lợi nhuận dự kiến'}
                  </span>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-full border text-[11px] font-bold ${healthBadge.cls}`}
                  >
                    {healthBadge.label}
                  </span>
                </div>
                {innerTab !== 'finance' && (
                  <button
                    type="button"
                    onClick={() => setInnerTab('finance')}
                    className="text-[11px] font-extrabold text-amber-800 hover:text-amber-950 underline underline-offset-2 cursor-pointer"
                  >
                    Xem chi tiết Sổ Thu – Chi →
                  </button>
                )}
              </div>

              {/* Dual Visual Status Bars */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {/* Bar 1: Tiến độ thu tiền khách */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-stone-700">
                      Tiến độ thu tiền khách ({incomePct}%)
                    </span>
                    <span className="font-extrabold text-emerald-800 tabular-nums">
                      {formatVnd(fin.total_income_paid)} / {formatVnd(effectiveRevenue)}
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-stone-200 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 transition-all duration-500"
                      style={{ width: `${incomePct}%` }}
                    />
                  </div>
                </div>

                {/* Bar 2: Cơ cấu Chi phí & Biên lợi nhuận trên Giá trị HĐ */}
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] gap-2">
                    <span className="font-bold text-stone-700">
                      Tỷ trọng Chi phí &amp; Biên lãi dự kiến
                    </span>
                    <span
                      className={`font-extrabold tabular-nums ${
                        projectedProfit >= 0 ? 'text-emerald-800' : 'text-red-700'
                      }`}
                    >
                      {projectedProfit >= 0 ? '+' : ''}
                      {formatVnd(projectedProfit)} ({projectedMarginPct}%)
                    </span>
                  </div>
                  <div className="h-3 w-full rounded-full bg-stone-200 overflow-hidden flex">
                    {spentBarPct > 0 && (
                      <div
                        className="h-full bg-rose-500 transition-all duration-500"
                        style={{ width: `${spentBarPct}%` }}
                        title={`Đã chi thực tế: ${formatVnd(fin.total_expense_paid)}`}
                      />
                    )}
                    {remainingCostBarPct > 0 && (
                      <div
                        className="h-full bg-amber-400 transition-all duration-500"
                        style={{ width: `${remainingCostBarPct}%` }}
                        title={`Dự chi còn lại: ${formatVnd(remainingCost)}`}
                      />
                    )}
                    {profitBarPct > 0 && (
                      <div
                        className="h-full bg-emerald-500 transition-all duration-500"
                        style={{ width: `${profitBarPct}%` }}
                        title={`Lợi nhuận dự kiến: ${formatVnd(projectedProfit)}`}
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-stone-500">
                    <span className="inline-flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-rose-500" />
                      Đã chi ({formatVnd(fin.total_expense_paid)})
                    </span>
                    {remainingCost > 0 && (
                      <span className="inline-flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        Dự chi thêm ({formatVnd(remainingCost)})
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          projectedProfit >= 0 ? 'bg-emerald-500' : 'bg-red-600'
                        }`}
                      />
                      {projectedProfit >= 0 ? 'Lợi nhuận' : 'Vượt dự chi'} ({formatVnd(Math.abs(projectedProfit))})
                    </span>
                  </div>
                </div>
              </div>

              {/* 4 Compact Financial KPI Pills */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 pt-0.5">
                <div className="rounded-xl bg-white border border-stone-200 px-3 py-2">
                  <div className="text-[10px] font-bold text-stone-500 uppercase">Đã thu vào</div>
                  <div className="text-xs sm:text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">
                    {formatVnd(fin.total_income_paid)}
                  </div>
                  <div className="text-[10px] text-stone-500 mt-0.5 truncate">
                    {fin.customer_receivable > 0
                      ? `Còn phải thu: ${formatVnd(fin.customer_receivable)}`
                      : 'Đã thu đủ 100% HĐ'}
                  </div>
                </div>

                <div className="rounded-xl bg-white border border-stone-200 px-3 py-2">
                  <div className="text-[10px] font-bold text-stone-500 uppercase">Đã chi ra</div>
                  <div className="text-xs sm:text-sm font-extrabold text-rose-700 tabular-nums mt-0.5">
                    {formatVnd(fin.total_expense_paid)}
                  </div>
                  <div className="text-[10px] text-stone-500 mt-0.5 truncate">
                    {fin.estimated_cost > 0
                      ? `Đạt ${fin.budget_used_percent}% dự chi (${formatVnd(fin.estimated_cost)})`
                      : fin.total_expense_planned > 0
                        ? `Chờ chi thêm: ${formatVnd(fin.total_expense_planned)}`
                        : 'Chưa đặt hạn mức dự chi'}
                  </div>
                </div>

                <div
                  className={`rounded-xl border px-3 py-2 ${
                    fin.net_cashflow >= 0
                      ? 'bg-emerald-50/70 border-emerald-200'
                      : 'bg-red-50/80 border-red-200'
                  }`}
                >
                  <div className="text-[10px] font-bold text-stone-600 uppercase">Dòng tiền thực (Thu − Chi)</div>
                  <div
                    className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 ${
                      fin.net_cashflow >= 0 ? 'text-emerald-800' : 'text-red-700'
                    }`}
                  >
                    {fin.net_cashflow >= 0 ? '+' : ''}
                    {formatVnd(fin.net_cashflow)}
                  </div>
                  <div className="text-[10px] text-stone-600 mt-0.5 truncate">
                    {fin.net_cashflow >= 0 ? 'Tiền mặt dương tại công trình' : 'Đang tạm ứng tiền nhà thầu'}
                  </div>
                </div>

                <div
                  className={`rounded-xl border px-3 py-2 ${
                    projectedProfit >= 0
                      ? 'bg-amber-50/80 border-amber-300'
                      : 'bg-red-50 border-red-300'
                  }`}
                >
                  <div className="text-[10px] font-bold text-stone-600 uppercase">
                    {isFinalProfit ? 'Lợi nhuận thực tế' : 'Lợi nhuận dự kiến'}
                  </div>
                  <div
                    className={`text-xs sm:text-sm font-extrabold tabular-nums mt-0.5 ${
                      projectedProfit >= 0 ? 'text-amber-950' : 'text-red-700'
                    }`}
                  >
                    {projectedProfit >= 0 ? '+' : ''}
                    {formatVnd(projectedProfit)}
                  </div>
                  <div className="text-[10px] text-stone-600 mt-0.5 truncate">
                    Biên lãi {projectedMarginPct}% · HĐ {formatVnd(effectiveRevenue)}
                  </div>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 4 Big Clear Sub-Tabs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2 sm:gap-2.5 pt-1">
          {(
            [
              ['timeline', Calendar, 'Tiến độ & Mốc', `${project.milestones_completed}/${project.milestones_total} mốc`],
              ['finance', Wallet, 'Sổ Thu – Chi', `${project.transactions.length} khoản`],
              [
                'variations',
                FilePlus2,
                'Phát sinh (+/-)',
                `${(project.variations || []).length} mục${
                  project.finance.pending_variation_count > 0
                    ? ` · ${project.finance.pending_variation_count} chờ duyệt`
                    : ''
                }`,
              ],
              ['info', Truck, 'Khách & Nhà cung cấp', `${project.suppliers.length} NCC`],
            ] as const
          ).map(([id, Icon, label, sub]) => (
            <button
              key={id}
              type="button"
              onClick={() => setInnerTab(id)}
              className={`p-3 sm:p-3.5 rounded-2xl border-2 text-left transition-all cursor-pointer flex items-center gap-3 ${
                innerTab === id
                  ? 'border-stone-900 bg-stone-900 text-white shadow-md'
                  : 'border-stone-200 bg-white hover:border-stone-400 text-stone-800'
              }`}
            >
              <div
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  innerTab === id ? 'bg-amber-400 text-stone-950' : 'bg-stone-100 text-stone-700'
                }`}
              >
                <Icon className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-extrabold leading-tight truncate">{label}</div>
                <div
                  className={`text-[11px] mt-0.5 ${
                    innerTab === id ? 'text-amber-200' : 'text-stone-500'
                  }`}
                >
                  {sub}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-2xl bg-red-50 border-2 border-red-200 px-4 py-3 text-sm font-bold text-red-800 flex items-center justify-between">
          <span>⚠️ {errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* 1-Click Payment Trigger Suggestion after completing a milestone */}
      {paymentSuggestion && (
        <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-400 p-4 flex flex-wrap items-center justify-between gap-3 shadow-sm">
          <div className="space-y-0.5">
            <div className="text-sm font-extrabold text-emerald-950">
              💰 Mốc &ldquo;{paymentSuggestion.milestone.title}&rdquo; đã xong — Có đợt thu tiền {paymentSuggestion.milestone.payment_trigger_percent}% hợp đồng!
            </div>
            <div className="text-xs text-emerald-800">
              Số tiền gợi ý thu của chủ nhà: <strong>{formatVnd(paymentSuggestion.suggestedAmount)}</strong> ({formatVndHumanWords(paymentSuggestion.suggestedAmount)})
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setInnerTab('finance');
                openQuickTransactionModal('income', {
                  title: `Khách đóng tiền đợt: ${paymentSuggestion.milestone.title}`,
                  amount: paymentSuggestion.suggestedAmount,
                  milestoneId: paymentSuggestion.milestone.id,
                  category: 'stage_payment',
                });
              }}
              className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-xs"
            >
              + Ghi phiếu TIỀN VÀO ngay
            </button>
            <button
              type="button"
              onClick={() => setPaymentSuggestion(null)}
              className="px-3 py-2.5 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-bold cursor-pointer"
            >
              Để sau
            </button>
          </div>
        </div>
      )}

      {/* ==================== TAB A: SMART TIMELINE ==================== */}
      {innerTab === 'timeline' && (
        <div className="bg-white rounded-3xl border border-stone-200 p-4 sm:p-6 shadow-xs space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
                📅 Lịch trình các mốc thi công
              </h3>
              <p className="text-xs sm:text-sm text-stone-500 mt-0.5">
                Bấm nút xanh <strong>&ldquo;Đã xong hôm nay&rdquo;</strong> để ghi nhận ngày hoàn thành, hoặc{' '}
                <strong>kéo thả biểu tượng ⠿</strong> (hay bấm nút ▲/▼) để đổi thứ tự các mốc thi công.
                {reorderingMilestones && (
                  <span className="ml-2 text-amber-700 font-bold">⏳ Đang lưu thứ tự mới...</span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                setMilestoneModal({
                  phase: 'structure',
                  title: '',
                  description: '',
                  planned_date: todayIso(),
                  actual_date: '',
                  status: 'pending',
                  weight_percent: 5,
                  payment_trigger_percent: '',
                  payment_status: 'unpaid',
                  collected_amount: 0,
                  expected_payment_amount: 0,
                  notes: '',
                  cascadeShift: false,
                })
              }
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs sm:text-sm font-extrabold cursor-pointer shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Thêm mốc mới
            </button>
          </div>

          {/* Cảnh báo nếu có mốc đã hoàn thành thi công nhưng khách CHƯA trả đủ tiền */}
          {(() => {
            const doneButUnpaid = project.milestones.filter(
              (m) =>
                m.status === 'completed' &&
                m.payment_trigger_percent &&
                m.payment_trigger_percent > 0 &&
                m.payment_status !== 'paid'
            );
            if (doneButUnpaid.length === 0) return null;
            const totalMissing = doneButUnpaid.reduce(
              (acc, m) => acc + (m.remaining_payment_amount || 0),
              0
            );
            return (
              <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-950">
                <div className="font-bold">
                  💸 Có <strong>{doneButUnpaid.length} mốc đã hoàn thành công việc</strong> nhưng khách{' '}
                  <strong>chưa đóng đủ tiền</strong>
                  {totalMissing > 0 ? ` (còn thiếu ${formatVnd(totalMissing)})` : ''}.
                </div>
                <span className="text-[11px] text-amber-800 font-semibold">
                  Bấm nút &ldquo;💵 Thu tiền&rdquo; ngay trên từng mốc để ghi nhận vào sổ thu-chi
                </span>
              </div>
            );
          })()}

          {/* Vertical Timeline (Drag-and-drop reorderable + ▲/▼ touch controls) */}
          <div className="relative pl-6 sm:pl-8 space-y-3.5 before:content-[''] before:absolute before:left-[11px] sm:before:left-[15px] before:top-3 before:bottom-3 before:w-1 before:rounded-full before:bg-stone-200">
            {orderedMilestones.map((m, idx) => {
              const phaseInfo = PHASE_LABELS[m.phase] || PHASE_LABELS.structure;
              const isDone = m.status === 'completed';
              const isSkipped = m.status === 'skipped';
              const isInProgress = m.status === 'in_progress';
              const isDragging = draggingMsId === m.id;
              const isDragTarget = dragOverMsId === m.id && draggingMsId !== m.id;
              return (
                <div
                  key={m.id}
                  draggable={!reorderingMilestones}
                  onDragStart={(e) => {
                    setDraggingMsId(m.id);
                    e.dataTransfer.effectAllowed = 'move';
                    try {
                      e.dataTransfer.setData('text/plain', m.id);
                    } catch {
                      // ignore
                    }
                  }}
                  onDragOver={(e) => {
                    if (!draggingMsId || draggingMsId === m.id) return;
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverMsId !== m.id) setDragOverMsId(m.id);
                  }}
                  onDragLeave={() => {
                    if (dragOverMsId === m.id) setDragOverMsId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    handleDropMilestoneOn(m.id);
                  }}
                  onDragEnd={() => {
                    setDraggingMsId(null);
                    setDragOverMsId(null);
                  }}
                  className={`relative rounded-2xl border-2 p-4 transition-all ${
                    isDragging
                      ? 'opacity-50 scale-[0.99] border-amber-400 bg-amber-50/40'
                      : isDragTarget
                      ? 'ring-2 ring-amber-400 border-amber-500 bg-amber-50/70 shadow-md'
                      : isDone
                      ? 'bg-emerald-50/50 border-emerald-200'
                      : m.is_delayed
                      ? 'bg-red-50/60 border-red-300 shadow-xs'
                      : isInProgress
                      ? 'bg-amber-50/70 border-amber-400 shadow-xs'
                      : isSkipped
                      ? 'bg-stone-50 border-stone-200 opacity-65'
                      : 'bg-white border-stone-200 hover:border-stone-300'
                  }`}
                >
                  {isDragTarget && (
                    <div className="absolute -top-2 left-4 right-4 h-1 rounded-full bg-amber-500 shadow-xs pointer-events-none" />
                  )}
                  {/* Timeline Circle Dot */}
                  <div
                    className={`absolute -left-[25px] sm:-left-[31px] top-5 w-6 h-6 rounded-full border-2 flex items-center justify-center text-[10px] font-extrabold shadow-xs ${
                      isDone
                        ? 'bg-emerald-500 border-emerald-600 text-white'
                        : m.is_delayed
                        ? 'bg-red-500 border-red-600 text-white animate-pulse'
                        : isInProgress
                        ? 'bg-amber-400 border-amber-600 text-stone-950'
                        : 'bg-white border-stone-400 text-stone-600'
                    }`}
                  >
                    {isDone ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : idx + 1}
                  </div>

                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      {/* Drag Handle + Quick Up/Down Buttons */}
                      <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0 select-none">
                        <div
                          title="Giữ và kéo thả để đổi vị trí mốc này"
                          className="p-1 rounded-lg text-stone-400 hover:text-stone-700 hover:bg-stone-100 cursor-grab active:cursor-grabbing"
                        >
                          <GripVertical className="w-4 h-4" />
                        </div>
                        <button
                          type="button"
                          disabled={idx === 0 || reorderingMilestones}
                          onClick={() => handleStepMoveMilestone(idx, -1)}
                          title="Chuyển mốc này lên trên"
                          className="p-0.5 rounded hover:bg-stone-200 text-stone-500 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === orderedMilestones.length - 1 || reorderingMilestones}
                          onClick={() => handleStepMoveMilestone(idx, 1)}
                          title="Chuyển mốc này xuống dưới"
                          className="p-0.5 rounded hover:bg-stone-200 text-stone-500 disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-1.5 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`px-2 py-0.5 rounded-md text-[11px] font-bold border ${phaseInfo.color}`}>
                          {phaseInfo.label}
                        </span>
                        {m.weight_percent > 0 && (
                          <span
                            title="Tỷ trọng khối lượng công việc của mốc này trong tổng tiến độ 100% công trình"
                            className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-stone-100 text-stone-700 border border-stone-200"
                          >
                            ⚖️ {m.weight_percent}% khối lượng
                          </span>
                        )}
                        {/* Trạng thái thi công riêng */}
                        {isDone && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white">
                            ✓ Đã xong công việc
                          </span>
                        )}
                        {m.is_delayed && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-red-600 text-white">
                            ⚠️ Trễ {m.delay_days} ngày
                          </span>
                        )}
                        {isDone && m.delay_days < 0 && (
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-600 text-white">
                            ⚡ Sớm {Math.abs(m.delay_days)} ngày
                          </span>
                        )}

                        {/* Trạng thái thu tiền RIÊNG BIỆT với trạng thái thi công */}
                        {m.payment_trigger_percent ? (
                          m.payment_status === 'paid' ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-900 border border-emerald-400">
                              💰 Đã thu đủ ({m.payment_trigger_percent}%{m.collected_amount > 0 ? ` · ${formatVnd(m.collected_amount)}` : ''})
                            </span>
                          ) : m.payment_status === 'partial' ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-orange-100 text-orange-950 border border-orange-400">
                              ⚠️ Mới thu 1 phần ({formatVnd(m.collected_amount)} / {formatVnd(m.expected_payment_amount)} · Thiếu {formatVnd(m.remaining_payment_amount)})
                            </span>
                          ) : (
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                                isDone
                                  ? 'bg-red-100 text-red-900 border-red-400'
                                  : 'bg-amber-100 text-amber-900 border-amber-300'
                              }`}
                            >
                              {isDone ? '💸 Chưa thu tiền đợt này' : `💰 Đợt thu ${m.payment_trigger_percent}% · Chưa thu`}
                              {m.expected_payment_amount > 0 ? ` (${formatVnd(m.expected_payment_amount)})` : ''}
                            </span>
                          )
                        ) : null}
                      </div>

                      <div
                        className={`text-sm sm:text-base font-extrabold ${
                          isSkipped ? 'line-through text-stone-400' : 'text-stone-900'
                        }`}
                      >
                        {m.title}
                      </div>

                      {m.description && (
                        <p className="text-xs text-stone-600 leading-relaxed">{m.description}</p>
                      )}

                      {/* Dual Dates: Planned vs Actual */}
                      <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-stone-200 text-stone-700">
                          <Clock className="w-3.5 h-3.5 text-stone-500" />
                          <span>Ngày dự kiến:</span>
                          <strong className="text-stone-900">{formatDateVN(m.planned_date)}</strong>
                        </div>
                        <div
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border ${
                            m.actual_date
                              ? 'bg-emerald-100/80 border-emerald-300 text-emerald-950'
                              : 'bg-stone-50 border-stone-200 text-stone-500'
                          }`}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Ngày thực tế:</span>
                          <strong>{m.actual_date ? formatDateVN(m.actual_date) : 'Chưa xong'}</strong>
                        </div>
                      </div>

                      {m.notes && (
                        <div className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                          📝 Ghi chú: {m.notes}
                        </div>
                      )}

                      {/* Ảnh hiện trường nghiệm thu theo mốc */}
                      {m.evidence_photos && m.evidence_photos.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 pt-1.5">
                          {m.evidence_photos.map((photoUrl, pIdx) => {
                            const fullUrl = resolveCompanyImageUrl(photoUrl);
                            return (
                              <div
                                key={`${m.id}-photo-${pIdx}`}
                                className="relative group w-16 h-16 rounded-xl overflow-hidden border-2 border-stone-200 bg-stone-100 shrink-0"
                              >
                                <button
                                  type="button"
                                  onClick={() => setLightboxUrl(fullUrl)}
                                  className="w-full h-full block cursor-pointer"
                                  title="Bấm phóng to ảnh hiện trường"
                                >
                                  <img
                                    src={fullUrl}
                                    alt={`Ảnh nghiệm thu ${m.title}`}
                                    className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                                  />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveMilestonePhoto(m, photoUrl)}
                                  title="Gỡ ảnh này"
                                  className="absolute top-0.5 right-0.5 w-5 h-5 rounded-full bg-stone-900/80 hover:bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      )}
                      </div>
                    </div>

                    {/* Big Easy Action Buttons */}
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {!isDone && !isSkipped && (
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() => handleQuickCompleteMilestone(m)}
                          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer shadow-xs"
                        >
                          {busyId === m.id ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Check className="w-4 h-4 stroke-[3]" />
                          )}
                          Đã xong hôm nay
                        </button>
                      )}
                      {!isSkipped && m.payment_trigger_percent && m.payment_trigger_percent > 0 && m.payment_status !== 'paid' && (
                        <button
                          type="button"
                          onClick={() => {
                            const suggested =
                              m.remaining_payment_amount > 0
                                ? m.remaining_payment_amount
                                : m.expected_payment_amount > 0
                                ? m.expected_payment_amount
                                : undefined;
                            openQuickTransactionModal('income', {
                              title:
                                m.payment_status === 'partial'
                                  ? `Thu bổ sung đợt: ${m.title}`
                                  : `Thu tiền đợt (${m.payment_trigger_percent}%): ${m.title}`,
                              amount: suggested,
                              milestoneId: m.id,
                              category: 'stage_payment',
                            });
                          }}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold cursor-pointer shadow-xs ${
                            isDone
                              ? 'bg-amber-500 hover:bg-amber-600 text-stone-950 ring-2 ring-amber-300'
                              : 'bg-amber-100 hover:bg-amber-200 text-amber-950 border border-amber-300'
                          }`}
                        >
                          💵 {m.payment_status === 'partial' ? 'Thu phần còn thiếu' : 'Thu tiền đợt này'}
                        </button>
                      )}
                      <label
                        className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-900 border-2 border-sky-200 text-xs font-bold cursor-pointer"
                        title="Chụp hoặc tải ảnh nghiệm thu thực tế lên mốc này"
                      >
                        {uploadingPhotoForMsId === m.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Camera className="w-3.5 h-3.5" />
                        )}
                        <span>{uploadingPhotoForMsId === m.id ? 'Đang tải...' : 'Ảnh'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={uploadingPhotoForMsId === m.id}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = '';
                            void handleUploadMilestonePhoto(m, f);
                          }}
                          className="hidden"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setMilestoneModal({
                            id: m.id,
                            phase: m.phase,
                            title: m.title,
                            description: m.description,
                            planned_date: m.planned_date ? m.planned_date.slice(0, 10) : '',
                            actual_date: m.actual_date ? m.actual_date.slice(0, 10) : '',
                            status: m.status,
                            weight_percent: m.weight_percent,
                            payment_trigger_percent:
                              m.payment_trigger_percent != null ? String(m.payment_trigger_percent) : '',
                            payment_status: m.payment_status === 'none' ? 'unpaid' : m.payment_status,
                            collected_amount: m.collected_amount || 0,
                            expected_payment_amount: m.expected_payment_amount || 0,
                            notes: m.notes || '',
                            cascadeShift: false,
                            originalPlanned: m.planned_date,
                          })
                        }
                        className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-white hover:bg-stone-100 text-stone-800 border-2 border-stone-200 text-xs font-bold cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Sửa ngày
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteMilestone(m)}
                        title="Xóa mốc này"
                        className="p-2.5 rounded-xl bg-white hover:bg-red-50 text-red-600 border-2 border-stone-200 hover:border-red-200 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Phân bổ Phụ lục Phát sinh đã duyệt vào Lịch thu tiền của công trình */}
          {project.finance.approved_variation_net !== 0 && (() => {
            const varNet = project.finance.approved_variation_net;
            const varPaid = project.finance.variation_income_paid ?? 0;
            const varRemain = project.finance.variation_remaining ?? Math.max(0, varNet - varPaid);
            const isPositive = varNet > 0;
            const isFullyCollected = isPositive && varRemain <= 0;
            return (
              <div
                className={`rounded-2xl border-2 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isFullyCollected
                    ? 'bg-emerald-50/70 border-emerald-300'
                    : isPositive
                    ? 'bg-amber-50 border-amber-300'
                    : 'bg-sky-50 border-sky-200'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-stone-900">
                      📝 Đợt thu / Đối soát Phụ lục Phát sinh đã duyệt
                    </span>
                    {isPositive && (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                          isFullyCollected
                            ? 'bg-emerald-600 text-white'
                            : varPaid > 0
                            ? 'bg-orange-500 text-white'
                            : 'bg-red-100 text-red-900 border border-red-300'
                        }`}
                      >
                        {isFullyCollected
                          ? '💰 Đã thu đủ phát sinh'
                          : varPaid > 0
                          ? `⚠️ Mới thu ${formatVnd(varPaid)} · Còn thiếu ${formatVnd(varRemain)}`
                          : `💸 Chưa thu tiền phát sinh (${formatVnd(varRemain)})`}
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-stone-700">
                    Hợp đồng gốc: <strong>{formatVnd(project.finance.contract_value)}</strong>{' '}
                    {isPositive ? '+' : '−'} Phát sinh đã duyệt:{' '}
                    <strong>{formatVnd(Math.abs(varNet))}</strong> = Tổng phải thu:{' '}
                    <strong className="text-emerald-800">{formatVnd(project.finance.adjusted_contract_value)}</strong>
                  </div>
                </div>
                {isPositive && varRemain > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setInnerTab('finance');
                      openQuickTransactionModal('income', {
                        title: `Thu tiền phụ lục phát sinh đã duyệt`,
                        amount: varRemain,
                        category: 'variation_income',
                      });
                    }}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer shrink-0 shadow-xs"
                  >
                    💵 Ghi nhận thu {formatVnd(varRemain)}
                  </button>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* ==================== TAB B: SỔ SÁCH THU – CHI ==================== */}
      {innerTab === 'finance' && (
        <div className="space-y-4">
          {/* 4 Big Financial Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-emerald-50 border-2 border-emerald-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-emerald-800">💵 TỔNG TIỀN VÀO (Khách đã đóng)</div>
              <div className="text-xl sm:text-2xl font-extrabold text-emerald-950 mt-1 tabular-nums">
                {formatVnd(project.finance.total_income_paid)}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5 font-medium">
                {formatVndHumanWords(project.finance.total_income_paid)}
              </div>
            </div>

            <div className="bg-rose-50 border-2 border-rose-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-rose-800">🧾 TỔNG TIỀN RA (Đã chi thực tế)</div>
              <div className="text-xl sm:text-2xl font-extrabold text-rose-950 mt-1 tabular-nums">
                {formatVnd(project.finance.total_expense_paid)}
              </div>
              <div className="text-[11px] text-rose-700 mt-0.5 font-medium">
                {project.finance.estimated_cost > 0
                  ? `Đã dùng ${project.finance.budget_used_percent}% dự chi (${formatVndHumanWords(project.finance.estimated_cost)})`
                  : formatVndHumanWords(project.finance.total_expense_paid)}
              </div>
            </div>

            <div
              className={`border-2 rounded-2xl p-4 ${
                project.finance.net_cashflow >= 0
                  ? 'bg-white border-stone-200'
                  : 'bg-red-50 border-red-400'
              }`}
            >
              <div className="text-xs font-bold text-stone-700">
                📊 TIỀN CÒN LẠI (Tiền vào − Tiền ra)
              </div>
              <div
                className={`text-xl sm:text-2xl font-extrabold mt-1 tabular-nums ${
                  project.finance.net_cashflow >= 0 ? 'text-stone-900' : 'text-red-700'
                }`}
              >
                {project.finance.net_cashflow >= 0 ? '+' : ''}
                {formatVnd(project.finance.net_cashflow)}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5 font-medium">
                {project.finance.net_cashflow < 0
                  ? '⚠️ Đang âm dòng tiền (chi nhiều hơn thu)'
                  : formatVndHumanWords(project.finance.net_cashflow)}
              </div>
            </div>

            <div className="bg-amber-50 border-2 border-amber-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-amber-900">📋 KHÁCH CÒN PHẢI ĐÓNG</div>
              <div className="text-xl sm:text-2xl font-extrabold text-amber-950 mt-1 tabular-nums">
                {formatVnd(project.finance.customer_receivable)}
              </div>
              <div className="text-[11px] text-amber-800 mt-0.5 font-medium">
                Hợp đồng: {formatVndHumanWords(project.finance.contract_value)}
                {project.finance.approved_variation_net !== 0 && (
                  <>
                    {' '}
                    · Phát sinh:{' '}
                    <strong>
                      {project.finance.approved_variation_net > 0 ? '+' : ''}
                      {formatVndHumanWords(project.finance.approved_variation_net)}
                    </strong>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* 2 Giant Action Buttons for Builders + Filter + Export */}
          <div className="bg-white rounded-3xl border border-stone-200 p-4 sm:p-5 shadow-xs space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => openQuickTransactionModal('income')}
                className="py-4 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-md cursor-pointer transition-all"
              >
                <ArrowDownCircle className="w-6 h-6" />
                <span>+ GHI TIỀN VÀO (Khách đóng tiền)</span>
              </button>
              <button
                type="button"
                onClick={() => openQuickTransactionModal('expense')}
                className="py-4 px-5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-sm sm:text-base flex items-center justify-center gap-2.5 shadow-md cursor-pointer transition-all"
              >
                <ArrowUpCircle className="w-6 h-6" />
                <span>− GHI TIỀN RA (Mua vật tư / Trả thợ)</span>
              </button>
            </div>

            {/* Expense Breakdown Bar */}
            {project.finance.total_expense_paid > 0 && (
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-2">
                <div className="text-xs font-bold text-stone-700">Phân bổ tiền đã chi theo hạng mục:</div>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(project.finance.expense_by_category)
                    .sort((a, b) => b[1] - a[1])
                    .map(([cat, amt]) => {
                      const pct = Math.round((amt / project.finance.total_expense_paid) * 100);
                      return (
                        <div
                          key={cat}
                          className="px-3 py-1.5 rounded-xl bg-white border border-stone-200 text-xs flex items-center gap-2"
                        >
                          <span className="font-semibold text-stone-700">
                            {getTxCategoryLabel('expense', cat)}
                          </span>
                          <span className="font-extrabold text-rose-700">{formatVnd(amt)}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                            {pct}%
                          </span>
                        </div>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Filter & CSV Export */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-1.5 bg-stone-100 p-1 rounded-xl">
                {(
                  [
                    ['all', `Tất cả (${project.transactions.length})`],
                    ['income', '💵 Tiền vào'],
                    ['expense', '🧾 Tiền ra'],
                  ] as const
                ).map(([f, lbl]) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setTxFilter(f)}
                    className={`px-3.5 py-2 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                      txFilter === f
                        ? 'bg-stone-900 text-white shadow-xs'
                        : 'text-stone-600 hover:text-stone-900'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {canExportCsv && project.transactions.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportFinanceCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-300 text-xs font-bold cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Tải bảng Excel
                </button>
              )}
            </div>

            {/* Transaction List */}
            {filteredTransactions.length === 0 ? (
              <div className="text-center py-12 rounded-2xl border-2 border-dashed border-stone-200 text-stone-500 space-y-1.5">
                <Wallet className="w-10 h-10 mx-auto text-stone-300" />
                <div className="text-sm font-bold text-stone-700">Chưa có khoản thu chi nào</div>
                <p className="text-xs">
                  Bấm nút <strong>+ GHI TIỀN VÀO</strong> hoặc <strong>− GHI TIỀN RA</strong> màu xanh/đỏ ở phía trên để bắt đầu ghi sổ.
                </p>
              </div>
            ) : (
              <>
                {/* Mobile Transaction Cards (tránh bóp hẹp bảng 5 cột trên điện thoại) */}
                <div className="md:hidden space-y-2.5">
                  {filteredTransactions.map((tx) => {
                    const isInc = tx.tx_type === 'income';
                    return (
                      <div
                        key={tx.id}
                        className={`rounded-2xl border p-3.5 bg-white shadow-xs space-y-2.5 ${
                          isInc ? 'border-emerald-200' : 'border-rose-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={`px-2 py-0.5 rounded-full font-extrabold ${
                                isInc
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-rose-100 text-rose-800'
                              }`}
                            >
                              {isInc ? '💵 Tiền vào' : '🧾 Tiền ra'}
                            </span>
                            <span className="font-bold text-stone-700">{formatDateVN(tx.tx_date)}</span>
                            <span className="text-stone-400">·</span>
                            <span className="text-stone-500">
                              {tx.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                            </span>
                          </div>
                          <div
                            className={`text-base font-extrabold tabular-nums whitespace-nowrap shrink-0 ${
                              isInc ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {isInc ? '+' : '−'}
                            {formatVnd(tx.amount)}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="text-sm font-extrabold text-stone-900 leading-snug">
                            {tx.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-600">
                            <span>{getTxCategoryLabel(tx.tx_type, tx.category)}</span>
                            {tx.counterparty_name && (
                              <>
                                <span className="text-stone-300">·</span>
                                <span className="font-semibold text-stone-800">
                                  👤 {tx.counterparty_name}
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            {tx.milestone_title && (
                              <span className="px-2 py-0.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-semibold">
                                Mốc: {tx.milestone_title}
                              </span>
                            )}
                            {tx.status === 'planned' && (
                              <span className="px-2 py-0.5 rounded-lg bg-stone-200 text-stone-700 text-[11px] font-bold">
                                Ghi nợ / Dự kiến
                              </span>
                            )}
                            {tx.receipt_url && (
                              <button
                                type="button"
                                onClick={() => setLightboxUrl(resolveCompanyImageUrl(tx.receipt_url))}
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 text-[11px] font-bold cursor-pointer"
                              >
                                <ImageIcon className="w-3 h-3" />
                                Xem hóa đơn
                              </button>
                            )}
                          </div>

                          {tx.notes && (
                            <div className="text-[11px] text-stone-500 pt-0.5">📝 {tx.notes}</div>
                          )}
                        </div>

                        <div className="flex items-center justify-end gap-1.5 pt-2 border-t border-stone-100">
                          <button
                            type="button"
                            onClick={() => openEditTransactionModal(tx)}
                            className="px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Sửa
                          </button>
                          <button
                            type="button"
                            disabled={busyId === tx.id}
                            onClick={() => handleDeleteTransaction(tx)}
                            className="px-3 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Xóa
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop 5-Column Transaction Table */}
                <div className="hidden md:block overflow-x-auto rounded-2xl border border-stone-200">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-stone-50 border-b border-stone-200 text-stone-600 text-xs">
                      <tr>
                        <th className="p-3">Ngày</th>
                        <th className="p-3">Nội dung &amp; Hạng mục</th>
                        <th className="p-3">Khách hàng / NCC</th>
                        <th className="p-3 text-right">Số tiền</th>
                        <th className="p-3 text-right">Sửa / Xóa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {filteredTransactions.map((tx) => {
                        const isInc = tx.tx_type === 'income';
                        return (
                          <tr key={tx.id} className="hover:bg-stone-50/80">
                            <td className="p-3 whitespace-nowrap font-semibold text-stone-700">
                              {formatDateVN(tx.tx_date)}
                              <div className="text-[10px] text-stone-400">
                                {tx.payment_method === 'cash' ? 'Tiền mặt' : 'Chuyển khoản'}
                              </div>
                            </td>
                            <td className="p-3">
                              <div className="font-bold text-stone-900">{tx.title}</div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-stone-500">
                                <span>{getTxCategoryLabel(tx.tx_type, tx.category)}</span>
                                {tx.milestone_title && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 font-semibold">
                                    Mốc: {tx.milestone_title}
                                  </span>
                                )}
                                {tx.status === 'planned' && (
                                  <span className="px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 font-bold">
                                    Ghi nợ / Dự kiến
                                  </span>
                                )}
                                {tx.receipt_url && (
                                  <button
                                    type="button"
                                    onClick={() => setLightboxUrl(resolveCompanyImageUrl(tx.receipt_url))}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-800 font-bold cursor-pointer"
                                  >
                                    <ImageIcon className="w-3 h-3" />
                                    Xem hóa đơn
                                  </button>
                                )}
                              </div>
                              {tx.notes && <div className="text-[11px] text-stone-500 mt-0.5">📝 {tx.notes}</div>}
                            </td>
                            <td className="p-3 text-xs font-semibold text-stone-700">
                              {tx.counterparty_name || '—'}
                            </td>
                            <td
                              className={`p-3 text-right whitespace-nowrap font-extrabold tabular-nums ${
                                isInc ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {isInc ? '+' : '−'}
                              {formatVnd(tx.amount)}
                            </td>
                            <td className="p-3 text-right whitespace-nowrap space-x-1">
                              <button
                                type="button"
                                onClick={() => openEditTransactionModal(tx)}
                                className="p-2 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                                title="Sửa khoản này"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={busyId === tx.id}
                                onClick={() => handleDeleteTransaction(tx)}
                                className="p-2 rounded-lg bg-red-50 hover:bg-red-100 text-red-600 cursor-pointer"
                                title="Xóa khoản này"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB C: PHỤ LỤC PHÁT SINH TĂNG / GIẢM (+/-) ==================== */}
      {innerTab === 'variations' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white border-2 border-stone-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-stone-500">HỢP ĐỒNG BAN ĐẦU</div>
              <div className="text-xl font-extrabold text-stone-900 mt-1 tabular-nums">
                {formatVnd(project.finance.contract_value)}
              </div>
              <div className="text-[11px] text-stone-500 mt-0.5">
                {formatVndHumanWords(project.finance.contract_value)}
              </div>
            </div>
            <div className="bg-amber-50 border-2 border-amber-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-amber-900">PHÁT SINH ĐÃ DUYỆT (+/-)</div>
              <div
                className={`text-xl font-extrabold mt-1 tabular-nums ${
                  project.finance.approved_variation_net >= 0 ? 'text-emerald-800' : 'text-sky-800'
                }`}
              >
                {project.finance.approved_variation_net >= 0 ? '+' : ''}
                {formatVnd(project.finance.approved_variation_net)}
              </div>
              <div className="text-[11px] text-amber-800 mt-0.5">
                {project.finance.pending_variation_count > 0
                  ? `⏳ Còn ${project.finance.pending_variation_count} mục đang chờ chủ nhà duyệt`
                  : 'Mọi phát sinh đã được cập nhật rõ ràng'}
              </div>
            </div>
            <div className="bg-emerald-50 border-2 border-emerald-200 rounded-2xl p-4">
              <div className="text-xs font-bold text-emerald-800">TỔNG GIÁ TRỊ SAU PHÁT SINH</div>
              <div className="text-xl font-extrabold text-emerald-950 mt-1 tabular-nums">
                {formatVnd(project.finance.adjusted_contract_value)}
              </div>
              <div className="text-[11px] text-emerald-700 mt-0.5 font-medium">
                {formatVndHumanWords(project.finance.adjusted_contract_value)}
              </div>
            </div>
          </div>

          <div className="bg-white rounded-3xl border border-stone-200 p-4 sm:p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base sm:text-lg font-extrabold text-stone-900">
                  📝 Phụ lục Phát sinh Tăng / Giảm (+/-)
                </h3>
                <p className="text-xs text-stone-500 mt-0.5">
                  Ghi rõ từng hạng mục chủ nhà đổi vật tư, làm thêm hoặc cắt bớt để quyết toán cuối công trình thật minh bạch.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setVariationModal({
                      title: '',
                      description: '',
                      variation_type: 'addition',
                      amount: '',
                      status: 'pending',
                      recorded_date: todayIso(),
                      evidence_url: '',
                      notes: '',
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  Phát sinh TĂNG (+)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setVariationModal({
                      title: '',
                      description: '',
                      variation_type: 'deduction',
                      amount: '',
                      status: 'pending',
                      recorded_date: todayIso(),
                      evidence_url: '',
                      notes: '',
                    })
                  }
                  className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                >
                  − Giảm trừ (−)
                </button>
              </div>
            </div>

            {(project.variations || []).length === 0 ? (
              <div className="text-center py-12 rounded-2xl border-2 border-dashed border-stone-200 text-stone-500 space-y-1.5">
                <FilePlus2 className="w-10 h-10 mx-auto text-stone-300" />
                <div className="text-sm font-bold text-stone-700">Chưa có hạng mục phát sinh nào</div>
                <p className="text-xs">
                  Khi chủ nhà yêu cầu làm thêm hoặc đổi vật tư cao cấp hơn, hãy bấm <strong>+ Phát sinh TĂNG (+)</strong> để lưu lại ngay.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {(project.variations || []).map((v) => {
                  const isAdd = v.variation_type === 'addition';
                  return (
                    <div
                      key={v.id}
                      className={`rounded-2xl border-2 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 ${
                        v.status === 'approved'
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : v.status === 'rejected'
                          ? 'bg-stone-50 border-stone-200 opacity-65'
                          : 'bg-amber-50/40 border-amber-200'
                      }`}
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-extrabold ${
                              isAdd ? 'bg-amber-100 text-amber-950' : 'bg-sky-100 text-sky-900'
                            }`}
                          >
                            {isAdd ? '➕ Phát sinh TĂNG' : '➖ Giảm trừ'}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                              v.status === 'approved'
                                ? 'bg-emerald-600 text-white'
                                : v.status === 'rejected'
                                ? 'bg-stone-400 text-white'
                                : 'bg-amber-500 text-stone-950'
                            }`}
                          >
                            {v.status === 'approved'
                              ? '✓ Chủ nhà đã duyệt'
                              : v.status === 'rejected'
                              ? 'Không thực hiện'
                              : '⏳ Chờ chủ nhà duyệt'}
                          </span>
                          <span className="text-xs text-stone-500">Ngày ghi: {formatDateVN(v.recorded_date)}</span>
                        </div>
                        <div className="text-sm sm:text-base font-extrabold text-stone-900">{v.title}</div>
                        {v.description && <p className="text-xs text-stone-600">{v.description}</p>}
                        {v.evidence_url && (
                          <button
                            type="button"
                            onClick={() => setLightboxUrl(resolveCompanyImageUrl(v.evidence_url))}
                            className="inline-flex items-center gap-1 mt-1 px-2.5 py-1 rounded-lg bg-white border border-sky-200 text-sky-800 text-xs font-bold cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            Xem ảnh chứng từ / báo giá
                          </button>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                        <div className="text-right">
                          <div
                            className={`text-base sm:text-lg font-extrabold tabular-nums ${
                              isAdd ? 'text-emerald-800' : 'text-sky-800'
                            }`}
                          >
                            {isAdd ? '+' : '−'}
                            {formatVnd(v.amount)}
                          </div>
                          <div className="text-[11px] text-stone-500">{formatVndHumanWords(v.amount)}</div>
                        </div>

                        {v.status === 'pending' && (
                          <button
                            type="button"
                            disabled={busyId === v.id}
                            onClick={() => handleQuickApproveVariation(v)}
                            className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold cursor-pointer"
                          >
                            ✓ Chủ nhà đã duyệt
                          </button>
                        )}
                        {v.status === 'approved' && isAdd && (
                          <button
                            type="button"
                            onClick={() => {
                              setInnerTab('finance');
                              openQuickTransactionModal('income', {
                                title: `Thu phát sinh: ${v.title}`,
                                amount: v.amount,
                                category: 'variation_income',
                              });
                            }}
                            className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold cursor-pointer"
                          >
                            💵 Thu tiền phát sinh
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setVariationModal({
                              id: v.id,
                              title: v.title,
                              description: v.description || '',
                              variation_type: v.variation_type,
                              amount: String(v.amount),
                              status:
                                v.status === 'approved' || v.status === 'rejected' ? v.status : 'pending',
                              recorded_date: v.recorded_date.slice(0, 10),
                              evidence_url: v.evidence_url || '',
                              notes: v.notes || '',
                            })
                          }
                          className="p-2 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 cursor-pointer"
                          title="Sửa"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Xóa phát sinh "${v.title}"?`)) return;
                            await deleteProjectVariation(project.id, v.id);
                            await onRefresh();
                            onNotify('Đã xóa phụ lục phát sinh.');
                          }}
                          className="p-2 rounded-xl bg-white hover:bg-red-50 border border-stone-200 text-red-600 cursor-pointer"
                          title="Xóa"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== TAB D: KHÁCH HÀNG & NHÀ CUNG CẤP ==================== */}
      {innerTab === 'info' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Customer & Site Info */}
          <div className="bg-white rounded-3xl border border-stone-200 p-5 shadow-xs space-y-4">
            <h3 className="font-extrabold text-base text-stone-900 flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-amber-600" />
              Thông tin Chủ nhà (Khách hàng) &amp; Chỉ huy trưởng
            </h3>
            {project.customer ? (
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-2 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-extrabold text-stone-900 text-base">{project.customer.full_name}</div>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      project.customer.contact_type === 'linked_user'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-stone-200 text-stone-700'
                    }`}
                  >
                    {project.customer.contact_type === 'linked_user'
                      ? '✓ Có tài khoản Ngôi Nhà Số'
                      : 'Lưu riêng'}
                  </span>
                </div>
                {project.customer.phone_number && (
                  <a
                    href={`tel:${project.customer.phone_number}`}
                    className="inline-flex items-center gap-1.5 text-amber-800 font-bold hover:underline"
                  >
                    <Phone className="w-4 h-4" />
                    {project.customer.phone_number}
                  </a>
                )}
                {project.customer.email && <div className="text-xs text-stone-600">✉️ {project.customer.email}</div>}
                {project.customer.address && <div className="text-xs text-stone-600">📍 {project.customer.address}</div>}
              </div>
            ) : (
              <div className="text-xs text-stone-500 p-4 rounded-2xl bg-stone-50 border border-dashed border-stone-200">
                Chưa gắn khách hàng — bấm <strong>Sửa thông tin</strong> ở góc trên để chọn chủ nhà.
              </div>
            )}

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200">
                <div className="text-stone-500">Chỉ huy trưởng / Kỹ sư</div>
                <div className="font-bold text-stone-900 mt-0.5">
                  {project.site_manager_name || 'Chưa phân công'}
                </div>
                {project.site_manager_phone && (
                  <div className="text-stone-600 mt-0.5">📞 {project.site_manager_phone}</div>
                )}
              </div>
              <div className="p-3 rounded-2xl bg-stone-50 border border-stone-200">
                <div className="text-stone-500">Diện tích đất / Tổng sàn</div>
                <div className="font-bold text-stone-900 mt-0.5">
                  {project.land_area_m2 ? `${project.land_area_m2} m²` : '—'} /{' '}
                  {project.total_floor_area_m2 ? `${project.total_floor_area_m2} m² sàn` : '—'}
                </div>
              </div>
            </div>

            {/* Bản thiết kế ngôi nhà (luôn hiển thị để xem hoặc dán link gắn vào nhanh!) */}
            <div className="p-4 rounded-2xl bg-amber-50/80 border-2 border-amber-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-amber-700" />
                  <span className="text-xs font-extrabold text-amber-950">Bản thiết kế &amp; Đường dẫn bản vẽ</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDesignUrlDraft(project.design_url || '');
                    setDesignIdDraft(project.design_id || '');
                    setEditingDesignLink((v) => !v);
                  }}
                  className="text-xs font-extrabold text-amber-900 hover:underline cursor-pointer"
                >
                  {editingDesignLink
                    ? 'Đóng'
                    : project.design_url || project.design_id
                    ? '✏️ Đổi link'
                    : '+ Gắn link thiết kế'}
                </button>
              </div>

              {!editingDesignLink ? (
                project.design_url || project.design_id ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-xl border border-amber-200 p-3">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-extrabold text-stone-900 truncate">
                        {project.design_name || 'Link bản thiết kế đã gắn'}
                      </div>
                      <div className="text-[11px] text-stone-500 truncate mt-0.5 font-mono">
                        {project.design_url || `/design/${project.design_id}`}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={openAttachedDesign}
                      className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-extrabold cursor-pointer shrink-0 inline-flex items-center gap-1.5"
                    >
                      <ExternalLink className="w-3.5 h-3.5 text-amber-400" />
                      Mở xem thiết kế
                    </button>
                  </div>
                ) : (
                  <div className="text-xs text-amber-900/80 bg-white/80 rounded-xl border border-dashed border-amber-300 p-3 flex flex-wrap items-center justify-between gap-2">
                    <span>Chưa gắn link bản thiết kế 3D hoặc hồ sơ bản vẽ cho công trình này.</span>
                    <button
                      type="button"
                      onClick={() => {
                        setDesignUrlDraft('');
                        setDesignIdDraft('');
                        setEditingDesignLink(true);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold cursor-pointer"
                    >
                      🔗 Dán link thiết kế ngay
                    </button>
                  </div>
                )
              ) : (
                <div className="space-y-2.5 bg-white rounded-xl border border-amber-300 p-3 text-xs">
                  <div>
                    <label className="font-bold text-stone-700 block mb-1">
                      Dán đường dẫn thiết kế (link Ngôi Nhà Số hoặc Google Drive / PDF)
                    </label>
                    <input
                      value={designUrlDraft}
                      onChange={(e) => {
                        setDesignUrlDraft(e.target.value);
                        setDesignIdDraft('');
                      }}
                      placeholder="VD: https://ngoinhaso.quanhv.com/design/... hoặc link Google Drive bản vẽ"
                      className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 focus:border-amber-500 focus:outline-none font-medium"
                    />
                  </div>
                  {designsPicker.length > 0 && (
                    <div>
                      <label className="font-bold text-stone-700 block mb-1">
                        Hoặc chọn nhanh thiết kế 3D đã lưu:
                      </label>
                      <select
                        value={designIdDraft}
                        onChange={(e) => {
                          const id = e.target.value;
                          setDesignIdDraft(id);
                          setDesignUrlDraft(id ? `${window.location.origin}/design/${id}` : '');
                        }}
                        className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 bg-white font-semibold"
                      >
                        <option value="">-- Chọn từ danh sách thiết kế 3D --</option>
                        {designsPicker.map((d) => (
                          <option key={d.id} value={d.id}>
                            🏠 {d.name} ({d.land_width}×{d.land_depth}m · {d.floors} tầng)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setEditingDesignLink(false)}
                      className="px-3 py-1.5 rounded-lg bg-stone-100 text-stone-700 font-bold cursor-pointer"
                    >
                      Hủy
                    </button>
                    <button
                      type="button"
                      disabled={savingDesignLink}
                      onClick={handleSaveDesignLink}
                      className="px-4 py-1.5 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-extrabold cursor-pointer inline-flex items-center gap-1"
                    >
                      {savingDesignLink && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      ✓ Lưu link thiết kế
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Multi-Suppliers Card */}
          <div className="bg-white rounded-3xl border border-stone-200 p-5 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-extrabold text-base text-stone-900 flex items-center gap-2">
                <Truck className="w-5 h-5 text-amber-600" />
                Nhà cung cấp VLXD &amp; Đội thợ ({project.suppliers.length})
              </h3>
              <button
                type="button"
                onClick={onQuickCreateSupplier}
                className="text-xs font-bold text-amber-800 hover:underline cursor-pointer"
              >
                + Tạo NCC mới vào danh bạ
              </button>
            </div>

            {/* Quick Add Supplier Bar */}
            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3 space-y-2">
              <div className="text-xs font-bold text-stone-700">Gắn thêm Nhà cung cấp / Đội thợ vào công trình này:</div>
              <div className="flex flex-col sm:flex-row gap-2">
                <select
                  value={addingSupplierId}
                  onChange={(e) => {
                    setAddingSupplierId(e.target.value);
                    const picked = supplierContacts.find((c) => c.id === e.target.value);
                    if (picked?.specialty) setAddingSupplierScope(picked.specialty);
                  }}
                  className="flex-1 px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-xs font-semibold"
                >
                  <option value="">-- Chọn Nhà cung cấp / Đội thợ --</option>
                  {supplierContacts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.contact_role === 'subcontractor' ? '👷 ' : '🚚 '}
                      {s.full_name}
                      {s.specialty ? ` (${s.specialty})` : ''}
                      {s.phone_number ? ` — ${s.phone_number}` : ''}
                    </option>
                  ))}
                </select>
                <input
                  value={addingSupplierScope}
                  onChange={(e) => setAddingSupplierScope(e.target.value)}
                  placeholder="Cung cấp gì? VD: Sắt thép, Bê tông..."
                  className="sm:w-44 px-3 py-2.5 rounded-xl border border-stone-300 bg-white text-xs"
                />
                <button
                  type="button"
                  disabled={!addingSupplierId || savingSupplier}
                  onClick={handleAddSupplierLink}
                  className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer shrink-0"
                >
                  + Gắn vào
                </button>
              </div>
            </div>

            {project.suppliers.length === 0 ? (
              <div className="text-center py-8 text-xs text-stone-500 border-2 border-dashed border-stone-200 rounded-2xl">
                Chưa có nhà cung cấp nào được gắn cho công trình này.
              </div>
            ) : (
              <div className="space-y-2">
                {project.suppliers.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-stone-200 p-3.5 flex items-center justify-between gap-3 bg-white hover:border-stone-300"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-extrabold text-stone-900 truncate">
                          {s.contact_role === 'subcontractor' ? '👷' : '🚚'} {s.contact_name}
                        </span>
                        {s.supply_scope && (
                          <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-bold">
                            {s.supply_scope}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-stone-500 mt-0.5">
                        {s.company_name ? `${s.company_name} · ` : ''}
                        {s.contact_phone ? `📞 ${s.contact_phone}` : 'Chưa có SĐT'}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Gỡ "${s.contact_name}" khỏi công trình này?`)) return;
                        await removeProjectSupplier(project.id, s.id);
                        await onRefresh();
                        onNotify('Đã gỡ nhà cung cấp khỏi công trình.');
                      }}
                      className="p-2 rounded-xl hover:bg-red-50 text-red-600 cursor-pointer shrink-0"
                      title="Gỡ khỏi công trình"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== MODAL: ADD / EDIT MILESTONE ==================== */}
      {milestoneModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveMilestoneModal}
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-stone-200 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-stone-900">
                {milestoneModal.id ? '✏️ Cập nhật mốc thi công' : '➕ Thêm mốc thi công mới'}
              </h3>
              <button
                type="button"
                onClick={() => setMilestoneModal(null)}
                className="p-1.5 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Tên mốc thi công *</label>
                <input
                  required
                  value={milestoneModal.title}
                  onChange={(e) => setMilestoneModal({ ...milestoneModal, title: e.target.value })}
                  placeholder="VD: Đổ bê tông mái tầng 2, Cất nóc, Lắp thang máy..."
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-200 focus:border-amber-500 focus:outline-none font-semibold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Giai đoạn</label>
                  <select
                    value={milestoneModal.phase}
                    onChange={(e) => setMilestoneModal({ ...milestoneModal, phase: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold"
                  >
                    {Object.entries(PHASE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Trạng thái</label>
                  <select
                    value={milestoneModal.status}
                    onChange={(e) =>
                      setMilestoneModal({
                        ...milestoneModal,
                        status: e.target.value,
                        actual_date:
                          e.target.value === 'completed' && !milestoneModal.actual_date
                            ? todayIso()
                            : milestoneModal.actual_date,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold"
                  >
                    <option value="pending">Chưa làm</option>
                    <option value="in_progress">Đang thi công</option>
                    <option value="completed">✓ Đã hoàn thành</option>
                    <option value="skipped">Bỏ qua (không làm)</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Ngày dự kiến</label>
                  <input
                    type="date"
                    value={milestoneModal.planned_date}
                    onChange={(e) => setMilestoneModal({ ...milestoneModal, planned_date: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 font-semibold text-xs"
                  />
                </div>
                <div>
                  <label className="font-bold text-emerald-800 text-xs block mb-1">Ngày làm thực tế</label>
                  <input
                    type="date"
                    value={milestoneModal.actual_date}
                    onChange={(e) =>
                      setMilestoneModal({
                        ...milestoneModal,
                        actual_date: e.target.value,
                        status: e.target.value ? 'completed' : milestoneModal.status,
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-emerald-200 bg-emerald-50/40 font-semibold text-xs"
                  />
                </div>
              </div>

              {milestoneModal.id && milestoneModal.originalPlanned && (
                <label className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 border border-amber-200 cursor-pointer text-xs text-amber-950">
                  <input
                    type="checkbox"
                    checked={milestoneModal.cascadeShift}
                    onChange={(e) =>
                      setMilestoneModal({ ...milestoneModal, cascadeShift: e.target.checked })
                    }
                    className="mt-0.5 w-4 h-4 accent-amber-600"
                  />
                  <span>
                    <strong>Tự động dời ngày các mốc phía sau</strong> theo số ngày lệch của mốc này (rất tiện khi mưa bão hoặc chủ nhà đổi ngày tốt).
                  </span>
                </label>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Tỷ trọng tiến độ (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={milestoneModal.weight_percent}
                    onChange={(e) =>
                      setMilestoneModal({ ...milestoneModal, weight_percent: Number(e.target.value) })
                    }
                    className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">
                    Đợt thu tiền chủ nhà (% HĐ)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    placeholder="Bỏ trống nếu không thu"
                    value={milestoneModal.payment_trigger_percent}
                    onChange={(e) =>
                      setMilestoneModal({ ...milestoneModal, payment_trigger_percent: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 text-xs font-bold"
                  />
                </div>
              </div>

              {Number(milestoneModal.payment_trigger_percent) > 0 && (
                <div className="rounded-xl bg-stone-50 border border-stone-200 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-stone-800">Trạng thái thu tiền đợt này</span>
                    {milestoneModal.expected_payment_amount > 0 && (
                      <span className="font-bold text-emerald-800">
                        Đã ghi sổ: {formatVnd(milestoneModal.collected_amount)} /{' '}
                        {formatVnd(milestoneModal.expected_payment_amount)}
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        ['unpaid', '⏳ Chưa thu'],
                        ['partial', '⚠️ Thu 1 phần'],
                        ['paid', '✅ Đã thu đủ'],
                      ] as const
                    ).map(([stKey, stLabel]) => (
                      <button
                        key={stKey}
                        type="button"
                        onClick={() => setMilestoneModal({ ...milestoneModal, payment_status: stKey })}
                        className={`py-2 rounded-xl border-2 font-bold cursor-pointer ${
                          milestoneModal.payment_status === stKey
                            ? stKey === 'paid'
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : stKey === 'partial'
                              ? 'border-orange-500 bg-orange-100 text-orange-950'
                              : 'border-red-500 bg-red-100 text-red-900'
                            : 'border-stone-200 bg-white text-stone-700'
                        }`}
                      >
                        {stLabel}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-stone-500">
                    Mẹo: Khi bạn bấm nút <strong>💵 Thu tiền đợt này</strong> để ghi vào sổ thu-chi, trạng thái &amp; số tiền còn thiếu sẽ tự động cập nhật chính xác 100%.
                  </p>
                </div>
              )}

              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Ghi chú hiện trường</label>
                <textarea
                  rows={2}
                  value={milestoneModal.notes}
                  onChange={(e) => setMilestoneModal({ ...milestoneModal, notes: e.target.value })}
                  placeholder="VD: Đổ 18m³ bê tông tươi mác 250, chủ nhà đã nghiệm thu..."
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setMilestoneModal(null)}
                className="px-4 py-2.5 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={savingMilestone}
                className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5"
              >
                {savingMilestone && <Loader2 className="w-4 h-4 animate-spin" />}
                Lưu mốc tiến độ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: BIG-TOUCH QUICK ADD / EDIT TRANSACTION ==================== */}
      {txModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveTransaction}
            className="bg-white rounded-3xl max-w-xl w-full overflow-hidden shadow-2xl border border-stone-200 my-auto max-h-[92vh] flex flex-col"
          >
            {/* Color-coded Header */}
            <div
              className={`px-6 py-4 text-white flex items-center justify-between ${
                txModal.tx_type === 'income' ? 'bg-emerald-700' : 'bg-rose-700'
              }`}
            >
              <div>
                <h3 className="font-extrabold text-base sm:text-lg">
                  {txModal.tx_type === 'income'
                    ? '💵 GHI TIỀN VÀO (Khách đóng tiền)'
                    : '🧾 GHI TIỀN RA (Mua vật tư / Trả thợ)'}
                </h3>
                <p className="text-xs text-white/85">Công trình: {project.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setTxModal(null)}
                className="p-1.5 rounded-xl bg-white/15 hover:bg-white/25 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto text-sm">
              {/* Amount Input with Live Vietnamese Words Helper */}
              <div>
                <label className="font-extrabold text-stone-800 text-xs block mb-1">
                  1. Số tiền (VNĐ) *
                </label>
                <input
                  required
                  type="number"
                  min={1000}
                  step="any"
                  value={txModal.amount}
                  onChange={(e) => setTxModal({ ...txModal, amount: e.target.value })}
                  placeholder="VD: 50000000"
                  className="w-full px-4 py-3 rounded-2xl border-2 border-stone-300 focus:border-amber-500 focus:outline-none text-lg font-extrabold tabular-nums"
                />
                {Number(txModal.amount) > 0 && (
                  <div className="mt-1.5 px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-xs font-extrabold text-amber-900">
                    = {formatVndHumanWords(Number(txModal.amount))}
                  </div>
                )}
              </div>

              {/* Big Touch Category Buttons */}
              <div>
                <label className="font-extrabold text-stone-800 text-xs block mb-1.5">
                  2. Chọn khoản mục *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(txModal.tx_type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES).map((c) => {
                    const active = txModal.category === c.key;
                    return (
                      <button
                        key={c.key}
                        type="button"
                        onClick={() =>
                          setTxModal({
                            ...txModal,
                            category: c.key,
                            title: txModal.title || c.label,
                          })
                        }
                        className={`text-left px-3 py-2.5 rounded-xl border-2 text-xs font-bold transition-all cursor-pointer ${
                          active
                            ? txModal.tx_type === 'income'
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                              : 'border-rose-600 bg-rose-50 text-rose-950'
                            : 'border-stone-200 bg-white hover:border-stone-300 text-stone-700'
                        }`}
                      >
                        {c.icon} {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Title + Date */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="font-bold text-stone-700 text-xs block mb-1">3. Diễn giải ngắn gọn *</label>
                  <input
                    required
                    value={txModal.title}
                    onChange={(e) => setTxModal({ ...txModal, title: e.target.value })}
                    placeholder={
                      txModal.tx_type === 'income'
                        ? 'VD: Anh Minh chuyển khoản đợt đổ mái T2'
                        : 'VD: Mua 3 tấn thép Hòa Phát + 50 bao xi măng'
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-200 text-xs sm:text-sm font-semibold"
                  />
                </div>
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Ngày thu/chi</label>
                  <input
                    type="date"
                    required
                    value={txModal.tx_date}
                    onChange={(e) => setTxModal({ ...txModal, tx_date: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 text-xs font-bold"
                  />
                </div>
              </div>

              {/* Quick-Pick Project Suppliers (when recording Expense!) */}
              {txModal.tx_type === 'expense' && project.suppliers.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-stone-700">
                    Bấm chọn nhanh Nhà cung cấp / Đội thợ của công trình này:
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {project.suppliers.map((s) => {
                      const active = txModal.counterparty_contact_id === s.contact_id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() =>
                            setTxModal({
                              ...txModal,
                              counterparty_contact_id: s.contact_id,
                              counterparty_name: s.contact_name,
                            })
                          }
                          className={`px-3 py-1.5 rounded-xl border text-xs font-bold cursor-pointer ${
                            active
                              ? 'bg-stone-900 text-white border-stone-900'
                              : 'bg-stone-50 text-stone-800 border-stone-300 hover:bg-stone-100'
                          }`}
                        >
                          {s.contact_role === 'subcontractor' ? '👷' : '🚚'} {s.contact_name}
                          {s.supply_scope ? ` (${s.supply_scope})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-bold text-stone-700 block mb-1">
                    {txModal.tx_type === 'income' ? 'Người đóng tiền' : 'Trả tiền cho ai (NCC / Đội thợ)'}
                  </label>
                  <input
                    value={txModal.counterparty_name}
                    onChange={(e) =>
                      setTxModal({
                        ...txModal,
                        counterparty_name: e.target.value,
                        counterparty_contact_id: '',
                      })
                    }
                    placeholder="Gõ tên hoặc bấm chọn ở trên..."
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 font-semibold"
                  />
                </div>

                <div>
                  <label className="font-bold text-stone-700 block mb-1">Gắn với mốc thi công (không bắt buộc)</label>
                  <select
                    value={txModal.milestone_id}
                    onChange={(e) => setTxModal({ ...txModal, milestone_id: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white font-semibold"
                  >
                    <option value="">-- Không gắn mốc cụ thể --</option>
                    {project.milestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="font-bold text-stone-700 block mb-1">Hình thức thanh toán</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTxModal({ ...txModal, payment_method: 'bank_transfer' })}
                      className={`py-2 rounded-xl border-2 font-bold cursor-pointer ${
                        txModal.payment_method === 'bank_transfer'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-white text-stone-700'
                      }`}
                    >
                      🏦 Chuyển khoản
                    </button>
                    <button
                      type="button"
                      onClick={() => setTxModal({ ...txModal, payment_method: 'cash' })}
                      className={`py-2 rounded-xl border-2 font-bold cursor-pointer ${
                        txModal.payment_method === 'cash'
                          ? 'border-stone-900 bg-stone-900 text-white'
                          : 'border-stone-200 bg-white text-stone-700'
                      }`}
                    >
                      💵 Tiền mặt
                    </button>
                  </div>
                </div>

                <div>
                  <label className="font-bold text-stone-700 block mb-1">Trạng thái</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setTxModal({ ...txModal, status: 'paid' })}
                      className={`py-2 rounded-xl border-2 font-bold cursor-pointer ${
                        txModal.status === 'paid'
                          ? 'border-emerald-600 bg-emerald-600 text-white'
                          : 'border-stone-200 bg-white text-stone-700'
                      }`}
                    >
                      ✓ Đã thanh toán
                    </button>
                    <button
                      type="button"
                      onClick={() => setTxModal({ ...txModal, status: 'planned' })}
                      className={`py-2 rounded-xl border-2 font-bold cursor-pointer ${
                        txModal.status === 'planned'
                          ? 'border-amber-500 bg-amber-100 text-amber-950'
                          : 'border-stone-200 bg-white text-stone-700'
                      }`}
                    >
                      ⏳ Ghi nợ / Dự kiến
                    </button>
                  </div>
                </div>
              </div>

              {/* Đính kèm ảnh hóa đơn / chuyển khoản */}
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-stone-700 text-xs">
                    📷 Ảnh hóa đơn / Phiếu chuyển khoản (không bắt buộc)
                  </span>
                  <label className="px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-stone-800 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5">
                    {uploadingReceipt ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Camera className="w-3.5 h-3.5 text-amber-600" />
                    )}
                    <span>{uploadingReceipt ? 'Đang tải...' : txModal.receipt_url ? 'Đổi ảnh' : 'Chụp / Tải ảnh'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={uploadingReceipt}
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        e.target.value = '';
                        if (!f) return;
                        setUploadingReceipt(true);
                        try {
                          const up = await uploadCompanyImage(f, 'receipts');
                          setTxModal((prev) => (prev ? { ...prev, receipt_url: up.url } : prev));
                        } catch (err) {
                          setErrorMsg(err instanceof Error ? err.message : 'Tải ảnh hóa đơn thất bại.');
                        } finally {
                          setUploadingReceipt(false);
                        }
                      }}
                      className="hidden"
                    />
                  </label>
                </div>
                {txModal.receipt_url && (
                  <div className="flex items-center gap-3 bg-white p-2 rounded-xl border border-stone-200">
                    <img
                      src={resolveCompanyImageUrl(txModal.receipt_url)}
                      alt="Hóa đơn"
                      className="w-14 h-14 rounded-lg object-cover border border-stone-200 cursor-pointer"
                      onClick={() => setLightboxUrl(resolveCompanyImageUrl(txModal.receipt_url))}
                    />
                    <div className="flex-1 min-w-0 text-xs text-emerald-800 font-bold">
                      ✓ Đã đính ảnh hóa đơn (bấm ảnh để xem rõ)
                    </div>
                    <button
                      type="button"
                      onClick={() => setTxModal({ ...txModal, receipt_url: '' })}
                      className="text-xs text-red-600 font-bold cursor-pointer px-2"
                    >
                      Gỡ
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Ghi chú thêm</label>
                <input
                  value={txModal.notes}
                  onChange={(e) => setTxModal({ ...txModal, notes: e.target.value })}
                  placeholder="Số hóa đơn, biển số xe giao vật liệu..."
                  className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 text-xs"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-stone-50 border-t border-stone-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setTxModal(null)}
                className="px-4 py-2.5 rounded-xl bg-white border border-stone-300 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingTx}
                className={`px-6 py-2.5 rounded-xl text-white text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5 shadow-sm ${
                  txModal.tx_type === 'income'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : 'bg-rose-600 hover:bg-rose-700'
                }`}
              >
                {savingTx && <Loader2 className="w-4 h-4 animate-spin" />}
                Lưu vào sổ công trình
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: ADD / EDIT VARIATION (PHÁT SINH) ==================== */}
      {variationModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveVariation}
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-stone-200 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-stone-900">
                {variationModal.id ? '✏️ Sửa hạng mục phát sinh' : '📝 Ghi nhận Phát sinh Tăng / Giảm'}
              </h3>
              <button
                type="button"
                onClick={() => setVariationModal(null)}
                className="p-1.5 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <button
                type="button"
                onClick={() => setVariationModal({ ...variationModal, variation_type: 'addition' })}
                className={`py-2.5 rounded-xl border-2 font-extrabold cursor-pointer ${
                  variationModal.variation_type === 'addition'
                    ? 'border-amber-500 bg-amber-100 text-amber-950'
                    : 'border-stone-200 bg-white text-stone-600'
                }`}
              >
                ➕ Phát sinh TĂNG (+)
              </button>
              <button
                type="button"
                onClick={() => setVariationModal({ ...variationModal, variation_type: 'deduction' })}
                className={`py-2.5 rounded-xl border-2 font-extrabold cursor-pointer ${
                  variationModal.variation_type === 'deduction'
                    ? 'border-sky-600 bg-sky-100 text-sky-950'
                    : 'border-stone-200 bg-white text-stone-600'
                }`}
              >
                ➖ Giảm trừ (−)
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Nội dung phát sinh *</label>
                <input
                  required
                  value={variationModal.title}
                  onChange={(e) => setVariationModal({ ...variationModal, title: e.target.value })}
                  placeholder="VD: Đổi gạch lát nền cao cấp 80x80, Làm thêm mái kính sân thượng..."
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-200 font-bold"
                />
              </div>

              <div>
                <label className="font-extrabold text-stone-800 text-xs block mb-1">Số tiền (VNĐ) *</label>
                <input
                  required
                  type="number"
                  min={1000}
                  step="any"
                  value={variationModal.amount}
                  onChange={(e) => setVariationModal({ ...variationModal, amount: e.target.value })}
                  placeholder="VD: 35000000"
                  className="w-full px-4 py-3 rounded-2xl border-2 border-amber-300 bg-amber-50/40 font-extrabold text-lg tabular-nums"
                />
                {Number(variationModal.amount) > 0 && (
                  <div className="text-xs font-extrabold text-emerald-800 mt-1">
                    = {formatVndHumanWords(Number(variationModal.amount))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="font-bold text-stone-700 block mb-1">Trạng thái duyệt</label>
                  <select
                    value={variationModal.status}
                    onChange={(e) =>
                      setVariationModal({
                        ...variationModal,
                        status: e.target.value as 'pending' | 'approved' | 'rejected',
                      })
                    }
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white font-bold"
                  >
                    <option value="pending">⏳ Chờ chủ nhà duyệt</option>
                    <option value="approved">✓ Chủ nhà đã duyệt</option>
                    <option value="rejected">Không thực hiện</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-stone-700 block mb-1">Ngày ghi nhận</label>
                  <input
                    type="date"
                    required
                    value={variationModal.recorded_date}
                    onChange={(e) => setVariationModal({ ...variationModal, recorded_date: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Chi tiết quy cách / lý do</label>
                <textarea
                  rows={2}
                  value={variationModal.description}
                  onChange={(e) => setVariationModal({ ...variationModal, description: e.target.value })}
                  placeholder="Diện tích, đơn giá chênh lệch, ghi chú thỏa thuận với chủ nhà..."
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 text-xs"
                />
              </div>

              <div className="flex items-center justify-between gap-2 rounded-xl bg-stone-50 border border-stone-200 p-3">
                <span className="text-xs font-bold text-stone-700">📷 Ảnh báo giá / ảnh tin nhắn chốt</span>
                <label className="px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-stone-800 text-xs font-bold cursor-pointer inline-flex items-center gap-1">
                  {uploadingVarImg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5 text-amber-600" />}
                  <span>{uploadingVarImg ? 'Đang tải...' : variationModal.evidence_url ? 'Đổi ảnh' : 'Tải ảnh'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={uploadingVarImg}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      setUploadingVarImg(true);
                      try {
                        const up = await uploadCompanyImage(f, 'variations');
                        setVariationModal((prev) => (prev ? { ...prev, evidence_url: up.url } : prev));
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Tải ảnh thất bại.');
                      } finally {
                        setUploadingVarImg(false);
                      }
                    }}
                    className="hidden"
                  />
                </label>
              </div>
              {variationModal.evidence_url && (
                <img
                  src={resolveCompanyImageUrl(variationModal.evidence_url)}
                  alt="Chứng từ phát sinh"
                  className="w-24 h-20 rounded-xl object-cover border border-stone-200 cursor-pointer"
                  onClick={() => setLightboxUrl(resolveCompanyImageUrl(variationModal.evidence_url))}
                />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setVariationModal(null)}
                className="px-4 py-2.5 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingVariation}
                className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5"
              >
                {savingVariation && <Loader2 className="w-4 h-4 animate-spin" />}
                Lưu phát sinh
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== FULLSCREEN IMAGE LIGHTBOX ==================== */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[80] bg-stone-950/90 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxUrl(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-4 right-4 p-2.5 rounded-full bg-white/15 hover:bg-white/25 text-white cursor-pointer"
            aria-label="Đóng ảnh"
          >
            <X className="w-6 h-6" />
          </button>
          <img
            src={lightboxUrl}
            alt="Ảnh phóng to"
            className="max-w-full max-h-[88vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </div>
  );
};
