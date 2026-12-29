import React, { useCallback, useEffect, useState } from 'react';
import { Check, Crown, Edit3, Loader2, Plus, Save, ShieldCheck, Trash2, UserCheck, X } from 'lucide-react';
import { AuthUser, adminListUsers } from '../services/authApi';
import {
  adminAssignSubscription,
  adminCancelSubscription,
  adminCreatePlan,
  adminDeletePlan,
  adminUpdatePlan,
  fetchAdminPlanMatrix,
  formatVnd,
  PlanItem,
  PlanMatrixBundle,
  SubscriptionItem,
} from '../services/companyApi';

const CATEGORY_LABELS: Record<string, string> = {
  DESIGN_STUDIO_AI: '1 · Thiết kế 3D & AI',
  COMPANY_PROJECTS: '2 · Quản lý Công trình & Tiến độ',
  COMPANY_FINANCE_CRM: '3 · Tài chính & Danh bạ',
  COMPANY_CATALOG_PRICING: '4 · Kho Đơn giá & Vật phẩm Công ty',
};

const ROLE_DISPLAY: Record<string, string> = {
  ADMIN: 'Quản trị viên',
  COMPANY_ADMIN: 'Công ty / Nhà thầu',
  USER: 'Chủ nhà',
};

export const AdminPlanMatrixTab: React.FC = () => {
  const [bundle, setBundle] = useState<PlanMatrixBundle | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [subView, setSubView] = useState<'matrix' | 'subscriptions'>('matrix');
  const [roleFilter, setRoleFilter] = useState<'all' | 'COMPANY_ADMIN' | 'USER'>('all');

  // Draft edits per plan (inline matrix quick save)
  const [draftPlans, setDraftPlans] = useState<Record<string, PlanItem>>({});
  const [savingPlanId, setSavingPlanId] = useState<string | null>(null);

  // Create/Edit plan modal
  const [editingPlanModal, setEditingPlanModal] = useState<Partial<PlanItem> | null>(null);
  const [savingModal, setSavingModal] = useState(false);

  // Assign subscription modal
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignPlanId, setAssignPlanId] = useState('');
  const [assignMonths, setAssignMonths] = useState<string>('12');
  const [assignCustomQuotas, setAssignCustomQuotas] = useState<Record<string, string>>({});
  const [assignExtraFeatures, setAssignExtraFeatures] = useState<string[]>([]);
  const [assignBlockedFeatures, setAssignBlockedFeatures] = useState<string[]>([]);
  const [assignNote, setAssignNote] = useState('');
  const [savingAssign, setSavingAssign] = useState(false);

  const showNotice = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((p) => (p === msg ? null : p)), 3200);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [mat, uList] = await Promise.all([
        fetchAdminPlanMatrix('all'),
        adminListUsers('all', ''),
      ]);
      setBundle(mat);
      setUsers(uList);
      const nextDrafts: Record<string, PlanItem> = {};
      mat.plans.forEach((p) => {
        nextDrafts[p.id] = { ...p, features: [...p.features], quotas: { ...p.quotas } };
      });
      setDraftPlans(nextDrafts);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được cấu hình Ma trận Gói dịch vụ.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const toggleMatrixFeature = (planId: string, featureKey: string) => {
    setDraftPlans((prev) => {
      const cur = prev[planId];
      if (!cur) return prev;
      const has = cur.features.includes(featureKey);
      const nextFeatures = has
        ? cur.features.filter((k) => k !== featureKey)
        : [...cur.features, featureKey];
      return { ...prev, [planId]: { ...cur, features: nextFeatures } };
    });
  };

  const updateMatrixQuota = (planId: string, quotaKey: string, val: number) => {
    setDraftPlans((prev) => {
      const cur = prev[planId];
      if (!cur) return prev;
      return {
        ...prev,
        [planId]: {
          ...cur,
          quotas: { ...cur.quotas, [quotaKey]: Number.isNaN(val) ? 0 : val },
        },
      };
    });
  };

  const handleSaveSinglePlan = async (planId: string) => {
    const draft = draftPlans[planId];
    if (!draft) return;
    setSavingPlanId(planId);
    try {
      await adminUpdatePlan(planId, draft);
      showNotice(`✓ Đã lưu Ma trận cho gói "${draft.name}"!`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Lưu gói thất bại.');
    } finally {
      setSavingPlanId(null);
    }
  };

  const handleSavePlanModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlanModal) return;
    setSavingModal(true);
    try {
      if (editingPlanModal.id) {
        await adminUpdatePlan(editingPlanModal.id, editingPlanModal);
        showNotice(`✓ Đã cập nhật gói "${editingPlanModal.name}"!`);
      } else {
        await adminCreatePlan(editingPlanModal);
        showNotice(`✓ Đã tạo gói mới "${editingPlanModal.name}"!`);
      }
      setEditingPlanModal(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu gói thất bại.');
    } finally {
      setSavingModal(false);
    }
  };

  const handleDeletePlan = async (plan: PlanItem) => {
    if (!window.confirm(`Xóa gói "${plan.name}" (${plan.code})?`)) return;
    try {
      await adminDeletePlan(plan.id);
      showNotice(`Đã xóa gói "${plan.name}".`);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xóa gói.');
    }
  };

  const openAssignModalForUser = (existingSub?: SubscriptionItem) => {
    if (existingSub) {
      setAssignUserId(existingSub.user_id);
      setAssignPlanId(existingSub.plan_id);
      setAssignMonths(existingSub.end_date ? '12' : '0');
      const cq: Record<string, string> = {};
      Object.entries(existingSub.custom_quotas || {}).forEach(([k, v]) => {
        cq[k] = String(v);
      });
      setAssignCustomQuotas(cq);
      setAssignExtraFeatures([...(existingSub.extra_features || [])]);
      setAssignBlockedFeatures([...(existingSub.blocked_features || [])]);
      setAssignNote(existingSub.admin_note || '');
    } else {
      const firstCompany = users.find((u) => u.role === 'COMPANY_ADMIN') || users[0];
      const firstCompanyPlan =
        bundle?.plans.find((p) => p.target_role === 'COMPANY_ADMIN') || bundle?.plans[0];
      setAssignUserId(firstCompany?.id || '');
      setAssignPlanId(firstCompanyPlan?.id || '');
      setAssignMonths('12');
      setAssignCustomQuotas({});
      setAssignExtraFeatures([]);
      setAssignBlockedFeatures([]);
      setAssignNote('');
    }
    setAssignModalOpen(true);
  };

  const handleConfirmAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignUserId || !assignPlanId) return;
    setSavingAssign(true);
    try {
      const parsedQuotas: Record<string, number> = {};
      Object.entries(assignCustomQuotas).forEach(([k, v]) => {
        if (v.trim() !== '') {
          const num = Number(v);
          if (!Number.isNaN(num)) parsedQuotas[k] = num;
        }
      });
      const dur = Number(assignMonths);
      await adminAssignSubscription({
        user_id: assignUserId,
        plan_id: assignPlanId,
        status: 'ACTIVE',
        duration_months: Number.isNaN(dur) || dur <= 0 ? null : dur,
        custom_quotas: parsedQuotas,
        extra_features: assignExtraFeatures,
        blocked_features: assignBlockedFeatures,
        admin_note: assignNote.trim() || undefined,
      });
      setAssignModalOpen(false);
      showNotice('✓ Đã gán gói & cập nhật phân quyền thành công!');
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gán gói thất bại.');
    } finally {
      setSavingAssign(false);
    }
  };

  if (loading && !bundle) {
    return (
      <div className="bg-white rounded-2xl border border-stone-200 p-10 text-center text-stone-500 flex items-center justify-center gap-2 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
        Đang tải Ma trận Gói dịch vụ &amp; Phân quyền...
      </div>
    );
  }

  const visiblePlans = (bundle?.plans || []).filter(
    (p) => roleFilter === 'all' || p.target_role === roleFilter
  );

  const categoriesOrder = [
    'DESIGN_STUDIO_AI',
    'COMPANY_PROJECTS',
    'COMPANY_FINANCE_CRM',
    'COMPANY_CATALOG_PRICING',
  ];

  return (
    <div className="space-y-4">
      {toast && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs font-bold text-emerald-800">
          {toast}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-red-50 border border-red-200 px-4 py-2.5 text-xs font-semibold text-red-700 flex items-center justify-between">
          <span>⚠️ {error}</span>
          <button type="button" onClick={() => setError(null)} className="text-red-500 cursor-pointer">
            ✕
          </button>
        </div>
      )}

      {/* Sub-navigation bar */}
      <div className="bg-white rounded-2xl border border-stone-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('matrix')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              subView === 'matrix'
                ? 'bg-stone-900 text-white'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
            }`}
          >
            <Crown className="w-3.5 h-3.5 text-amber-400" />
            Ma trận Gói &amp; Tính năng ({bundle?.plans.length || 0})
          </button>
          <button
            type="button"
            onClick={() => setSubView('subscriptions')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
              subView === 'subscriptions'
                ? 'bg-stone-900 text-white'
                : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
            }`}
          >
            <UserCheck className="w-3.5 h-3.5 text-emerald-400" />
            Gán gói cho Công ty / Tài khoản ({bundle?.subscriptions.length || 0})
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subView === 'matrix' ? (
            <>
              <select
                value={roleFilter}
                onChange={(e) => setRoleFilter(e.target.value as 'all' | 'COMPANY_ADMIN' | 'USER')}
                className="px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-semibold bg-white"
              >
                <option value="all">Tất cả đối tượng</option>
                <option value="COMPANY_ADMIN">Chỉ gói Công ty / Nhà thầu</option>
                <option value="USER">Chỉ gói Chủ nhà cá nhân</option>
              </select>
              <button
                type="button"
                onClick={() =>
                  setEditingPlanModal({
                    code: 'COMPANY_CUSTOM',
                    name: 'Gói Công ty mới',
                    description: '',
                    target_role: 'COMPANY_ADMIN',
                    billing_cycle: 'MONTHLY',
                    price: 990000,
                    yearly_discount_percent: 15,
                    features: ['ai_house_generator', 'project_management', 'milestone_smart_timeline', 'my_contacts_crm', 'project_finance_ledger'],
                    quotas: {
                      max_designs: 50,
                      max_projects: 10,
                      max_contacts: 200,
                      daily_ai_renders: 20,
                      max_custom_pricing_items: 30,
                      max_custom_catalog_items: 20,
                    },
                    is_active: true,
                    is_featured: false,
                    order_index: (bundle?.plans.length || 0) + 10,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold cursor-pointer shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Tạo gói mới
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => openAssignModalForUser()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold cursor-pointer shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              Gán gói / Ghi đè hạn mức cho Tài khoản
            </button>
          )}
        </div>
      </div>

      {/* VIEW 1: FEATURE & QUOTA MATRIX */}
      {subView === 'matrix' && bundle && (
        <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
          <div className="px-4 py-3 bg-amber-50/70 border-b border-amber-200/80 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2">
            <span>
              💡 <strong>Hướng dẫn:</strong> Tick trực tiếp các ô tính năng và nhập hạn mức (<strong>-1 = Không giới hạn</strong>), sau đó bấm <strong>Lưu gói</strong> ở đầu mỗi cột.
            </span>
            <span className="text-[11px] font-semibold text-amber-800">
              Áp dụng ngay cho toàn bộ tài khoản thuộc gói
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-stone-50 border-b border-stone-200 align-top">
                  <th className="p-3.5 min-w-[270px] sticky left-0 z-10 bg-stone-50 border-r border-stone-200">
                    <div className="font-extrabold text-stone-900 text-sm">Tính năng &amp; Hạn mức</div>
                    <div className="text-[11px] text-stone-500 font-normal mt-0.5">
                      Cấu hình chi tiết quyền cho từng gói
                    </div>
                  </th>
                  {visiblePlans.map((plan) => {
                    const draft = draftPlans[plan.id] || plan;
                    const isDirty =
                      JSON.stringify(draft.features) !== JSON.stringify(plan.features) ||
                      JSON.stringify(draft.quotas) !== JSON.stringify(plan.quotas);
                    return (
                      <th
                        key={plan.id}
                        className="p-3 min-w-[185px] border-r border-stone-200 last:border-r-0 align-top"
                      >
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                plan.target_role === 'COMPANY_ADMIN'
                                  ? 'bg-amber-100 text-amber-900'
                                  : 'bg-sky-100 text-sky-800'
                              }`}
                            >
                              {plan.target_role === 'COMPANY_ADMIN' ? 'CÔNG TY' : 'CHỦ NHÀ'}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setEditingPlanModal({ ...draft })}
                                title="Sửa tên, giá, mô tả gói"
                                className="p-1 rounded-lg hover:bg-stone-200 text-stone-600 cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeletePlan(plan)}
                                title="Xóa gói"
                                className="p-1 rounded-lg hover:bg-red-100 text-red-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="font-extrabold text-stone-900 text-xs leading-snug">
                            {plan.name}
                          </div>
                          <div className="text-[11px] font-mono text-stone-500">{plan.code}</div>
                          <div className="text-xs font-extrabold text-amber-700">
                            {plan.price > 0 ? `${formatVnd(plan.price)} / tháng` : 'Miễn phí'}
                          </div>
                          <div className="text-[10px] text-stone-500">
                            Đang gán: <strong>{plan.active_subscribers_count}</strong> tài khoản
                          </div>
                          <button
                            type="button"
                            disabled={savingPlanId === plan.id}
                            onClick={() => handleSaveSinglePlan(plan.id)}
                            className={`w-full mt-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer transition-all ${
                              isDirty
                                ? 'bg-amber-500 hover:bg-amber-600 text-stone-950 shadow-xs ring-2 ring-amber-300'
                                : 'bg-stone-900 hover:bg-stone-800 text-white'
                            }`}
                          >
                            {savingPlanId === plan.id ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Save className="w-3 h-3" />
                            )}
                            {isDirty ? 'Lưu thay đổi*' : 'Lưu gói'}
                          </button>
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              <tbody>
                {/* SECTION A: QUOTAS */}
                <tr className="bg-amber-50/90 border-b border-amber-200">
                  <td
                    colSpan={visiblePlans.length + 1}
                    className="px-3.5 py-2 font-extrabold text-amber-950 text-xs uppercase tracking-wide"
                  >
                    📊 Hạn mức số lượng (Nhập -1 = Không giới hạn · 0 = Không cho tạo)
                  </td>
                </tr>
                {bundle.quota_catalog.map((qItem) => (
                  <tr key={qItem.key} className="border-b border-stone-100 hover:bg-stone-50/70">
                    <td className="p-3 sticky left-0 bg-white border-r border-stone-200">
                      <div className="font-bold text-stone-900">{qItem.name}</div>
                      <div className="text-[10px] text-stone-500">{qItem.description}</div>
                    </td>
                    {visiblePlans.map((plan) => {
                      const draft = draftPlans[plan.id] || plan;
                      const val = draft.quotas?.[qItem.key] ?? 0;
                      return (
                        <td
                          key={plan.id}
                          className="p-2.5 border-r border-stone-100 last:border-r-0 text-center"
                        >
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              value={val}
                              min={-1}
                              onChange={(e) =>
                                updateMatrixQuota(plan.id, qItem.key, Number(e.target.value))
                              }
                              className={`w-20 px-2 py-1.5 rounded-lg border text-center text-xs font-extrabold tabular-nums focus:outline-none focus:border-amber-500 ${
                                val === -1
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : val === 0
                                  ? 'border-stone-200 bg-stone-50 text-stone-400'
                                  : 'border-stone-300 bg-white text-stone-900'
                              }`}
                            />
                            <span className="text-[10px] text-stone-500">
                              {val === -1 ? '∞' : qItem.unit}
                            </span>
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                ))}

                {/* SECTION B: FEATURES BY CATEGORY */}
                {categoriesOrder.map((catKey) => {
                  const catFeatures = bundle.feature_catalog.filter((f) => f.category === catKey);
                  if (catFeatures.length === 0) return null;
                  return (
                    <React.Fragment key={catKey}>
                      <tr className="bg-stone-100/90 border-b border-stone-200">
                        <td
                          colSpan={visiblePlans.length + 1}
                          className="px-3.5 py-2 font-extrabold text-stone-800 text-xs"
                        >
                          {CATEGORY_LABELS[catKey] || catKey}
                        </td>
                      </tr>
                      {catFeatures.map((feat) => (
                        <tr
                          key={feat.key}
                          className="border-b border-stone-100 hover:bg-stone-50/70"
                        >
                          <td className="p-3 sticky left-0 bg-white border-r border-stone-200">
                            <div className="font-semibold text-stone-900">{feat.name}</div>
                            <div className="text-[10px] text-stone-500 leading-snug mt-0.5">
                              {feat.description}
                            </div>
                          </td>
                          {visiblePlans.map((plan) => {
                            const draft = draftPlans[plan.id] || plan;
                            const enabled = draft.features.includes(feat.key);
                            return (
                              <td
                                key={plan.id}
                                className="p-2.5 border-r border-stone-100 last:border-r-0 text-center"
                              >
                                <button
                                  type="button"
                                  onClick={() => toggleMatrixFeature(plan.id, feat.key)}
                                  className={`w-8 h-8 rounded-xl inline-flex items-center justify-center border-2 transition-all cursor-pointer ${
                                    enabled
                                      ? 'bg-emerald-500 border-emerald-600 text-white shadow-2xs'
                                      : 'bg-white border-stone-300 text-stone-300 hover:border-stone-400'
                                  }`}
                                  title={enabled ? 'Đang bật — bấm để tắt' : 'Đang tắt — bấm để bật'}
                                >
                                  {enabled ? <Check className="w-4 h-4 stroke-[3]" /> : '—'}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* VIEW 2: ASSIGNED SUBSCRIPTIONS */}
      {subView === 'subscriptions' && bundle && (
        <div className="bg-white rounded-2xl border border-stone-200 shadow-xs overflow-hidden">
          <div className="p-4 border-b border-stone-100 flex items-center justify-between">
            <div>
              <h3 className="font-bold text-sm text-stone-900">
                Danh sách Công ty &amp; Tài khoản đã gán gói riêng
              </h3>
              <p className="text-[11px] text-stone-500">
                Tài khoản chưa gán gói riêng sẽ tự động áp dụng gói mặc định theo loại tài khoản.
              </p>
            </div>
          </div>
          {bundle.subscriptions.length === 0 ? (
            <div className="p-10 text-center text-stone-500 text-xs space-y-2">
              <ShieldCheck className="w-10 h-10 mx-auto text-stone-300" />
              <div className="font-semibold text-stone-700">Chưa có tài khoản nào được gán gói thủ công</div>
              <p>Bấm &ldquo;Gán gói / Ghi đè hạn mức cho Tài khoản&rdquo; ở góc trên để cấp gói Pro/Enterprise hoặc hạn mức riêng cho từng Company Admin.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-stone-50 border-b border-stone-200 text-stone-600">
                  <tr>
                    <th className="p-3">Tài khoản / Công ty</th>
                    <th className="p-3">Gói đang áp dụng</th>
                    <th className="p-3">Hạn mức hiệu lực</th>
                    <th className="p-3">Thời hạn</th>
                    <th className="p-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {bundle.subscriptions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-stone-50/70">
                      <td className="p-3">
                        <div className="font-bold text-stone-900">{sub.user_name}</div>
                        <div className="text-[11px] text-stone-500">
                          {sub.user_email} · <span className="font-semibold">{ROLE_DISPLAY[sub.user_role] || sub.user_role}</span>
                          {sub.user_company_name ? ` · ${sub.user_company_name}` : ''}
                        </div>
                        {sub.admin_note && (
                          <div className="text-[10px] text-amber-800 mt-0.5">📝 {sub.admin_note}</div>
                        )}
                      </td>
                      <td className="p-3">
                        <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-950 font-bold text-[11px]">
                          {sub.plan_name}
                        </span>
                        <div className="text-[10px] text-stone-500 mt-1">
                          {sub.effective_features.length} tính năng mở
                          {sub.extra_features.length > 0 && ` (+${sub.extra_features.length} mở thêm)`}
                          {sub.blocked_features.length > 0 && ` (-${sub.blocked_features.length} khóa)`}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1.5 text-[11px]">
                          <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-800">
                            Công trình:{' '}
                            <strong>
                              {sub.effective_quotas.max_projects === -1 ? '∞' : sub.effective_quotas.max_projects ?? 0}
                            </strong>
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-800">
                            Thiết kế:{' '}
                            <strong>
                              {sub.effective_quotas.max_designs === -1 ? '∞' : sub.effective_quotas.max_designs ?? 0}
                            </strong>
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-800">
                            Danh bạ:{' '}
                            <strong>
                              {sub.effective_quotas.max_contacts === -1 ? '∞' : sub.effective_quotas.max_contacts ?? 0}
                            </strong>
                          </span>
                        </div>
                      </td>
                      <td className="p-3 text-[11px] text-stone-600">
                        {sub.end_date
                          ? `Đến ${new Date(sub.end_date).toLocaleDateString('vi-VN')}`
                          : 'Không thời hạn'}
                      </td>
                      <td className="p-3 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openAssignModalForUser(sub)}
                          className="px-2.5 py-1 rounded-lg bg-stone-900 hover:bg-stone-800 text-white font-semibold cursor-pointer"
                        >
                          Chỉnh sửa
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (!window.confirm(`Hủy gói riêng của ${sub.user_name}?`)) return;
                            await adminCancelSubscription(sub.id);
                            showNotice('Đã hủy gói riêng.');
                            await loadData();
                          }}
                          className="px-2.5 py-1 rounded-lg bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 font-semibold cursor-pointer"
                        >
                          Thu hồi
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CREATE / EDIT PLAN */}
      {editingPlanModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePlanModal}
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-stone-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-stone-900">
                {editingPlanModal.id ? 'Chỉnh sửa thông tin gói' : 'Tạo gói dịch vụ mới'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingPlanModal(null)}
                className="p-1.5 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-stone-700 block mb-1">Mã gói</label>
                <input
                  required
                  value={editingPlanModal.code || ''}
                  onChange={(e) => setEditingPlanModal({ ...editingPlanModal, code: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 font-mono"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700 block mb-1">Đối tượng sử dụng</label>
                <select
                  value={editingPlanModal.target_role || 'COMPANY_ADMIN'}
                  onChange={(e) =>
                    setEditingPlanModal({ ...editingPlanModal, target_role: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white"
                >
                  <option value="COMPANY_ADMIN">Công ty / Nhà thầu</option>
                  <option value="USER">Chủ nhà cá nhân</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="font-bold text-stone-700 block mb-1">Tên gói hiển thị</label>
                <input
                  required
                  value={editingPlanModal.name || ''}
                  onChange={(e) => setEditingPlanModal({ ...editingPlanModal, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700 block mb-1">Giá gói (VNĐ/tháng)</label>
                <input
                  type="number"
                  min={0}
                  value={editingPlanModal.price ?? 0}
                  onChange={(e) =>
                    setEditingPlanModal({ ...editingPlanModal, price: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-300"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700 block mb-1">Chu kỳ</label>
                <select
                  value={editingPlanModal.billing_cycle || 'MONTHLY'}
                  onChange={(e) =>
                    setEditingPlanModal({ ...editingPlanModal, billing_cycle: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white"
                >
                  <option value="MONTHLY">Hàng tháng</option>
                  <option value="YEARLY">Hàng năm</option>
                  <option value="LIFETIME">Không thời hạn</option>
                </select>
              </div>
              <div className="col-span-2">
                <label className="font-bold text-stone-700 block mb-1">Mô tả gói</label>
                <textarea
                  rows={2}
                  value={editingPlanModal.description || ''}
                  onChange={(e) =>
                    setEditingPlanModal({ ...editingPlanModal, description: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-stone-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingPlanModal(null)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingModal}
                className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                {savingModal && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Lưu gói
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL: ASSIGN SUBSCRIPTION + CUSTOM QUOTAS / FEATURE OVERRIDES */}
      {assignModalOpen && bundle && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleConfirmAssign}
            className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-stone-200 space-y-4 my-auto max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-base text-stone-900">
                  Gán gói &amp; Tùy chỉnh Hạn mức riêng cho Tài khoản / Công ty
                </h3>
                <p className="text-[11px] text-stone-500">
                  Hỗ trợ ghi đè riêng số lượng Công trình, Thiết kế hoặc bật/tắt từng tính năng cho từng khách hàng VIP.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-bold text-stone-700 block mb-1">Chọn Tài khoản / Công ty</label>
                <select
                  required
                  value={assignUserId}
                  onChange={(e) => setAssignUserId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white"
                >
                  {users.map((u) => (
                    <option key={u.id} value={u.id}>
                      [{ROLE_DISPLAY[u.role] || u.role}] {u.full_name} {u.company_name ? `(${u.company_name})` : ''} — {u.email}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-stone-700 block mb-1">Gói dịch vụ chính</label>
                <select
                  required
                  value={assignPlanId}
                  onChange={(e) => setAssignPlanId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300 bg-white"
                >
                  {bundle.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      [{ROLE_DISPLAY[p.target_role] || p.target_role}] {p.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-stone-700 block mb-1">Thời hạn (tháng — nhập 0 = Vĩnh viễn)</label>
                <input
                  type="number"
                  min={0}
                  value={assignMonths}
                  onChange={(e) => setAssignMonths(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-300"
                />
              </div>

              <div>
                <label className="font-bold text-stone-700 block mb-1">Ghi chú của Admin</label>
                <input
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  placeholder="VD: Đối tác chiến lược Q4..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-300"
                />
              </div>
            </div>

            {/* Custom Quotas Override */}
            <div className="rounded-2xl bg-stone-50 border border-stone-200 p-3.5 space-y-2">
              <div className="text-xs font-bold text-stone-800">
                Ghi đè hạn mức riêng (bỏ trống = lấy theo mặc định của gói, nhập -1 = không giới hạn)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                {bundle.quota_catalog.map((q) => (
                  <div key={q.key}>
                    <label className="text-[11px] font-semibold text-stone-600 block mb-0.5 truncate">
                      {q.name}
                    </label>
                    <input
                      type="number"
                      min={-1}
                      placeholder="Theo gói"
                      value={assignCustomQuotas[q.key] ?? ''}
                      onChange={(e) =>
                        setAssignCustomQuotas((prev) => ({ ...prev, [q.key]: e.target.value }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg border border-stone-300 bg-white text-xs font-bold"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Extra / Blocked Feature overrides */}
            <div className="rounded-2xl bg-amber-50/50 border border-amber-200/80 p-3.5 space-y-2">
              <div className="text-xs font-bold text-amber-950">
                Mở thêm tính năng đặc biệt ngoài gói
              </div>
              <div className="flex flex-wrap gap-1.5">
                {bundle.feature_catalog.map((f) => {
                  const on = assignExtraFeatures.includes(f.key);
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() =>
                        setAssignExtraFeatures((prev) =>
                          on ? prev.filter((k) => k !== f.key) : [...prev, f.key]
                        )
                      }
                      className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors ${
                        on
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-white text-stone-600 border-stone-300 hover:border-stone-500'
                      }`}
                    >
                      {on ? '✓ ' : '+ '}
                      {f.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setAssignModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingAssign}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
              >
                {savingAssign && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Lưu phân quyền gói
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
