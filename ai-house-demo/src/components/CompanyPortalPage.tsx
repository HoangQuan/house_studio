import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Building2,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  ChevronRight,
  Crown,
  Edit3,
  Eye,
  HardHat,
  LayoutDashboard,
  Link2,
  Loader2,
  LogOut,
  Package,
  Phone,
  Plus,
  Search,
  Shield,
  Trash2,
  Truck,
  Upload,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  AuthUser,
  consumePendingContractorWelcome,
  ContractorTrialWelcomePayload,
} from '../services/authApi';
import { invalidatePublicCatalogCache } from '../services/backendApi';
import {
  COMPANY_ASSET_CATEGORY_LABELS,
  COMPANY_ASSET_TYPE_LABELS,
  CompanyCatalogAssetRow,
  CompanyCatalogListResponse,
  CompanyDashboardData,
  CompanyPricingListResponse,
  CompanyPricingRow,
  ConstructionProjectDetail,
  ConstructionProjectSummary,
  CONTRACT_TYPE_LABELS,
  createCompanyCatalogAsset,
  createCompanyContact,
  createCompanyPricing,
  createCompanyProject,
  deleteCompanyCatalogAsset,
  deleteCompanyContact,
  deleteCompanyPricing,
  deleteCompanyProject,
  DesignPickerItem,
  FACADE_BASE_STYLE_OPTIONS,
  FACADE_CLADDING_OPTIONS,
  FACADE_COLUMN_OPTIONS,
  FACADE_RAILING_OPTIONS,
  FACADE_SHADING_OPTIONS,
  fetchCompanyCatalog,
  fetchCompanyContacts,
  fetchCompanyDashboard,
  fetchCompanyPricing,
  fetchCompanyProjects,
  fetchDesignPicker,
  fetchProjectDetail,
  formatDateVN,
  formatPlanExpiryLabel,
  formatPricingValue,
  formatVnd,
  formatVndHumanWords,
  getDefaultMilestonePreview,
  MyContactItem,
  PHASE_LABELS,
  PRICING_CATEGORY_LABELS,
  PROJECT_STATUS_LABELS,
  resolveCompanyImageUrl,
  resolveDesignPickerLink,
  searchRegisteredUsers,
  updateCompanyCatalogAsset,
  updateCompanyContact,
  updateCompanyPricing,
  updateCompanyProject,
  uploadCompanyCatalogAssetFile,
  UserSearchCandidate,
} from '../services/companyApi';
import { AdminAsset3DPreviewModal, AdminPreviewableAsset } from './AdminAsset3DPreviewModal';
import { CompanyProjectDetailView } from './CompanyProjectDetailView';

interface CompanyPortalPageProps {
  currentUser: AuthUser | null;
  onBackHome: () => void;
  onOpenStudio: () => void;
  onOpenAdmin: () => void;
  onOpenDesign3D: (designId: string) => void;
  onOpenLogin: () => void;
  onLogout: () => void;
}

type CompanyTab = 'dashboard' | 'projects' | 'contacts' | 'pricing' | 'catalog';

const todayIso = () => new Date().toISOString().slice(0, 10);
const addMonthsIso = (months: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
};

export const CompanyPortalPage: React.FC<CompanyPortalPageProps> = ({
  currentUser,
  onBackHome,
  onOpenStudio,
  onOpenAdmin,
  onOpenDesign3D,
  onOpenLogin,
  onLogout,
}) => {
  const [tab, setTab] = useState<CompanyTab>('dashboard');
  const [dashboard, setDashboard] = useState<CompanyDashboardData | null>(null);
  const [projects, setProjects] = useState<ConstructionProjectSummary[]>([]);
  const [selectedProject, setSelectedProject] = useState<ConstructionProjectDetail | null>(null);
  const [contacts, setContacts] = useState<MyContactItem[]>([]);
  const [pricingData, setPricingData] = useState<CompanyPricingListResponse | null>(null);
  const [catalogData, setCatalogData] = useState<CompanyCatalogListResponse | null>(null);
  const [designsPicker, setDesignsPicker] = useState<DesignPickerItem[]>([]);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [projectSearch, setProjectSearch] = useState('');
  const [projectStatusFilter, setProjectStatusFilter] = useState('all');
  const [contactRoleFilter, setContactRoleFilter] = useState<'all' | 'customer' | 'supplier' | 'subcontractor'>('all');
  const [contactSearch, setContactSearch] = useState('');
  const [pricingCatFilter, setPricingCatFilter] = useState<string>('all');
  const [catalogTypeFilter, setCatalogTypeFilter] = useState<string>('all');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [previewAsset, setPreviewAsset] = useState<AdminPreviewableAsset | null>(null);
  const [welcomeTrialModal, setWelcomeTrialModal] = useState<ContractorTrialWelcomePayload | null>(() =>
    consumePendingContractorWelcome()
  );

  useEffect(() => {
    const onTrialWelcome = () => {
      const pending = consumePendingContractorWelcome();
      if (pending) setWelcomeTrialModal(pending);
    };
    window.addEventListener('ngoinhaso:contractor-trial-welcome', onTrialWelcome);
    return () => window.removeEventListener('ngoinhaso:contractor-trial-welcome', onTrialWelcome);
  }, []);

  // Project Create / Edit Modal
  const [projectModal, setProjectModal] = useState<{
    id?: string;
    name: string;
    customer_contact_id: string;
    design_id: string;
    design_url: string;
    site_address: string;
    land_area_m2: string;
    total_floor_area_m2: string;
    floors: number;
    contract_type: string;
    start_date: string;
    expected_end_date: string;
    contract_value: string;
    estimated_cost: string;
    site_manager_name: string;
    site_manager_phone: string;
    notes: string;
    suppliers: Array<{ contact_id: string; supply_scope: string }>;
    auto_generate_milestones: boolean;
    excluded_milestone_codes: string[];
  } | null>(null);
  const [savingProject, setSavingProject] = useState(false);
  const [resolvedExternalDesign, setResolvedExternalDesign] = useState<DesignPickerItem | null>(null);
  const [resolvingDesignLink, setResolvingDesignLink] = useState(false);
  const [autoFilledSnapshot, setAutoFilledSnapshot] = useState<{
    designId: string;
    name: string;
    contractValue: string;
    estimatedCost: string;
  } | null>(null);

  // Quick inline creation inside Project Modal (Customer or Supplier without leaving the form!)
  const [inlineQuickContactMode, setInlineQuickContactMode] = useState<'customer' | 'supplier' | null>(null);
  const [inlineQuickName, setInlineQuickName] = useState('');
  const [inlineQuickPhone, setInlineQuickPhone] = useState('');
  const [inlineQuickSpecialty, setInlineQuickSpecialty] = useState('');
  const [savingInlineContact, setSavingInlineContact] = useState(false);

  // Full Contact Modal (supports Guest OR Link to Registered User)
  const [contactModal, setContactModal] = useState<{
    id?: string;
    contact_type: 'guest' | 'linked_user';
    contact_role: 'customer' | 'supplier' | 'subcontractor';
    user_id: string;
    linked_user_label: string;
    full_name: string;
    phone_number: string;
    email: string;
    address: string;
    company_name: string;
    specialty: string;
    tax_code: string;
    notes: string;
  } | null>(null);
  const [userSearchText, setUserSearchText] = useState('');
  const [userCandidates, setUserCandidates] = useState<UserSearchCandidate[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [savingContact, setSavingContact] = useState(false);

  // Company Custom Pricing Modal
  const [pricingModal, setPricingModal] = useState<{
    id?: string;
    code: string;
    name: string;
    category: string;
    unit: string;
    unit_price: string;
    coverage_rate: string;
    description: string;
    isOverrideFromSystem?: boolean;
  } | null>(null);
  const [savingPricing, setSavingPricing] = useState(false);

  // Company Custom Catalog Asset Modal (Đợt 3)
  const [catalogModal, setCatalogModal] = useState<{
    id?: string;
    override_slug?: string | null;
    asset_type: string;
    category: string;
    kind: string;
    name: string;
    description: string;
    icon: string;
    thumbnail_url: string;
    default_color: string;
    pricing_material_id: string;
    unit_price: string;
    model_url: string;
    facade_base_style: string;
    facade_railing_style: string;
    facade_shading_type: string;
    facade_cladding_material: string;
    facade_column_style: string;
    facade_has_led_trim: boolean;
    facade_has_planter_box: boolean;
    facade_short_label: string;
    extra_metadata: Record<string, unknown>;
  } | null>(null);
  const [savingCatalog, setSavingCatalog] = useState(false);
  const [uploadingCatalogFile, setUploadingCatalogFile] = useState(false);

  const isAuthorized = Boolean(
    currentUser && (currentUser.role === 'ADMIN' || currentUser.role === 'COMPANY_ADMIN')
  );

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((p) => (p === msg ? null : p)), 3400);
  };

  const loadAllBase = useCallback(async () => {
    if (!isAuthorized) return;
    setLoading(true);
    setError(null);
    try {
      const [dash, projList, contactList, pricing, catalog, designs] = await Promise.all([
        fetchCompanyDashboard(),
        fetchCompanyProjects('all', ''),
        fetchCompanyContacts('all', ''),
        fetchCompanyPricing(),
        fetchCompanyCatalog(),
        fetchDesignPicker(''),
      ]);
      setDashboard(dash);
      setProjects(projList);
      setContacts(contactList);
      setPricingData(pricing);
      setCatalogData(catalog);
      setDesignsPicker(designs);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không tải được dữ liệu quản lý công ty.');
    } finally {
      setLoading(false);
    }
  }, [isAuthorized]);

  useEffect(() => {
    void loadAllBase();
  }, [loadAllBase]);

  const openProjectById = async (projectId: string) => {
    setLoading(true);
    setError(null);
    try {
      const detail = await fetchProjectDetail(projectId);
      setSelectedProject(detail);
      setTab('projects');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Không mở được chi tiết công trình.');
    } finally {
      setLoading(false);
    }
  };

  const refreshSelectedProject = async () => {
    if (!selectedProject) return;
    const [detail, dash, projList] = await Promise.all([
      fetchProjectDetail(selectedProject.id),
      fetchCompanyDashboard(),
      fetchCompanyProjects('all', ''),
    ]);
    setSelectedProject(detail);
    setDashboard(dash);
    setProjects(projList);
  };

  const customerContacts = useMemo(
    () => contacts.filter((c) => c.contact_role === 'customer'),
    [contacts]
  );
  const supplierContacts = useMemo(
    () => contacts.filter((c) => c.contact_role === 'supplier' || c.contact_role === 'subcontractor'),
    [contacts]
  );

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase();
    return projects.filter((p) => {
      if (projectStatusFilter !== 'all' && p.status !== projectStatusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.code.toLowerCase().includes(q) ||
        (p.customer_name || '').toLowerCase().includes(q) ||
        (p.site_address || '').toLowerCase().includes(q)
      );
    });
  }, [projects, projectSearch, projectStatusFilter]);

  const filteredContacts = useMemo(() => {
    const q = contactSearch.trim().toLowerCase();
    return contacts.filter((c) => {
      if (contactRoleFilter !== 'all' && c.contact_role !== contactRoleFilter) return false;
      if (!q) return true;
      return (
        c.full_name.toLowerCase().includes(q) ||
        (c.phone_number || '').toLowerCase().includes(q) ||
        (c.email || '').toLowerCase().includes(q) ||
        (c.company_name || '').toLowerCase().includes(q) ||
        (c.specialty || '').toLowerCase().includes(q)
      );
    });
  }, [contacts, contactRoleFilter, contactSearch]);

  const openNewProjectModal = () => {
    setInlineQuickContactMode(null);
    setResolvedExternalDesign(null);
    setAutoFilledSnapshot(null);
    setProjectModal({
      name: '',
      customer_contact_id: '',
      design_id: '',
      design_url: '',
      site_address: '',
      land_area_m2: '',
      total_floor_area_m2: '',
      floors: 3,
      contract_type: 'turnkey',
      start_date: todayIso(),
      expected_end_date: addMonthsIso(5),
      contract_value: '',
      estimated_cost: '',
      site_manager_name: currentUser?.full_name || '',
      site_manager_phone: currentUser?.phone_number || '',
      notes: '',
      suppliers: [],
      auto_generate_milestones: true,
      excluded_milestone_codes: [],
    });
  };

  const openEditProjectModal = (p: ConstructionProjectDetail) => {
    setInlineQuickContactMode(null);
    setResolvedExternalDesign(null);
    setAutoFilledSnapshot(null);
    setProjectModal({
      id: p.id,
      name: p.name,
      customer_contact_id: p.customer_contact_id || '',
      design_id: p.design_id || '',
      design_url: p.design_url || (p.design_id ? `${window.location.origin}/design/${p.design_id}` : ''),
      site_address: p.site_address || '',
      land_area_m2: p.land_area_m2 != null ? String(p.land_area_m2) : '',
      total_floor_area_m2: p.total_floor_area_m2 != null ? String(p.total_floor_area_m2) : '',
      floors: p.floors || 2,
      contract_type: p.contract_type || 'turnkey',
      start_date: p.start_date.slice(0, 10),
      expected_end_date: p.expected_end_date.slice(0, 10),
      contract_value: p.contract_value ? String(p.contract_value) : '',
      estimated_cost: p.estimated_cost ? String(p.estimated_cost) : '',
      site_manager_name: p.site_manager_name || '',
      site_manager_phone: p.site_manager_phone || '',
      notes: p.notes || '',
      suppliers: (p.suppliers || []).map((s) => ({
        contact_id: s.contact_id,
        supply_scope: s.supply_scope || s.specialty || '',
      })),
      auto_generate_milestones: false,
      excluded_milestone_codes: [],
    });
  };

  const computeSuggestedPricingForDesign = (design: DesignPickerItem, contractType: string) => {
    const turnkey = Number(design.estimated_turnkey_vnd || 0);
    const rough = Number(design.estimated_rough_vnd || 0);
    const finishing =
      design.estimated_finishing_vnd != null
        ? Number(design.estimated_finishing_vnd)
        : Math.max(0, turnkey - rough);
    let contractValue = turnkey;
    if (contractType === 'rough_only') {
      contractValue = rough || turnkey;
    } else if (contractType === 'finishing_only') {
      contractValue = finishing || Math.round((turnkey * 0.38) / 1000000) * 1000000;
    }
    const estimatedCost =
      contractValue > 0 ? Math.round((contractValue * 0.82) / 1000000) * 1000000 : 0;
    return { contractValue, estimatedCost };
  };

  const addMonthsFromIsoDate = (isoDate: string, months: number): string => {
    const base = isoDate ? new Date(`${isoDate.slice(0, 10)}T00:00:00`) : new Date();
    if (Number.isNaN(base.getTime())) return addMonthsIso(months);
    base.setMonth(base.getMonth() + months);
    return base.toISOString().slice(0, 10);
  };

  const applyDesignToProjectModal = (picked: DesignPickerItem, customUrl?: string) => {
    setProjectModal((prev) => {
      if (!prev) return prev;
      const { contractValue, estimatedCost } = computeSuggestedPricingForDesign(picked, prev.contract_type);
      const canFillName =
        !prev.name.trim() || (autoFilledSnapshot != null && prev.name === autoFilledSnapshot.name);
      const canFillContract =
        !prev.contract_value ||
        !prev.id ||
        (autoFilledSnapshot != null && prev.contract_value === autoFilledSnapshot.contractValue);
      const canFillCost =
        !prev.estimated_cost ||
        !prev.id ||
        (autoFilledSnapshot != null && prev.estimated_cost === autoFilledSnapshot.estimatedCost);

      const nextName = canFillName ? picked.name : prev.name;
      const nextContract =
        contractValue > 0 && canFillContract ? String(contractValue) : prev.contract_value;
      const nextCost =
        estimatedCost > 0 && canFillCost ? String(estimatedCost) : prev.estimated_cost;
      const nextEndDate =
        !prev.id && picked.suggested_months
          ? addMonthsFromIsoDate(prev.start_date, picked.suggested_months)
          : prev.expected_end_date;

      setAutoFilledSnapshot({
        designId: picked.id,
        name: nextName,
        contractValue: nextContract,
        estimatedCost: nextCost,
      });

      return {
        ...prev,
        design_id: picked.id,
        design_url: customUrl || `${window.location.origin}/design/${picked.id}`,
        name: nextName,
        floors: picked.floors || prev.floors,
        land_area_m2: picked.land_area_m2 ? String(picked.land_area_m2) : prev.land_area_m2,
        total_floor_area_m2: picked.total_floor_area_m2
          ? String(picked.total_floor_area_m2)
          : prev.total_floor_area_m2,
        expected_end_date: nextEndDate,
        contract_value: nextContract,
        estimated_cost: nextCost,
      };
    });
  };

  const handleProjectDesignUrlChange = async (rawUrl: string) => {
    setProjectModal((prev) =>
      prev
        ? {
            ...prev,
            design_url: rawUrl,
            design_id: '',
          }
        : prev
    );
    const trimmed = rawUrl.trim();
    const m = trimmed.match(/\/design\/([0-9a-fA-F-]{36})/i);
    if (!m) {
      setResolvedExternalDesign(null);
      return;
    }
    const matchedId = m[1];
    const inLocal = designsPicker.find((d) => d.id.toLowerCase() === matchedId.toLowerCase());
    if (inLocal) {
      setResolvedExternalDesign(null);
      applyDesignToProjectModal(inLocal, trimmed);
      return;
    }
    setResolvingDesignLink(true);
    try {
      const res = await resolveDesignPickerLink(trimmed);
      if (res.found && res.item) {
        setResolvedExternalDesign(res.item);
        applyDesignToProjectModal(res.item, trimmed);
      } else {
        setResolvedExternalDesign(null);
      }
    } catch {
      setResolvedExternalDesign(null);
    } finally {
      setResolvingDesignLink(false);
    }
  };

  const handleProjectContractTypeChange = (nextType: string) => {
    setProjectModal((prev) => {
      if (!prev) return prev;
      const activeDesign =
        designsPicker.find((d) => d.id === prev.design_id) ||
        (resolvedExternalDesign && resolvedExternalDesign.id === prev.design_id
          ? resolvedExternalDesign
          : null);
      if (!activeDesign) {
        return { ...prev, contract_type: nextType };
      }
      const { contractValue, estimatedCost } = computeSuggestedPricingForDesign(activeDesign, nextType);
      const canUpdateContract =
        !prev.contract_value ||
        (autoFilledSnapshot != null && prev.contract_value === autoFilledSnapshot.contractValue);
      const canUpdateCost =
        !prev.estimated_cost ||
        (autoFilledSnapshot != null && prev.estimated_cost === autoFilledSnapshot.estimatedCost);

      const nextContract =
        contractValue > 0 && canUpdateContract ? String(contractValue) : prev.contract_value;
      const nextCost =
        estimatedCost > 0 && canUpdateCost ? String(estimatedCost) : prev.estimated_cost;

      if (canUpdateContract || canUpdateCost) {
        setAutoFilledSnapshot((snap) =>
          snap
            ? {
                ...snap,
                contractValue: nextContract,
                estimatedCost: nextCost,
              }
            : {
                designId: activeDesign.id,
                name: prev.name,
                contractValue: nextContract,
                estimatedCost: nextCost,
              }
        );
      }

      return {
        ...prev,
        contract_type: nextType,
        contract_value: nextContract,
        estimated_cost: nextCost,
      };
    });
  };

  const handleSaveInlineQuickContact = async () => {
    if (!inlineQuickName.trim() || !inlineQuickContactMode || !projectModal) return;
    setSavingInlineContact(true);
    setError(null);
    try {
      const created = await createCompanyContact({
        contact_type: 'guest',
        contact_role: inlineQuickContactMode,
        full_name: inlineQuickName.trim(),
        phone_number: inlineQuickPhone.trim() || undefined,
        specialty: inlineQuickSpecialty.trim() || undefined,
      });
      setContacts((prev) => [created, ...prev]);
      if (inlineQuickContactMode === 'customer') {
        setProjectModal((prev) => (prev ? { ...prev, customer_contact_id: created.id } : prev));
        notify(`✓ Đã thêm nhanh khách hàng "${created.full_name}"!`);
      } else {
        setProjectModal((prev) =>
          prev
            ? {
                ...prev,
                suppliers: [
                  ...prev.suppliers,
                  { contact_id: created.id, supply_scope: created.specialty || '' },
                ],
              }
            : prev
        );
        notify(`✓ Đã thêm & gắn Nhà cung cấp "${created.full_name}" vào công trình!`);
      }
      setInlineQuickName('');
      setInlineQuickPhone('');
      setInlineQuickSpecialty('');
      setInlineQuickContactMode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thêm được liên hệ.');
    } finally {
      setSavingInlineContact(false);
    }
  };

  const handleSaveProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!projectModal) return;
    setSavingProject(true);
    setError(null);
    try {
      const payload = {
        name: projectModal.name.trim(),
        customer_contact_id: projectModal.customer_contact_id || null,
        design_id: projectModal.design_id || null,
        design_url: projectModal.design_url.trim() || null,
        site_address: projectModal.site_address.trim() || undefined,
        land_area_m2: projectModal.land_area_m2 ? Number(projectModal.land_area_m2) : null,
        total_floor_area_m2: projectModal.total_floor_area_m2 ? Number(projectModal.total_floor_area_m2) : null,
        floors: projectModal.floors,
        contract_type: projectModal.contract_type,
        start_date: projectModal.start_date,
        expected_end_date: projectModal.expected_end_date,
        contract_value: Number(projectModal.contract_value || 0),
        estimated_cost: Number(projectModal.estimated_cost || 0),
        site_manager_name: projectModal.site_manager_name.trim() || undefined,
        site_manager_phone: projectModal.site_manager_phone.trim() || undefined,
        notes: projectModal.notes.trim(),
        suppliers: projectModal.suppliers,
        auto_generate_milestones: projectModal.auto_generate_milestones,
        ...(!projectModal.id && projectModal.auto_generate_milestones
          ? {
              selected_milestone_codes: getDefaultMilestonePreview(
                projectModal.floors,
                projectModal.contract_type
              )
                .map((m) => m.code)
                .filter((code) => !projectModal.excluded_milestone_codes.includes(code)),
            }
          : {}),
      };

      let saved: ConstructionProjectDetail;
      if (projectModal.id) {
        saved = await updateCompanyProject(projectModal.id, payload);
        setProjects((prev) => prev.map((p) => (p.id === saved.id ? saved : p)));
        notify(`✓ Đã cập nhật công trình "${saved.name}"!`);
      } else {
        saved = await createCompanyProject(payload);
        setProjects((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)]);
        notify(`🎉 Đã tạo công trình "${saved.name}" cùng ${saved.milestones.length} mốc tiến độ chuẩn!`);
      }
      setProjectModal(null);
      setSelectedProject(saved);
      setTab('projects');
      void loadAllBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lưu được công trình.');
    } finally {
      setSavingProject(false);
    }
  };

  const handleSearchUsersForLink = async () => {
    if (!userSearchText.trim()) return;
    setSearchingUsers(true);
    try {
      const list = await searchRegisteredUsers(userSearchText.trim());
      setUserCandidates(list);
    } catch {
      setUserCandidates([]);
    } finally {
      setSearchingUsers(false);
    }
  };

  const openNewContactModal = (defaultRole: 'customer' | 'supplier' | 'subcontractor' = 'customer') => {
    setUserSearchText('');
    setUserCandidates([]);
    setContactModal({
      contact_type: 'guest',
      contact_role: defaultRole,
      user_id: '',
      linked_user_label: '',
      full_name: '',
      phone_number: '',
      email: '',
      address: '',
      company_name: '',
      specialty: '',
      tax_code: '',
      notes: '',
    });
  };

  const handleSaveContactModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contactModal) return;
    setSavingContact(true);
    setError(null);
    try {
      const payload = {
        contact_type: contactModal.user_id ? 'linked_user' : 'guest',
        contact_role: contactModal.contact_role,
        user_id: contactModal.user_id || null,
        full_name: contactModal.full_name.trim(),
        phone_number: contactModal.phone_number.trim() || null,
        email: contactModal.email.trim() || null,
        address: contactModal.address.trim() || null,
        company_name: contactModal.company_name.trim() || null,
        specialty: contactModal.specialty.trim() || null,
        tax_code: contactModal.tax_code.trim() || null,
        notes: contactModal.notes.trim(),
      };
      if (contactModal.id) {
        const updated = await updateCompanyContact(contactModal.id, payload);
        setContacts((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        notify(`✓ Đã cập nhật liên hệ "${payload.full_name}"!`);
      } else {
        const created = await createCompanyContact(payload);
        setContacts((prev) => [created, ...prev.filter((c) => c.id !== created.id)]);
        notify(`✓ Đã lưu "${payload.full_name}" vào danh bạ!`);
      }
      setContactModal(null);
      void loadAllBase();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu liên hệ thất bại.');
    } finally {
      setSavingContact(false);
    }
  };

  const handleSavePricingModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pricingModal) return;
    setSavingPricing(true);
    setError(null);
    try {
      const payload = {
        code: pricingModal.code.trim() || undefined,
        name: pricingModal.name.trim(),
        category: pricingModal.category,
        unit: pricingModal.unit.trim() || 'VNĐ/m²',
        unit_price: Number(pricingModal.unit_price || 0),
        coverage_rate: pricingModal.coverage_rate ? Number(pricingModal.coverage_rate) : null,
        description: pricingModal.description.trim(),
        is_active: true,
      };
      if (pricingModal.id) {
        await updateCompanyPricing(pricingModal.id, payload);
      } else {
        await createCompanyPricing(payload);
      }
      notify(`✓ Đã lưu đơn giá "${payload.name}"!`);
      setPricingModal(null);
      invalidatePublicCatalogCache();
      const [refreshed, refreshedDesigns, refreshedDash] = await Promise.all([
        fetchCompanyPricing(),
        fetchDesignPicker(''),
        fetchCompanyDashboard(),
      ]);
      setPricingData(refreshed);
      setDesignsPicker(refreshedDesigns);
      setDashboard(refreshedDash);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu đơn giá thất bại.');
    } finally {
      setSavingPricing(false);
    }
  };

  const openCatalogModalFromRow = (row: CompanyCatalogAssetRow, isCompanyOwned: boolean) => {
    const meta = (row.metadata_json || {}) as Record<string, unknown>;
    setCatalogModal({
      id: isCompanyOwned ? row.id : undefined,
      override_slug: isCompanyOwned ? row.override_slug || null : row.slug,
      asset_type: row.asset_type || 'furniture',
      category: row.category || 'living',
      kind: row.kind || 'custom_item',
      name: row.name || '',
      description: row.description || '',
      icon: row.icon || '📦',
      thumbnail_url: row.thumbnail_url || '',
      default_color: row.default_color || '',
      pricing_material_id: row.pricing_material_id || '',
      unit_price: row.unit_price != null ? String(row.unit_price) : '',
      model_url: typeof meta.model_url === 'string' ? meta.model_url : '',
      facade_base_style: typeof meta.base_style === 'string' ? meta.base_style : 'modern-box',
      facade_railing_style: typeof meta.railing_style === 'string' ? meta.railing_style : 'glass',
      facade_shading_type: typeof meta.shading_type === 'string' ? meta.shading_type : 'none',
      facade_cladding_material: typeof meta.cladding_material === 'string' ? meta.cladding_material : 'none',
      facade_column_style: typeof meta.column_style === 'string' ? meta.column_style : 'minimal',
      facade_has_led_trim: Boolean(meta.has_led_trim),
      facade_has_planter_box: Boolean(meta.has_planter_box),
      facade_short_label: typeof meta.short_label === 'string' ? meta.short_label : '',
      extra_metadata: meta,
    });
  };

  const handleSaveCatalogModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catalogModal) return;
    setSavingCatalog(true);
    setError(null);
    try {
      const nextMeta: Record<string, unknown> = { ...(catalogModal.extra_metadata || {}) };
      if (catalogModal.model_url.trim()) {
        nextMeta.model_url = catalogModal.model_url.trim();
      } else {
        delete nextMeta.model_url;
      }
      if (catalogModal.asset_type === 'facade') {
        nextMeta.base_style = catalogModal.facade_base_style;
        nextMeta.railing_style = catalogModal.facade_railing_style;
        nextMeta.shading_type = catalogModal.facade_shading_type;
        nextMeta.cladding_material = catalogModal.facade_cladding_material;
        nextMeta.column_style = catalogModal.facade_column_style;
        nextMeta.has_led_trim = catalogModal.facade_has_led_trim;
        nextMeta.has_planter_box = catalogModal.facade_has_planter_box;
        if (catalogModal.facade_short_label.trim()) {
          nextMeta.short_label = catalogModal.facade_short_label.trim();
        }
      }

      const payload = {
        override_slug: catalogModal.override_slug || null,
        asset_type: catalogModal.asset_type,
        category: catalogModal.category,
        kind: catalogModal.kind.trim() || 'custom_item',
        name: catalogModal.name.trim(),
        description: catalogModal.description.trim(),
        icon: catalogModal.icon.trim() || '📦',
        thumbnail_url: catalogModal.thumbnail_url.trim(),
        default_color: catalogModal.default_color.trim() || null,
        metadata_json: nextMeta,
        pricing_material_id: catalogModal.pricing_material_id || null,
        unit_price: catalogModal.unit_price.trim() !== '' ? Number(catalogModal.unit_price) : null,
        is_active: true,
      };

      if (catalogModal.id) {
        await updateCompanyCatalogAsset(catalogModal.id, payload);
      } else {
        await createCompanyCatalogAsset(payload);
      }
      invalidatePublicCatalogCache();
      notify(`✓ Đã lưu "${payload.name}" — tự động đồng bộ vào Thiết kế 3D!`);
      setCatalogModal(null);
      const [refreshedCat, refreshedDash] = await Promise.all([
        fetchCompanyCatalog(),
        fetchCompanyDashboard(),
      ]);
      setCatalogData(refreshedCat);
      setDashboard(refreshedDash);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lưu vật phẩm thất bại.');
    } finally {
      setSavingCatalog(false);
    }
  };

  // ==================== UNAUTHORIZED GUARD ====================
  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-[#FAF8F4] flex items-center justify-center p-4">
        <div className="bg-white rounded-3xl max-w-md w-full p-7 shadow-xl border border-stone-200 text-center space-y-4">
          <div className="w-14 h-14 rounded-2xl bg-amber-100 text-amber-800 flex items-center justify-center mx-auto">
            <HardHat className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-extrabold text-stone-900">
            Cổng Quản lý Công trình Nhà thầu
          </h1>
          <p className="text-sm text-stone-600 leading-relaxed">
            Khu vực này dành riêng cho tài khoản <strong>Công ty / Nhà thầu xây dựng</strong> và{' '}
            <strong>Quản trị viên</strong> để quản lý công trình, tiến độ, sổ thu chi và đơn giá riêng.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 pt-2">
            <button
              type="button"
              onClick={onBackHome}
              className="flex-1 py-3 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-800 text-sm font-bold cursor-pointer"
            >
              Về Trang chủ
            </button>
            <button
              type="button"
              onClick={onOpenLogin}
              className="flex-1 py-3 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-bold cursor-pointer"
            >
              Đăng nhập Nhà thầu
            </button>
          </div>
        </div>
      </div>
    );
  }

  const perms = dashboard?.permissions || null;
  const formatQuotaChip = (key: string) => {
    if (!perms) return '—';
    const used = perms.usage?.[key] ?? 0;
    const lim = perms.quotas?.[key] ?? -1;
    return lim === -1 || perms.is_unlimited ? `${used} / ∞` : `${used} / ${lim}`;
  };

  return (
    <div className="min-h-screen bg-[#FAF8F4] text-stone-900 flex flex-col">
      {/* Top Executive Builder Header */}
      <header className="sticky top-0 z-30 bg-stone-900 text-white border-b border-stone-800 shadow-sm">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Trang chủ</span>
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-amber-400 text-stone-950 flex items-center justify-center shrink-0">
                <HardHat className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="font-extrabold text-sm leading-tight flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="whitespace-nowrap">Quản lý Công trình</span>
                  <span className="hidden sm:inline-block text-[11px] px-2.5 py-0.5 rounded-full bg-amber-400/20 text-amber-300 font-bold">
                    {currentUser?.company_name || (currentUser?.role === 'ADMIN' ? 'Quản trị viên' : 'Nhà thầu xây dựng')}
                  </span>
                </div>
                <div className="text-[11px] text-amber-300/95 sm:text-stone-400 leading-snug">
                  <span className="sm:hidden font-semibold">
                    {currentUser?.company_name || (currentUser?.role === 'ADMIN' ? 'Quản trị viên' : 'Nhà thầu xây dựng')}
                  </span>
                  <span className="hidden sm:inline">
                    {perms ? (
                      <>
                        Gói <strong className="text-amber-300">{perms.plan_name}</strong>
                        {formatPlanExpiryLabel(perms.end_date) ? (
                          <span className="text-emerald-300 font-semibold">
                            {' '}· {formatPlanExpiryLabel(perms.end_date)}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      'Giao diện tối ưu cho Chủ thầu & Kỹ sư công trường'
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 text-xs shrink-0">
            <button
              type="button"
              onClick={onOpenStudio}
              title="Mở Thiết kế 3D"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold cursor-pointer"
            >
              <Building2 className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400" />
              <span className="hidden md:inline">Thiết kế 3D</span>
            </button>
            {currentUser?.role === 'ADMIN' && (
              <button
                type="button"
                onClick={onOpenAdmin}
                title="Quản trị hệ thống"
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-amber-300 font-bold cursor-pointer"
              >
                <Shield className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                <span className="hidden md:inline">Admin</span>
              </button>
            )}
            <button
              type="button"
              onClick={onLogout}
              title="Đăng xuất"
              className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-white/10 hover:bg-red-500/80 text-white font-bold cursor-pointer"
            >
              <LogOut className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>
        </div>

        {/* Desktop Navigation Bar (ẩn trên mobile vì đã có Bottom Bar chuẩn app) */}
        <div className="hidden md:block bg-stone-800/95 border-t border-stone-700/80">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['dashboard', LayoutDashboard, 'Tổng quan'],
                  ['projects', HardHat, `Công trình (${projects.length})`],
                  ['contacts', Users, `Khách hàng & NCC (${contacts.length})`],
                  ['pricing', Calculator, 'Đơn giá dự toán'],
                  ['catalog', Package, 'Vật phẩm & Mặt tiền'],
                ] as const
              ).map(([id, Icon, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setTab(id);
                    if (id !== 'projects') setSelectedProject(null);
                  }}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-extrabold transition-all cursor-pointer ${
                    tab === id
                      ? 'bg-amber-400 text-stone-950 shadow-sm'
                      : 'bg-stone-700/70 text-stone-200 hover:bg-stone-700'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                  {label}
                </button>
              ))}
            </div>

            {perms && (
              <div className="hidden lg:flex items-center gap-2 text-[11px] bg-stone-900/90 border border-stone-700 px-3 py-1.5 rounded-xl">
                <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                <span className="font-bold text-amber-300">{perms.plan_name}</span>
                {formatPlanExpiryLabel(perms.end_date) && (
                  <>
                    <span className="text-stone-500">·</span>
                    <span className="text-emerald-300 font-bold">
                      {formatPlanExpiryLabel(perms.end_date)}
                    </span>
                  </>
                )}
                <span className="text-stone-500">|</span>
                <span className="text-stone-300">
                  Công trình: <strong className="text-white">{formatQuotaChip('max_projects')}</strong>
                </span>
                <span className="text-stone-500">·</span>
                <span className="text-stone-300">
                  Thiết kế: <strong className="text-white">{formatQuotaChip('max_designs')}</strong>
                </span>
                <span className="text-stone-500">·</span>
                <span className="text-stone-300">
                  Danh bạ: <strong className="text-white">{formatQuotaChip('max_contacts')}</strong>
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Mobile Plan & Pro Expiry Strip */}
        {perms && (
          <div className="md:hidden bg-stone-800/95 border-t border-stone-700/80 px-3 py-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
            <div className="inline-flex items-center gap-1.5 min-w-0">
              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="font-bold text-amber-300 truncate">{perms.plan_name}</span>
            </div>
            {formatPlanExpiryLabel(perms.end_date) && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold text-[10px]">
                {formatPlanExpiryLabel(perms.end_date)}
              </span>
            )}
          </div>
        )}
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 pt-4 pb-24 md:py-6 space-y-5">
        {toast && (
          <div className="rounded-2xl bg-emerald-600 text-white px-5 py-3 text-sm font-extrabold shadow-lg flex items-center justify-between">
            <span>{toast}</span>
            <button type="button" onClick={() => setToast(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        {error && (
          <div className="rounded-2xl bg-red-50 border-2 border-red-300 px-5 py-3.5 text-sm font-bold text-red-800 flex items-center justify-between gap-2">
            <span>⚠️ {error}</span>
            <button type="button" onClick={() => setError(null)} className="cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {loading && !dashboard && (
          <div className="bg-white rounded-3xl border border-stone-200 p-12 text-center text-stone-500 flex items-center justify-center gap-2 text-sm font-bold">
            <Loader2 className="w-5 h-5 animate-spin text-amber-500" />
            Đang tải dữ liệu công ty...
          </div>
        )}

        {/* ==================== TAB 1: DASHBOARD ==================== */}
        {tab === 'dashboard' && dashboard && (
          <div className="space-y-5">
            {/* Big Welcome + 3 Easy Quick-Action Buttons */}
            <div className="bg-gradient-to-r from-stone-900 via-stone-800 to-amber-950 text-white rounded-3xl p-5 sm:p-6 shadow-md flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="text-xs font-bold text-amber-300 uppercase tracking-wider">
                  Xin chào, {currentUser?.full_name}
                </div>
                <h1 className="text-xl sm:text-2xl font-extrabold">
                  Bảng điều hành Công trình &amp; Tài chính
                </h1>
                <p className="text-xs sm:text-sm text-stone-300">
                  Theo dõi tiến độ đổ móng, đổ mái, tiền vào – tiền ra và danh sách nhà cung cấp cực kỳ đơn giản.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2 sm:gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={openNewProjectModal}
                  className="col-span-2 sm:col-span-1 px-4 sm:px-5 py-3 rounded-2xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer shadow-md"
                >
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                  Tạo công trình mới
                </button>
                <button
                  type="button"
                  onClick={() => openNewContactModal('supplier')}
                  className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                >
                  <Truck className="w-4 h-4 text-amber-300 shrink-0" />
                  <span className="truncate">Thêm NCC</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('pricing')}
                  className="px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                >
                  <Calculator className="w-4 h-4 text-emerald-300 shrink-0" />
                  <span className="truncate">Chỉnh đơn giá</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('catalog')}
                  className="col-span-2 sm:col-span-1 px-3.5 sm:px-4 py-2.5 sm:py-3 rounded-2xl bg-white/15 hover:bg-white/25 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-1.5 sm:gap-2 cursor-pointer"
                >
                  <Package className="w-4 h-4 text-sky-300 shrink-0" />
                  <span>Vật phẩm &amp; Mặt tiền</span>
                </button>
              </div>
            </div>

            {/* 4 Big High-Contrast KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <button
                type="button"
                onClick={() => setTab('projects')}
                className="text-left bg-white rounded-2xl border-2 border-stone-200 hover:border-amber-400 p-5 shadow-xs transition-all cursor-pointer"
              >
                <div className="text-xs font-bold text-stone-500">🏗️ CÔNG TRÌNH ĐANG LÀM</div>
                <div className="text-3xl font-extrabold text-stone-900 mt-1 tabular-nums">
                  {dashboard.active_projects}
                  <span className="text-base font-semibold text-stone-400"> / {dashboard.total_projects}</span>
                </div>
                <div className="text-xs text-stone-500 mt-1">
                  Đã bàn giao: <strong>{dashboard.completed_projects}</strong> · Hạn mức:{' '}
                  <strong>{formatQuotaChip('max_projects')}</strong>
                </div>
              </button>

              <div className="bg-emerald-50 rounded-2xl border-2 border-emerald-200 p-5">
                <div className="text-xs font-bold text-emerald-800">💵 TỔNG TIỀN VÀO (Đã thu)</div>
                <div className="text-2xl font-extrabold text-emerald-950 mt-1 tabular-nums">
                  {formatVnd(dashboard.total_income_paid)}
                </div>
                <div className="text-xs text-emerald-700 mt-1 font-medium">
                  Còn phải thu khách: <strong>{formatVndHumanWords(dashboard.total_receivable)}</strong>
                </div>
              </div>

              <div className="bg-rose-50 rounded-2xl border-2 border-rose-200 p-5">
                <div className="text-xs font-bold text-rose-800">🧾 TỔNG TIỀN RA (Đã chi)</div>
                <div className="text-2xl font-extrabold text-rose-950 mt-1 tabular-nums">
                  {formatVnd(dashboard.total_expense_paid)}
                </div>
                <div className="text-xs font-bold mt-1">
                  Dòng tiền ròng:{' '}
                  <span className={dashboard.net_cashflow >= 0 ? 'text-emerald-700' : 'text-red-700'}>
                    {dashboard.net_cashflow >= 0 ? '+' : ''}
                    {formatVndHumanWords(dashboard.net_cashflow)}
                  </span>
                </div>
              </div>

              <div
                className={`rounded-2xl border-2 p-5 ${
                  dashboard.delayed_milestones_total > 0
                    ? 'bg-red-50 border-red-300'
                    : 'bg-white border-stone-200'
                }`}
              >
                <div className="text-xs font-bold text-stone-600">⏰ MỐC CẦN CHÚ Ý</div>
                <div
                  className={`text-3xl font-extrabold mt-1 tabular-nums ${
                    dashboard.delayed_milestones_total > 0 ? 'text-red-700' : 'text-emerald-700'
                  }`}
                >
                  {dashboard.delayed_milestones_total > 0
                    ? `${dashboard.delayed_milestones_total} trễ`
                    : `${dashboard.upcoming_milestones.length} sắp tới`}
                </div>
                <div className="text-xs text-stone-600 mt-1">
                  {dashboard.delayed_milestones_total > 0
                    ? 'Cần kiểm tra & cập nhật tiến độ ngay'
                    : 'Mọi công trình đang bám sát lịch'}
                </div>
              </div>
            </div>

            {/* Upcoming / Delayed Milestones Alert Board */}
            <div className="bg-white rounded-3xl border border-stone-200 p-5 shadow-xs space-y-3.5">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-stone-900 flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-amber-600" />
                  Các mốc thi công sắp đến hạn / đang trễ (14 ngày tới)
                </h2>
                <button
                  type="button"
                  onClick={() => setTab('projects')}
                  className="text-xs font-bold text-amber-800 hover:underline cursor-pointer"
                >
                  Xem tất cả công trình →
                </button>
              </div>

              {dashboard.upcoming_milestones.length === 0 ? (
                <div className="text-center py-8 rounded-2xl bg-stone-50 border border-dashed border-stone-200 text-sm text-stone-500">
                  {projects.length === 0 ? (
                    <div className="space-y-3">
                      <div className="font-bold text-stone-700">Chưa có công trình nào được tạo</div>
                      <button
                        type="button"
                        onClick={openNewProjectModal}
                        className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold cursor-pointer"
                      >
                        + Tạo công trình đầu tiên ngay
                      </button>
                    </div>
                  ) : (
                    '🎉 Không có mốc nào bị trễ hay gấp trong 14 ngày tới!'
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {dashboard.upcoming_milestones.map((m) => (
                    <button
                      key={m.milestone_id}
                      type="button"
                      onClick={() => openProjectById(m.project_id)}
                      className={`text-left p-3.5 rounded-2xl border-2 transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        m.is_delayed
                          ? 'bg-red-50/70 border-red-200 hover:border-red-400'
                          : 'bg-amber-50/50 border-amber-200 hover:border-amber-400'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-[11px] font-bold text-stone-500">
                          <span className="font-mono text-stone-800">{m.project_code}</span>
                          <span>·</span>
                          <span className="truncate">{m.project_name}</span>
                        </div>
                        <div className="text-sm font-extrabold text-stone-900 mt-0.5 truncate">
                          {m.title}
                        </div>
                        <div className="text-xs text-stone-600 mt-0.5">
                          Dự kiến: <strong>{formatDateVN(m.planned_date)}</strong>
                          {m.payment_trigger_percent ? ` · 💰 Đợt thu ${m.payment_trigger_percent}%` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-extrabold shrink-0 ${
                          m.is_delayed ? 'bg-red-600 text-white' : 'bg-amber-500 text-stone-950'
                        }`}
                      >
                        {m.is_delayed ? `Trễ ${Math.abs(m.days_left)} ngày` : `Còn ${m.days_left} ngày`}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ==================== TAB 2: PROJECTS (LIST OR DETAIL) ==================== */}
        {tab === 'projects' &&
          (selectedProject ? (
            <CompanyProjectDetailView
              project={selectedProject}
              allContacts={contacts}
              designsPicker={designsPicker}
              permissions={perms}
              onBack={() => setSelectedProject(null)}
              onRefresh={refreshSelectedProject}
              onOpenDesign3D={onOpenDesign3D}
              onEditProjectInfo={() => openEditProjectModal(selectedProject)}
              onQuickCreateSupplier={() => openNewContactModal('supplier')}
              onNotify={notify}
            />
          ) : (
            <div className="space-y-4">
              {/* Filter & Giant Create Project Button */}
              <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                  <div className="relative flex-1 max-w-sm">
                    <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      value={projectSearch}
                      onChange={(e) => setProjectSearch(e.target.value)}
                      placeholder="Tìm tên công trình, mã CT, tên khách..."
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl border-2 border-stone-200 text-sm focus:border-stone-900 focus:outline-none"
                    />
                  </div>
                  <select
                    value={projectStatusFilter}
                    onChange={(e) => setProjectStatusFilter(e.target.value)}
                    className="px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs sm:text-sm font-bold"
                  >
                    <option value="all">Tất cả trạng thái</option>
                    {Object.entries(PROJECT_STATUS_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={openNewProjectModal}
                  className="px-5 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                >
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                  Tạo công trình mới
                </button>
              </div>

              {filteredProjects.length === 0 ? (
                <div className="bg-white rounded-3xl border-2 border-dashed border-stone-200 p-12 text-center space-y-3">
                  <HardHat className="w-12 h-12 mx-auto text-stone-300" />
                  <h3 className="text-base font-extrabold text-stone-800">Chưa có công trình nào</h3>
                  <p className="text-sm text-stone-500 max-w-md mx-auto">
                    Bấm nút <strong>+ Tạo công trình mới</strong> để khai báo tên nhà, ngày khởi công, khách hàng, nhà cung cấp — hệ thống sẽ tự tạo sẵn toàn bộ lịch trình đổ móng, đổ mái, bàn giao cho bạn!
                  </p>
                  <button
                    type="button"
                    onClick={openNewProjectModal}
                    className="px-6 py-3 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-extrabold cursor-pointer inline-flex items-center gap-2"
                  >
                    <Plus className="w-4 h-4 text-amber-400" />
                    Tạo công trình đầu tiên
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {filteredProjects.map((p) => {
                    const st = PROJECT_STATUS_LABELS[p.status] || PROJECT_STATUS_LABELS.in_progress;
                    const ct = CONTRACT_TYPE_LABELS[p.contract_type] || CONTRACT_TYPE_LABELS.turnkey;
                    return (
                      <div
                        key={p.id}
                        className="bg-white rounded-3xl border-2 border-stone-200 hover:border-amber-400 p-5 shadow-xs transition-all flex flex-col justify-between gap-4"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="px-2 py-0.5 rounded-md bg-stone-900 text-amber-300 font-mono text-[11px] font-bold">
                                  {p.code}
                                </span>
                                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${st.badgeClass}`}>
                                  {st.label}
                                </span>
                                {p.delayed_milestones_count > 0 && (
                                  <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-red-600 text-white">
                                    ⚠️ Trễ {p.delayed_milestones_count} mốc
                                  </span>
                                )}
                              </div>
                              <h3 className="text-base sm:text-lg font-extrabold text-stone-900 leading-snug">
                                {p.name}
                              </h3>
                              <div className="text-xs text-stone-600">
                                {ct.icon} {ct.label} · {p.floors} tầng
                                {p.customer_name ? ` · 👤 ${p.customer_name}` : ''}
                                {p.suppliers_count > 0 ? ` · 🚚 ${p.suppliers_count} NCC` : ''}
                                {(p.design_url || p.design_id) && (
                                  <span className="ml-1.5 inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                                    🏠 Có bản thiết kế
                                  </span>
                                )}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                if (!window.confirm(`Xóa công trình "${p.name}"?`)) return;
                                await deleteCompanyProject(p.id);
                                notify(`Đã xóa công trình "${p.name}".`);
                                await loadAllBase();
                              }}
                              className="p-2 rounded-xl hover:bg-red-50 text-stone-400 hover:text-red-600 cursor-pointer shrink-0"
                              title="Xóa công trình"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Progress Bar */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-stone-700">
                                Tiến độ: <strong className="text-emerald-700">{p.progress_percent}%</strong> ({p.milestones_completed}/{p.milestones_total} mốc)
                              </span>
                              <span className="text-stone-500">
                                {formatDateVN(p.start_date)} → {formatDateVN(p.expected_end_date)}
                              </span>
                            </div>
                            <div className="h-2.5 rounded-full bg-stone-100 overflow-hidden">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-amber-500 to-emerald-500"
                                style={{ width: `${Math.min(100, p.progress_percent)}%` }}
                              />
                            </div>
                            {p.next_milestone_title && (
                              <div className="text-[11px] text-stone-600 pt-0.5">
                                Mốc tiếp theo: <strong>{p.next_milestone_title}</strong> ({formatDateVN(p.next_milestone_date)})
                              </div>
                            )}
                          </div>

                          {/* Mini Cashflow Summary */}
                          <div className="grid grid-cols-3 gap-2 text-center rounded-2xl bg-stone-50 border border-stone-200 p-2.5 text-xs">
                            <div>
                              <div className="text-[10px] font-bold text-emerald-700">TIỀN VÀO</div>
                              <div className="font-extrabold text-emerald-900 mt-0.5 truncate">
                                {formatVnd(p.finance.total_income_paid)}
                              </div>
                            </div>
                            <div className="border-x border-stone-200">
                              <div className="text-[10px] font-bold text-rose-700">TIỀN RA</div>
                              <div className="font-extrabold text-rose-900 mt-0.5 truncate">
                                {formatVnd(p.finance.total_expense_paid)}
                              </div>
                            </div>
                            <div>
                              <div className="text-[10px] font-bold text-stone-600">CÒN LẠI</div>
                              <div
                                className={`font-extrabold mt-0.5 truncate ${
                                  p.finance.net_cashflow >= 0 ? 'text-stone-900' : 'text-red-700'
                                }`}
                              >
                                {formatVnd(p.finance.net_cashflow)}
                              </div>
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => openProjectById(p.id)}
                          className="w-full py-3 px-4 rounded-2xl bg-stone-900 hover:bg-stone-800 text-white text-sm font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <span>Mở Sổ tiến độ &amp; Thu chi</span>
                          <ChevronRight className="w-4 h-4 text-amber-400" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}

        {/* ==================== TAB 3: MY CONTACTS (KHÁCH HÀNG & NHÀ CUNG CẤP) ==================== */}
        {tab === 'contacts' && (
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-stone-200 p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="flex flex-wrap items-center gap-2">
                {(
                  [
                    ['all', `Tất cả (${contacts.length})`],
                    ['customer', `🏠 Khách hàng (${customerContacts.length})`],
                    ['supplier', `🚚 Nhà cung cấp VLXD`],
                    ['subcontractor', `👷 Đội thợ / Thầu phụ`],
                  ] as const
                ).map(([roleKey, lbl]) => (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => setContactRoleFilter(roleKey)}
                    className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold cursor-pointer transition-all ${
                      contactRoleFilter === roleKey
                        ? 'bg-stone-900 text-white'
                        : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={contactSearch}
                    onChange={(e) => setContactSearch(e.target.value)}
                    placeholder="Tìm tên, SĐT, ngành hàng..."
                    className="pl-9 pr-3 py-2 rounded-xl border-2 border-stone-200 text-xs sm:text-sm w-56"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => openNewContactModal('customer')}
                  className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  + Thêm Khách hàng
                </button>
                <button
                  type="button"
                  onClick={() => openNewContactModal('supplier')}
                  className="px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Truck className="w-4 h-4 text-amber-400" />
                  + Thêm Nhà cung cấp
                </button>
              </div>
            </div>

            {filteredContacts.length === 0 ? (
              <div className="bg-white rounded-3xl border-2 border-dashed border-stone-200 p-12 text-center text-stone-500 space-y-2">
                <Users className="w-10 h-10 mx-auto text-stone-300" />
                <div className="text-sm font-bold text-stone-700">Chưa có liên hệ nào trong mục này</div>
                <p className="text-xs">
                  Bạn có thể nhập trực tiếp thông tin khách hàng mới hoặc tìm kết nối với tài khoản đã đăng ký trên Ngôi Nhà Số.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filteredContacts.map((c) => (
                  <div
                    key={c.id}
                    className="bg-white rounded-2xl border-2 border-stone-200 p-4 flex flex-col justify-between gap-3 shadow-2xs"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                              c.contact_role === 'customer'
                                ? 'bg-sky-100 text-sky-900'
                                : c.contact_role === 'subcontractor'
                                ? 'bg-purple-100 text-purple-900'
                                : 'bg-amber-100 text-amber-900'
                            }`}
                          >
                            {c.contact_role === 'customer'
                              ? '🏠 Khách hàng'
                              : c.contact_role === 'subcontractor'
                              ? '👷 Đội thợ / Thầu phụ'
                              : '🚚 Nhà cung cấp'}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              c.contact_type === 'linked_user'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-stone-100 text-stone-600'
                            }`}
                          >
                            {c.contact_type === 'linked_user' ? '✓ Có tài khoản' : 'Lưu riêng'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setUserSearchText('');
                              setUserCandidates([]);
                              setContactModal({
                                id: c.id,
                                contact_type: c.contact_type === 'linked_user' ? 'linked_user' : 'guest',
                                contact_role:
                                  c.contact_role === 'supplier' || c.contact_role === 'subcontractor'
                                    ? c.contact_role
                                    : 'customer',
                                user_id: c.user_id || '',
                                linked_user_label: c.linked_user_email
                                  ? `${c.linked_user_name || ''} (${c.linked_user_email})`
                                  : '',
                                full_name: c.full_name,
                                phone_number: c.phone_number || '',
                                email: c.email || '',
                                address: c.address || '',
                                company_name: c.company_name || '',
                                specialty: c.specialty || '',
                                tax_code: c.tax_code || '',
                                notes: c.notes || '',
                              });
                            }}
                            className="p-1.5 rounded-lg hover:bg-stone-100 text-stone-600 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (!window.confirm(`Xóa "${c.full_name}" khỏi danh bạ?`)) return;
                              await deleteCompanyContact(c.id);
                              notify('Đã xóa liên hệ khỏi danh bạ.');
                              await loadAllBase();
                            }}
                            className="p-1.5 rounded-lg hover:bg-red-50 text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="text-base font-extrabold text-stone-900">{c.full_name}</div>
                      {c.specialty && (
                        <div className="text-xs font-bold text-amber-800">📦 Chuyên cung cấp: {c.specialty}</div>
                      )}
                      {c.company_name && <div className="text-xs text-stone-600">🏢 {c.company_name}</div>}
                      {c.phone_number && (
                        <a
                          href={`tel:${c.phone_number}`}
                          className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          {c.phone_number}
                        </a>
                      )}
                      {c.email && <div className="text-xs text-stone-500">✉️ {c.email}</div>}
                      {c.address && <div className="text-xs text-stone-500">📍 {c.address}</div>}
                    </div>

                    <div className="pt-2 border-t border-stone-100 text-[11px] text-stone-500 flex items-center justify-between">
                      <span>Đã tham gia: <strong>{c.project_count}</strong> công trình</span>
                      {c.notes && <span className="truncate max-w-[140px]">📝 {c.notes}</span>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ==================== TAB 4: BẢNG ĐƠN GIÁ DỰ TOÁN (GỘP 1 BẢNG DUY NHẤT, TỰ LƯU RIÊNG NGẦM) ==================== */}
        {tab === 'pricing' && pricingData && (() => {
          const companyByCode = new Map<string, CompanyPricingRow>();
          pricingData.company_items.forEach((r) => companyByCode.set(r.code, r));
          const systemCodes = new Set(pricingData.system_defaults.map((s) => s.code));

          const mergedRows: Array<{
            row: CompanyPricingRow;
            isCompanyOwned: boolean;
            hasSystemFallback: boolean;
          }> = [];

          // 1. Các hạng mục công ty tự thêm mới (không có trong danh sách mặc định) đặt lên đầu
          pricingData.company_items.forEach((cRow) => {
            if (!systemCodes.has(cRow.code)) {
              mergedRows.push({ row: cRow, isCompanyOwned: true, hasSystemFallback: false });
            }
          });

          // 2. Các hạng mục tiêu chuẩn: nếu công ty đã sửa thì hiển thị đúng giá đã sửa của công ty
          pricingData.system_defaults.forEach((sRow) => {
            const override = companyByCode.get(sRow.code);
            if (override) {
              mergedRows.push({ row: override, isCompanyOwned: true, hasSystemFallback: true });
            } else {
              mergedRows.push({ row: sRow, isCompanyOwned: false, hasSystemFallback: false });
            }
          });

          const visiblePricingRows = mergedRows.filter(
            (item) => pricingCatFilter === 'all' || item.row.category === pricingCatFilter
          );

          const handleOpenEditPricingRow = (row: CompanyPricingRow, isCompanyOwned: boolean) =>
            setPricingModal({
              id: isCompanyOwned ? row.id : undefined,
              code: row.code,
              name: row.name,
              category: row.category,
              unit: row.unit,
              unit_price: String(row.unit_price),
              coverage_rate: row.coverage_rate != null ? String(row.coverage_rate) : '',
              description: row.description || '',
            });

          const handleResetOrDeletePricingRow = async (
            row: CompanyPricingRow,
            hasSystemFallback: boolean
          ) => {
            const msg = hasSystemFallback
              ? `Đặt lại "${row.name}" về đơn giá mặc định ban đầu?`
              : `Xóa hạng mục "${row.name}"?`;
            if (!window.confirm(msg)) return;
            await deleteCompanyPricing(row.id);
            invalidatePublicCatalogCache();
            notify(
              hasSystemFallback
                ? `Đã đặt lại "${row.name}" về đơn giá mặc định.`
                : `Đã xóa hạng mục "${row.name}".`
            );
            const [refreshedP, refreshedD, refreshedDash] = await Promise.all([
              fetchCompanyPricing(),
              fetchDesignPicker(''),
              fetchCompanyDashboard(),
            ]);
            setPricingData(refreshedP);
            setDesignsPicker(refreshedD);
            setDashboard(refreshedDash);
          };

          return (
            <div className="space-y-3.5 sm:space-y-4">
              {/* Header */}
              <div className="bg-white rounded-2xl sm:rounded-3xl border border-stone-200 p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base sm:text-lg font-extrabold text-stone-900 flex items-center gap-2">
                      <Calculator className="w-5 h-5 text-amber-600 shrink-0" />
                      <span>Bảng Đơn giá Dự toán ({visiblePricingRows.length})</span>
                    </h2>
                    {pricingData.can_edit ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[11px] sm:text-xs font-extrabold">
                        Đã tùy chỉnh:{' '}
                        {pricingData.quota_limit < 0
                          ? `${pricingData.quota_used} mục (Không giới hạn)`
                          : `${pricingData.quota_used} / ${pricingData.quota_limit} mục`}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-stone-200 text-stone-700 text-[11px] sm:text-xs font-extrabold">
                        🔒 Quyền chỉnh sửa đang khóa
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-stone-600 leading-relaxed">
                    Bấm <strong>Sửa</strong> ở bất kỳ hạng mục nào để cập nhật theo đơn giá thi công thực tế, hoặc thêm hạng mục mới.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!pricingData.can_edit}
                  onClick={() =>
                    setPricingModal({
                      code: '',
                      name: '',
                      category: 'construction',
                      unit: 'VNĐ/m²',
                      unit_price: '',
                      coverage_rate: '',
                      description: '',
                    })
                  }
                  className="w-full sm:w-auto justify-center px-5 py-2.5 sm:py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-stone-950 text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-sm shrink-0"
                >
                  <Plus className="w-4 h-4 sm:w-5 sm:h-5" />
                  Thêm hạng mục mới
                </button>
              </div>

              {!pricingData.can_edit && (
                <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-4 text-xs sm:text-sm font-semibold text-amber-950 leading-relaxed">
                  🔒 <strong>Quyền chỉnh sửa Đơn giá dự toán riêng đang tạm khóa</strong> theo cấu hình phân quyền của tài khoản (bạn vẫn xem được toàn bộ bảng đơn giá chuẩn). Vui lòng liên hệ quản trị viên để bật lại quyền này.
                </div>
              )}

              {/* Category Filter Chips — Horizontal scroll on mobile, wrap on desktop */}
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 sm:flex-wrap -mx-1 px-1">
                <button
                  type="button"
                  onClick={() => setPricingCatFilter('all')}
                  className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                    pricingCatFilter === 'all'
                      ? 'bg-stone-900 text-white shadow-xs'
                      : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  Tất cả ({mergedRows.length})
                </button>
                {Object.entries(PRICING_CATEGORY_LABELS).map(([catKey, catLabel]) => (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => setPricingCatFilter(catKey)}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      pricingCatFilter === catKey
                        ? 'bg-stone-900 text-white shadow-xs'
                        : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {catLabel}
                  </button>
                ))}
              </div>

              {/* Mobile Card List (tránh bóp hẹp bảng 4 cột trên điện thoại) */}
              <div className="md:hidden space-y-2.5">
                {visiblePricingRows.map(({ row, isCompanyOwned, hasSystemFallback }) => (
                  <div
                    key={row.id}
                    className={`bg-white rounded-2xl border p-3.5 shadow-xs space-y-2.5 ${
                      isCompanyOwned ? 'border-emerald-300 ring-1 ring-emerald-100' : 'border-stone-200'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 text-[10px] font-bold">
                          {PRICING_CATEGORY_LABELS[row.category] || row.category}
                        </span>
                        {isCompanyOwned && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                            Đã tùy chỉnh
                          </span>
                        )}
                      </div>
                      <div className="text-sm font-extrabold text-stone-900 leading-snug">
                        {row.name}
                      </div>
                      {row.description && (
                        <p className="text-xs text-stone-500 leading-relaxed line-clamp-2">
                          {row.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-2.5 border-t border-stone-100">
                      <div className="min-w-0">
                        <div className="text-base font-extrabold text-stone-900 tabular-nums leading-tight">
                          {formatPricingValue(row.unit_price, row.unit)}
                        </div>
                        <div className="text-[11px] font-semibold text-stone-500">{row.unit}</div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isCompanyOwned && (
                          <button
                            type="button"
                            onClick={() => handleResetOrDeletePricingRow(row, hasSystemFallback)}
                            className="px-2.5 py-2 rounded-xl bg-stone-100 hover:bg-red-50 text-stone-700 hover:text-red-700 border border-stone-200 text-xs font-bold cursor-pointer"
                          >
                            {hasSystemFallback ? 'Mặc định' : 'Xóa'}
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={!pricingData.can_edit}
                          onClick={() => handleOpenEditPricingRow(row, isCompanyOwned)}
                          className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                        >
                          <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                          Sửa
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Unified Pricing Table */}
              <div className="hidden md:block bg-white rounded-3xl border border-stone-200 overflow-hidden shadow-xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-stone-50 border-b border-stone-200 text-stone-600 text-xs">
                      <tr>
                        <th className="p-3.5">Tên hạng mục</th>
                        <th className="p-3.5">Nhóm</th>
                        <th className="p-3.5 text-right">Đơn giá hiện tại</th>
                        <th className="p-3.5 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {visiblePricingRows.map(({ row, isCompanyOwned, hasSystemFallback }) => (
                        <tr key={row.id} className="hover:bg-stone-50/70">
                          <td className="p-3.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-extrabold text-stone-900">{row.name}</span>
                              {isCompanyOwned && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                  Đã tùy chỉnh
                                </span>
                              )}
                            </div>
                            {row.description && (
                              <div className="text-xs text-stone-500 mt-0.5">{row.description}</div>
                            )}
                          </td>
                          <td className="p-3.5 text-xs font-semibold text-stone-600">
                            {PRICING_CATEGORY_LABELS[row.category] || row.category}
                          </td>
                          <td className="p-3.5 text-right whitespace-nowrap">
                            <div className="font-extrabold text-stone-900 text-base tabular-nums">
                              {formatPricingValue(row.unit_price, row.unit)}
                            </div>
                            <div className="text-[11px] text-stone-500">{row.unit}</div>
                          </td>
                          <td className="p-3.5 text-right whitespace-nowrap space-x-1.5">
                            <button
                              type="button"
                              disabled={!pricingData.can_edit}
                              onClick={() => handleOpenEditPricingRow(row, isCompanyOwned)}
                              className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                              Sửa
                            </button>
                            {isCompanyOwned && (
                              <button
                                type="button"
                                onClick={() => handleResetOrDeletePricingRow(row, hasSystemFallback)}
                                className="px-3 py-2 rounded-xl bg-stone-100 hover:bg-red-50 text-stone-700 hover:text-red-700 border border-stone-200 text-xs font-bold cursor-pointer"
                              >
                                {hasSystemFallback ? 'Mặc định' : 'Xóa'}
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })()}

        {/* ==================== TAB 5: KHO VẬT PHẨM, VẬT LIỆU & MẶT TIỀN RIÊNG (ĐỢT 3) ==================== */}
        {tab === 'catalog' && catalogData && (() => {
          const companyOverrideBySlug = new Map<string, CompanyCatalogAssetRow>();
          const companyNewItems: CompanyCatalogAssetRow[] = [];
          catalogData.company_items.forEach((item) => {
            if (item.override_slug) {
              companyOverrideBySlug.set(item.override_slug, item);
            } else {
              companyNewItems.push(item);
            }
          });

          const mergedCatalog: Array<{
            row: CompanyCatalogAssetRow;
            isCompanyOwned: boolean;
            hasSystemFallback: boolean;
          }> = [];

          companyNewItems.forEach((item) => {
            mergedCatalog.push({ row: item, isCompanyOwned: true, hasSystemFallback: false });
          });

          catalogData.system_defaults.forEach((sysRow) => {
            const ov = companyOverrideBySlug.get(sysRow.slug);
            if (ov) {
              mergedCatalog.push({ row: ov, isCompanyOwned: true, hasSystemFallback: true });
            } else {
              mergedCatalog.push({ row: sysRow, isCompanyOwned: false, hasSystemFallback: false });
            }
          });

          const pricingOptions: CompanyPricingRow[] = [];
          if (pricingData) {
            const seenCodes = new Set<string>();
            pricingData.company_items.forEach((r) => {
              pricingOptions.push(r);
              seenCodes.add(r.code);
            });
            pricingData.system_defaults.forEach((r) => {
              if (!seenCodes.has(r.code)) pricingOptions.push(r);
            });
          }
          const pricingById = new Map<string, CompanyPricingRow>();
          pricingOptions.forEach((p) => pricingById.set(p.id, p));

          const q = catalogSearch.trim().toLowerCase();
          const visibleCatalog = mergedCatalog.filter(({ row }) => {
            if (catalogTypeFilter !== 'all' && row.asset_type !== catalogTypeFilter) return false;
            if (!q) return true;
            return (
              row.name.toLowerCase().includes(q) ||
              (row.description || '').toLowerCase().includes(q) ||
              (COMPANY_ASSET_TYPE_LABELS[row.asset_type] || '').toLowerCase().includes(q)
            );
          });

          const quotaText =
            catalogData.quota_limit < 0
              ? `${catalogData.quota_used} mục (Không giới hạn)`
              : `${catalogData.quota_used} / ${catalogData.quota_limit} mục`;

          return (
            <div className="space-y-4">
              {/* Header */}
              <div className="bg-white rounded-3xl border border-stone-200 p-5 shadow-xs flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-extrabold text-stone-900 flex items-center gap-2">
                      <Package className="w-5 h-5 text-amber-600" />
                      Kho Vật phẩm &amp; Mặt tiền ({visibleCatalog.length})
                    </h2>
                    {catalogData.can_edit ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 text-xs font-extrabold">
                        Đã tùy chỉnh: {quotaText}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-stone-200 text-stone-700 text-xs font-extrabold">
                        🔒 Quyền tạo vật phẩm riêng đang khóa
                      </span>
                    )}
                  </div>
                  <p className="text-xs sm:text-sm text-stone-600">
                    Thêm mẫu mặt tiền, vật liệu, đồ nội thất đặc trưng và gắn đơn giá thực tế — tự động xuất hiện khi bạn thiết kế 3D &amp; báo giá cho khách.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!catalogData.can_edit}
                    onClick={() =>
                      setCatalogModal({
                        asset_type: 'facade',
                        category: 'exterior',
                        kind: 'custom_facade',
                        name: '',
                        description: '',
                        icon: '🏛️',
                        thumbnail_url: '',
                        default_color: '#F4F1EA',
                        pricing_material_id: '',
                        unit_price: '',
                        model_url: '',
                        facade_base_style: 'modern-box',
                        facade_railing_style: 'glass',
                        facade_shading_type: 'vertical-wood',
                        facade_cladding_material: 'stone',
                        facade_column_style: 'framed',
                        facade_has_led_trim: true,
                        facade_has_planter_box: true,
                        facade_short_label: '',
                        extra_metadata: {},
                      })
                    }
                    className="px-4 py-3 rounded-2xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Building2 className="w-4 h-4 text-amber-400" />
                    + Tạo mẫu Mặt tiền
                  </button>
                  <button
                    type="button"
                    disabled={!catalogData.can_edit}
                    onClick={() =>
                      setCatalogModal({
                        asset_type: 'furniture',
                        category: 'living',
                        kind: 'sofa',
                        name: '',
                        description: '',
                        icon: '🛋️',
                        thumbnail_url: '',
                        default_color: '#D8CFC4',
                        pricing_material_id: '',
                        unit_price: '',
                        model_url: '',
                        facade_base_style: 'modern-box',
                        facade_railing_style: 'glass',
                        facade_shading_type: 'none',
                        facade_cladding_material: 'none',
                        facade_column_style: 'minimal',
                        facade_has_led_trim: false,
                        facade_has_planter_box: false,
                        facade_short_label: '',
                        extra_metadata: {},
                      })
                    }
                    className="px-4 py-3 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-40 text-stone-950 text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer shadow-sm"
                  >
                    <Plus className="w-4 h-4" />
                    Thêm Vật phẩm / Vật liệu
                  </button>
                </div>
              </div>

              {!catalogData.can_edit && (
                <div className="rounded-2xl bg-amber-50 border-2 border-amber-300 p-4 text-xs sm:text-sm font-semibold text-amber-950 leading-relaxed">
                  🔒 <strong>Tính năng thêm/sửa Vật phẩm &amp; Mặt tiền riêng đang được tạm khóa</strong> trong cấu hình phân quyền của tài khoản (bạn vẫn xem 3D toàn bộ danh mục chuẩn bên dưới). Vui lòng liên hệ quản trị viên để kích hoạt quyền này.
                </div>
              )}

              {/* Search & Type Filter */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCatalogTypeFilter('all')}
                    className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                      catalogTypeFilter === 'all'
                        ? 'bg-stone-900 text-white'
                        : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    Tất cả ({mergedCatalog.length})
                  </button>
                  {Object.entries(COMPANY_ASSET_TYPE_LABELS).map(([tKey, tLabel]) => {
                    const cnt = mergedCatalog.filter((x) => x.row.asset_type === tKey).length;
                    if (cnt === 0) return null;
                    return (
                      <button
                        key={tKey}
                        type="button"
                        onClick={() => setCatalogTypeFilter(tKey)}
                        className={`px-3 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                          catalogTypeFilter === tKey
                            ? 'bg-stone-900 text-white'
                            : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                        }`}
                      >
                        {tLabel} ({cnt})
                      </button>
                    );
                  })}
                </div>
                <div className="relative w-full sm:w-64 shrink-0">
                  <Search className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={catalogSearch}
                    onChange={(e) => setCatalogSearch(e.target.value)}
                    placeholder="Tìm tên vật phẩm, mặt tiền..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium"
                  />
                </div>
              </div>

              {/* Unified Catalog Grid */}
              {visibleCatalog.length === 0 ? (
                <div className="bg-white rounded-3xl border border-stone-200 p-10 text-center text-stone-500 text-sm">
                  Không tìm thấy vật phẩm phù hợp.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {visibleCatalog.map(({ row, isCompanyOwned, hasSystemFallback }) => {
                    const linkedPrice = row.pricing_material_id
                      ? pricingById.get(row.pricing_material_id)
                      : undefined;
                    const displayPrice =
                      row.unit_price != null && row.unit_price > 0
                        ? formatVnd(row.unit_price)
                        : linkedPrice
                        ? `${formatVnd(linkedPrice.unit_price)} (${linkedPrice.unit})`
                        : null;
                    const thumbSrc = resolveCompanyImageUrl(row.thumbnail_url);

                    return (
                      <div
                        key={row.id}
                        className={`bg-white rounded-2xl border p-4 shadow-xs flex flex-col justify-between gap-3 ${
                          isCompanyOwned ? 'border-emerald-300 ring-1 ring-emerald-100' : 'border-stone-200'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="w-16 h-16 rounded-xl bg-stone-100 border border-stone-200 overflow-hidden shrink-0 flex items-center justify-center">
                            {thumbSrc ? (
                              <img
                                src={thumbSrc}
                                alt={row.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="text-2xl">{row.icon || '📦'}</span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="px-2 py-0.5 rounded-md bg-stone-100 text-stone-700 text-[10px] font-bold">
                                {COMPANY_ASSET_TYPE_LABELS[row.asset_type] || row.asset_type}
                              </span>
                              {isCompanyOwned && (
                                <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-extrabold">
                                  {hasSystemFallback ? 'Đã tùy chỉnh' : 'Mẫu riêng'}
                                </span>
                              )}
                            </div>
                            <div className="font-extrabold text-stone-900 text-sm leading-snug line-clamp-2">
                              {row.name}
                            </div>
                            {displayPrice ? (
                              <div className="text-xs font-extrabold text-emerald-700">
                                💰 {displayPrice}
                              </div>
                            ) : (
                              <div className="text-[11px] text-stone-400">Chưa gắn đơn giá riêng</div>
                            )}
                          </div>
                        </div>

                        {row.description && (
                          <p className="text-xs text-stone-600 line-clamp-2 leading-relaxed">
                            {row.description}
                          </p>
                        )}

                        <div className="flex items-center justify-between gap-1.5 pt-2 border-t border-stone-100">
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewAsset({
                                id: row.id,
                                slug: row.slug,
                                asset_type: row.asset_type,
                                category: row.category,
                                kind: row.kind,
                                name: row.name,
                                description: row.description,
                                icon: row.icon,
                                thumbnail_url: thumbSrc,
                                default_color: row.default_color,
                                metadata_json: row.metadata_json,
                              })
                            }
                            className="px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-900 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Xem 3D
                          </button>

                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={!catalogData.can_edit}
                              onClick={() => openCatalogModalFromRow(row, isCompanyOwned)}
                              className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5 text-amber-400" />
                              Sửa
                            </button>
                            {isCompanyOwned && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const msg = hasSystemFallback
                                    ? `Đặt lại "${row.name}" về mẫu mặc định ban đầu?`
                                    : `Xóa "${row.name}" khỏi kho của bạn?`;
                                  if (!window.confirm(msg)) return;
                                  await deleteCompanyCatalogAsset(row.id);
                                  invalidatePublicCatalogCache();
                                  notify(
                                    hasSystemFallback
                                      ? `Đã đặt lại "${row.name}" về mẫu mặc định.`
                                      : `Đã xóa "${row.name}".`
                                  );
                                  const [refreshedCat, refreshedDash] = await Promise.all([
                                    fetchCompanyCatalog(),
                                    fetchCompanyDashboard(),
                                  ]);
                                  setCatalogData(refreshedCat);
                                  setDashboard(refreshedDash);
                                }}
                                className="px-2.5 py-1.5 rounded-xl bg-stone-100 hover:bg-red-50 text-stone-700 hover:text-red-700 border border-stone-200 text-xs font-bold cursor-pointer"
                              >
                                {hasSystemFallback ? 'Mặc định' : 'Xóa'}
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </main>

      {/* ==================== MODAL: CREATE / EDIT PROJECT (BUILDER-FRIENDLY) ==================== */}
      {projectModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveProject}
            className="bg-white rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl border border-stone-200 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="bg-stone-900 text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg">
                  {projectModal.id ? '✏️ Cập nhật hồ sơ Công trình' : '🏗️ Khai báo Công trình mới'}
                </h3>
                <p className="text-xs text-stone-300">
                  Điền các thông tin cơ bản — hệ thống tự tạo sẵn các mốc động thổ, đổ móng, đổ mái, bàn giao cho bạn!
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto text-sm">
              {/* SECTION 1: CHỌN BẢN THIẾT KẾ TỪ ĐẦU (TỰ ĐỘNG ĐIỀN THÔNG SỐ & DỰ TOÁN) */}
              {(() => {
                const pickedDesign =
                  designsPicker.find((d) => d.id === projectModal.design_id) ||
                  (resolvedExternalDesign && resolvedExternalDesign.id === projectModal.design_id
                    ? resolvedExternalDesign
                    : null);
                const suggestedPricing = pickedDesign
                  ? computeSuggestedPricingForDesign(pickedDesign, projectModal.contract_type)
                  : null;
                const priceDiffers =
                  suggestedPricing &&
                  suggestedPricing.contractValue > 0 &&
                  Number(projectModal.contract_value || 0) !== suggestedPricing.contractValue;

                return (
                  <div className="rounded-2xl bg-amber-50/90 border-2 border-amber-300 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-extrabold text-amber-950 text-sm flex items-center gap-1.5">
                          <Link2 className="w-4 h-4 text-amber-700" />
                          1 · Chọn Bản thiết kế (không bắt buộc — tự điền thông số &amp; giá)
                        </div>
                        <div className="text-[11px] text-amber-900/80 mt-0.5">
                          Chọn thiết kế 3D đã lưu hoặc dán link thiết kế Ngôi Nhà Số để hệ thống tự điền tên nhà, số tầng, diện tích và giá dự toán ngay lập tức.
                        </div>
                      </div>
                      {pickedDesign && (
                        <button
                          type="button"
                          onClick={() => {
                            setResolvedExternalDesign(null);
                            setAutoFilledSnapshot(null);
                            setProjectModal({
                              ...projectModal,
                              design_id: '',
                              design_url: '',
                            });
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 cursor-pointer shrink-0"
                        >
                          ✕ Bỏ chọn thiết kế
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[11px] font-bold text-stone-700 block mb-1">
                          Chọn thiết kế 3D đã lưu trên hệ thống
                        </label>
                        <select
                          value={designsPicker.some((d) => d.id === projectModal.design_id) ? projectModal.design_id : ''}
                          onChange={(e) => {
                            const id = e.target.value;
                            if (!id) {
                              setResolvedExternalDesign(null);
                              setAutoFilledSnapshot(null);
                              setProjectModal({ ...projectModal, design_id: '', design_url: '' });
                              return;
                            }
                            const picked = designsPicker.find((d) => d.id === id);
                            if (picked) {
                              setResolvedExternalDesign(null);
                              applyDesignToProjectModal(picked);
                            }
                          }}
                          className="w-full px-3 py-2.5 rounded-xl border-2 border-amber-300 bg-white text-xs font-bold focus:border-amber-500 focus:outline-none"
                        >
                          <option value="">-- Chọn từ danh sách thiết kế 3D của bạn ({designsPicker.length}) --</option>
                          {designsPicker.map((d) => (
                            <option key={d.id} value={d.id}>
                              🏠 {d.name} ({d.land_width}×{d.land_depth}m · {d.floors} tầng
                              {d.total_floor_area_m2 ? ` · ${d.total_floor_area_m2}m² sàn` : ''}
                              {d.estimated_turnkey_vnd ? ` · ~${formatVnd(d.estimated_turnkey_vnd)}` : ''})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[11px] font-bold text-stone-700 block mb-1">
                          Hoặc dán link thiết kế (Ngôi Nhà Số / Google Drive...)
                        </label>
                        <div className="relative">
                          <input
                            value={projectModal.design_url}
                            onChange={(e) => handleProjectDesignUrlChange(e.target.value)}
                            placeholder="Dán link https://.../design/... để tự điền thông số"
                            className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-medium focus:border-amber-500 focus:outline-none"
                          />
                          {resolvingDesignLink && (
                            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-bold text-amber-700">
                              Đang đọc...
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {pickedDesign && (
                      <div className="rounded-xl bg-emerald-50 border border-emerald-300 p-3 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          {pickedDesign.thumbnail_url && (
                            <img
                              src={resolveCompanyImageUrl(pickedDesign.thumbnail_url)}
                              alt={pickedDesign.name}
                              className="w-16 h-12 rounded-lg object-cover border border-emerald-200 shrink-0 bg-white"
                            />
                          )}
                          <div className="text-xs text-emerald-950 min-w-0">
                            <div className="font-extrabold flex items-center gap-1.5 flex-wrap">
                              <span>✅ Đã tự động điền từ thiết kế:</span>
                              <span className="text-emerald-800 truncate">{pickedDesign.name}</span>
                            </div>
                            <div className="mt-0.5 text-[11px] text-emerald-900 leading-relaxed">
                              <strong>{pickedDesign.floors} tầng</strong> · Đất{' '}
                              <strong>{pickedDesign.land_area_m2} m²</strong> ({pickedDesign.land_width}×{pickedDesign.land_depth}m) · Tổng sàn{' '}
                              <strong>~{pickedDesign.total_floor_area_m2 || 0} m²</strong>
                              {pickedDesign.estimated_turnkey_vnd ? (
                                <>
                                  {' · '}Trọn gói <strong>{formatVnd(pickedDesign.estimated_turnkey_vnd)}</strong>
                                  {' · '}Phần thô <strong>{formatVnd(pickedDesign.estimated_rough_vnd || 0)}</strong>
                                </>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        {priceDiffers && suggestedPricing && (
                          <button
                            type="button"
                            onClick={() => {
                              const nextContract = String(suggestedPricing.contractValue);
                              const nextCost = String(suggestedPricing.estimatedCost);
                              setAutoFilledSnapshot({
                                designId: pickedDesign.id,
                                name: projectModal.name,
                                contractValue: nextContract,
                                estimatedCost: nextCost,
                              });
                              setProjectModal({
                                ...projectModal,
                                contract_value: nextContract,
                                estimated_cost: nextCost,
                              });
                            }}
                            className="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-extrabold cursor-pointer shrink-0"
                          >
                            Áp dụng lại giá dự toán ({formatVnd(suggestedPricing.contractValue)})
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* SECTION 2: BASIC INFO */}
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-3.5">
                <div className="font-extrabold text-stone-900 text-sm">
                  2 · Tên công trình, Loại thi công &amp; Thời gian
                </div>

                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1">Tên công trình *</label>
                  <input
                    required
                    value={projectModal.name}
                    onChange={(e) => setProjectModal({ ...projectModal, name: e.target.value })}
                    placeholder="VD: Nhà phố 3 tầng anh Minh — Thủ Đức"
                    className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-300 bg-white font-bold text-sm focus:border-amber-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1.5">Hình thức thi công</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {Object.entries(CONTRACT_TYPE_LABELS).map(([k, info]) => {
                      const active = projectModal.contract_type === k;
                      return (
                        <button
                          key={k}
                          type="button"
                          onClick={() => handleProjectContractTypeChange(k)}
                          className={`p-2.5 rounded-xl border-2 text-left transition-all cursor-pointer ${
                            active
                              ? 'border-stone-900 bg-stone-900 text-white'
                              : 'border-stone-200 bg-white hover:border-stone-400 text-stone-800'
                          }`}
                        >
                          <div className="text-xs font-extrabold">
                            {info.icon} {info.label}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Ngày bắt đầu / Khởi công *</label>
                    <input
                      type="date"
                      required
                      value={projectModal.start_date}
                      onChange={(e) => setProjectModal({ ...projectModal, start_date: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-300 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Ngày hoàn thiện dự kiến *</label>
                    <input
                      type="date"
                      required
                      value={projectModal.expected_end_date}
                      onChange={(e) => setProjectModal({ ...projectModal, expected_end_date: e.target.value })}
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-300 bg-white text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">Số tầng (để tạo mốc đổ mái)</label>
                    <div className="flex items-center gap-2 bg-white border-2 border-stone-300 rounded-xl px-2 py-1.5 justify-between">
                      <button
                        type="button"
                        onClick={() =>
                          setProjectModal({ ...projectModal, floors: Math.max(1, projectModal.floors - 1) })
                        }
                        className="w-8 h-8 rounded-lg bg-stone-100 hover:bg-stone-200 font-extrabold cursor-pointer"
                      >
                        −
                      </button>
                      <span className="font-extrabold text-base">{projectModal.floors} tầng</span>
                      <button
                        type="button"
                        onClick={() =>
                          setProjectModal({ ...projectModal, floors: Math.min(10, projectModal.floors + 1) })
                        }
                        className="w-8 h-8 rounded-lg bg-stone-100 hover:bg-stone-200 font-extrabold cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-1">
                    <label className="text-xs font-bold text-stone-700 block mb-1">Diện tích đất (m²)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={projectModal.land_area_m2}
                      onChange={(e) => setProjectModal({ ...projectModal, land_area_m2: e.target.value })}
                      placeholder="VD: 80"
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="text-xs font-bold text-stone-700 block mb-1">Tổng diện tích sàn (m²)</label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={projectModal.total_floor_area_m2}
                      onChange={(e) => setProjectModal({ ...projectModal, total_floor_area_m2: e.target.value })}
                      placeholder="VD: 240"
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-1">
                    <label className="text-xs font-bold text-stone-700 block mb-1">Địa chỉ công trình</label>
                    <input
                      value={projectModal.site_address}
                      onChange={(e) => setProjectModal({ ...projectModal, site_address: e.target.value })}
                      placeholder="Số nhà, đường, quận/huyện..."
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-semibold"
                    />
                  </div>
                </div>
              </div>

              {/* SECTION 3: CONTRACT VALUE & BUDGET */}
              <div className="rounded-2xl bg-amber-50/60 border border-amber-200 p-4 space-y-3">
                <div className="font-extrabold text-amber-950 text-sm">
                  3 · Giá trị hợp đồng &amp; Ngân sách dự chi (VNĐ)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">
                      Giá trị Hợp đồng ký với chủ nhà
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={projectModal.contract_value}
                      onChange={(e) => setProjectModal({ ...projectModal, contract_value: e.target.value })}
                      placeholder="VD: 1500000000"
                      className="w-full px-3.5 py-2.5 rounded-xl border-2 border-amber-300 bg-white font-extrabold text-sm tabular-nums"
                    />
                    {Number(projectModal.contract_value) > 0 && (
                      <div className="text-xs font-extrabold text-emerald-800 mt-1">
                        = {formatVndHumanWords(Number(projectModal.contract_value))}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-xs font-bold text-stone-700 block mb-1">
                      Dự chi vốn thi công (để theo dõi lãi/lỗ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={projectModal.estimated_cost}
                      onChange={(e) => setProjectModal({ ...projectModal, estimated_cost: e.target.value })}
                      placeholder="VD: 1200000000"
                      className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-300 bg-white font-extrabold text-sm tabular-nums"
                    />
                    {Number(projectModal.estimated_cost) > 0 && (
                      <div className="text-xs font-bold text-stone-600 mt-1">
                        = {formatVndHumanWords(Number(projectModal.estimated_cost))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* SECTION 4: CUSTOMER */}
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-extrabold text-stone-900 text-sm">4 · Khách hàng (Chủ nhà)</div>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineQuickContactMode(inlineQuickContactMode === 'customer' ? null : 'customer');
                      setInlineQuickName('');
                      setInlineQuickPhone('');
                      setInlineQuickSpecialty('');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-extrabold cursor-pointer"
                  >
                    + Thêm nhanh khách mới
                  </button>
                </div>

                <select
                  value={projectModal.customer_contact_id}
                  onChange={(e) => setProjectModal({ ...projectModal, customer_contact_id: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-300 bg-white text-xs sm:text-sm font-bold"
                >
                  <option value="">-- Chọn khách hàng từ danh bạ --</option>
                  {customerContacts.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.full_name}
                      {c.phone_number ? ` — ${c.phone_number}` : ''}
                    </option>
                  ))}
                </select>

                {inlineQuickContactMode === 'customer' && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 space-y-2">
                    <div className="text-xs font-bold text-amber-950">Thêm nhanh Chủ nhà mới:</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        value={inlineQuickName}
                        onChange={(e) => setInlineQuickName(e.target.value)}
                        placeholder="Họ tên chủ nhà *"
                        className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold"
                      />
                      <input
                        value={inlineQuickPhone}
                        onChange={(e) => setInlineQuickPhone(e.target.value)}
                        placeholder="Số điện thoại"
                        className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold"
                      />
                      <button
                        type="button"
                        disabled={!inlineQuickName.trim() || savingInlineContact}
                        onClick={handleSaveInlineQuickContact}
                        className="px-3 py-2 rounded-lg bg-stone-900 text-white text-xs font-extrabold cursor-pointer disabled:opacity-40"
                      >
                        {savingInlineContact ? 'Đang lưu...' : '✓ Lưu & Chọn luôn'}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* SECTION 5: MULTI-SUPPLIERS SELECTION */}
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-extrabold text-stone-900 text-sm">
                      5 · Nhà cung cấp VLXD &amp; Đội thợ (chọn 1 hoặc nhiều)
                    </div>
                    <div className="text-[11px] text-stone-500">
                      Bấm chọn các nhà cung cấp sắt thép, bê tông, gạch ốp, điện nước phục vụ công trình này
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setInlineQuickContactMode(inlineQuickContactMode === 'supplier' ? null : 'supplier');
                      setInlineQuickName('');
                      setInlineQuickPhone('');
                      setInlineQuickSpecialty('');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-extrabold cursor-pointer"
                  >
                    + Thêm nhanh NCC mới
                  </button>
                </div>

                {inlineQuickContactMode === 'supplier' && (
                  <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 space-y-2">
                    <div className="text-xs font-bold text-amber-950">Thêm nhanh Nhà cung cấp VLXD mới:</div>
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                      <input
                        value={inlineQuickName}
                        onChange={(e) => setInlineQuickName(e.target.value)}
                        placeholder="Tên cửa hàng / NCC *"
                        className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold"
                      />
                      <input
                        value={inlineQuickSpecialty}
                        onChange={(e) => setInlineQuickSpecialty(e.target.value)}
                        placeholder="Cung cấp gì? (Thép, Cát...)"
                        className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold"
                      />
                      <input
                        value={inlineQuickPhone}
                        onChange={(e) => setInlineQuickPhone(e.target.value)}
                        placeholder="Số điện thoại"
                        className="px-3 py-2 rounded-lg border border-amber-300 bg-white text-xs font-semibold"
                      />
                      <button
                        type="button"
                        disabled={!inlineQuickName.trim() || savingInlineContact}
                        onClick={handleSaveInlineQuickContact}
                        className="px-3 py-2 rounded-lg bg-stone-900 text-white text-xs font-extrabold cursor-pointer disabled:opacity-40"
                      >
                        {savingInlineContact ? 'Đang lưu...' : '✓ Lưu & Gắn ngay'}
                      </button>
                    </div>
                  </div>
                )}

                {supplierContacts.length === 0 ? (
                  <div className="text-xs text-stone-500 p-3 rounded-xl bg-white border border-dashed border-stone-300 text-center">
                    Chưa có nhà cung cấp nào trong danh bạ — bấm <strong>+ Thêm nhanh NCC mới</strong> ở trên nhé!
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {supplierContacts.map((sup) => {
                      const pickedIdx = projectModal.suppliers.findIndex((s) => s.contact_id === sup.id);
                      const isPicked = pickedIdx >= 0;
                      return (
                        <div
                          key={sup.id}
                          className={`rounded-xl border-2 p-2.5 transition-all ${
                            isPicked
                              ? 'border-emerald-600 bg-emerald-50/70'
                              : 'border-stone-200 bg-white hover:border-stone-300'
                          }`}
                        >
                          <label className="flex items-start gap-2.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isPicked}
                              onChange={() => {
                                setProjectModal((prev) => {
                                  if (!prev) return prev;
                                  if (isPicked) {
                                    return {
                                      ...prev,
                                      suppliers: prev.suppliers.filter((s) => s.contact_id !== sup.id),
                                    };
                                  }
                                  return {
                                    ...prev,
                                    suppliers: [
                                      ...prev.suppliers,
                                      { contact_id: sup.id, supply_scope: sup.specialty || '' },
                                    ],
                                  };
                                });
                              }}
                              className="mt-1 w-4 h-4 accent-emerald-600"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-extrabold text-stone-900 truncate">
                                {sup.contact_role === 'subcontractor' ? '👷' : '🚚'} {sup.full_name}
                              </div>
                              <div className="text-[11px] text-stone-500 truncate">
                                {sup.specialty || 'Nhà cung cấp VLXD'}
                                {sup.phone_number ? ` · ${sup.phone_number}` : ''}
                              </div>
                            </div>
                          </label>
                          {isPicked && (
                            <input
                              value={projectModal.suppliers[pickedIdx].supply_scope}
                              onChange={(e) => {
                                const val = e.target.value;
                                setProjectModal((prev) => {
                                  if (!prev) return prev;
                                  const next = [...prev.suppliers];
                                  next[pickedIdx] = { ...next[pickedIdx], supply_scope: val };
                                  return { ...prev, suppliers: next };
                                });
                              }}
                              placeholder="Hạng mục cung cấp cho nhà này..."
                              className="mt-2 w-full px-2.5 py-1.5 rounded-lg border border-emerald-300 bg-white text-[11px] font-semibold"
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SECTION 5: AUTO MILESTONES WITH SELECTABLE CHECKLIST (DEFAULT ALL CHECKED) */}
              {!projectModal.id && (() => {
                const templateMilestones = getDefaultMilestonePreview(
                  projectModal.floors,
                  projectModal.contract_type
                );
                const excludedSet = new Set(projectModal.excluded_milestone_codes);
                const selectedCount = templateMilestones.filter((m) => !excludedSet.has(m.code)).length;
                const allSelected = selectedCount === templateMilestones.length;

                return (
                  <div className="rounded-2xl bg-emerald-50 border-2 border-emerald-200 p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <label className="flex items-start gap-3 cursor-pointer flex-1 min-w-[220px]">
                        <input
                          type="checkbox"
                          checked={projectModal.auto_generate_milestones}
                          onChange={(e) =>
                            setProjectModal({
                              ...projectModal,
                              auto_generate_milestones: e.target.checked,
                            })
                          }
                          className="mt-0.5 w-5 h-5 accent-emerald-600"
                        />
                        <div className="text-xs text-emerald-950 leading-relaxed">
                          <strong className="text-sm block">
                            ✓ Tự động tạo bộ mốc chuẩn ngành xây dựng ({projectModal.floors} tầng)
                          </strong>
                          <span>
                            Mặc định chọn tất cả — bạn có thể bỏ tích những mốc không cần dùng cho công trình này.
                          </span>
                        </div>
                      </label>

                      {projectModal.auto_generate_milestones && (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="px-2.5 py-1 rounded-full bg-emerald-700 text-white text-[11px] font-extrabold">
                            Đã chọn {selectedCount}/{templateMilestones.length} mốc
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setProjectModal({
                                ...projectModal,
                                excluded_milestone_codes: allSelected
                                  ? templateMilestones.map((m) => m.code)
                                  : [],
                              })
                            }
                            className="px-2.5 py-1 rounded-lg bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-900 text-[11px] font-bold cursor-pointer"
                          >
                            {allSelected ? 'Bỏ chọn hết' : 'Chọn tất cả'}
                          </button>
                        </div>
                      )}
                    </div>

                    {projectModal.auto_generate_milestones && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                        {templateMilestones.map((ms, idx) => {
                          const isChecked = !excludedSet.has(ms.code);
                          const phaseMeta = PHASE_LABELS[ms.phase] || PHASE_LABELS.prep;
                          return (
                            <label
                              key={ms.code}
                              className={`flex items-start gap-2.5 p-2.5 rounded-xl border transition-all cursor-pointer ${
                                isChecked
                                  ? 'bg-white border-emerald-300 shadow-2xs'
                                  : 'bg-white/50 border-stone-200 opacity-60'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={() => {
                                  setProjectModal((prev) => {
                                    if (!prev) return prev;
                                    const nextExcluded = isChecked
                                      ? [...prev.excluded_milestone_codes, ms.code]
                                      : prev.excluded_milestone_codes.filter((c) => c !== ms.code);
                                    return { ...prev, excluded_milestone_codes: nextExcluded };
                                  });
                                }}
                                className="mt-0.5 w-4 h-4 accent-emerald-600 shrink-0"
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10px] font-extrabold text-stone-400">#{idx + 1}</span>
                                  <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${phaseMeta.color}`}>
                                    {phaseMeta.label}
                                  </span>
                                  {ms.payment_trigger_percent ? (
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                      Thu {ms.payment_trigger_percent}%
                                    </span>
                                  ) : null}
                                </div>
                                <div className="text-xs font-extrabold text-stone-900 leading-snug">
                                  {ms.title}
                                </div>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            <div className="px-6 py-4 bg-stone-50 border-t border-stone-200 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setProjectModal(null)}
                className="px-4 py-2.5 rounded-xl bg-white border border-stone-300 text-stone-700 text-xs sm:text-sm font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingProject}
                className="px-6 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-2 shadow-sm"
              >
                {savingProject && <Loader2 className="w-4 h-4 animate-spin" />}
                {projectModal.id ? 'Lưu thay đổi công trình' : '✓ Tạo công trình & Lịch trình ngay'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: ADD / EDIT CONTACT (GUEST OR LINKED USER) ==================== */}
      {contactModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveContactModal}
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-stone-200 space-y-4 my-auto"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-stone-900">
                {contactModal.id ? '✏️ Sửa thông tin liên hệ' : '👤 Thêm Khách hàng / Nhà cung cấp'}
              </h3>
              <button
                type="button"
                onClick={() => setContactModal(null)}
                className="p-1.5 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Role Selector */}
            <div className="grid grid-cols-3 gap-2 text-xs">
              {(
                [
                  ['customer', '🏠 Khách hàng'],
                  ['supplier', '🚚 Nhà cung cấp'],
                  ['subcontractor', '👷 Đội thợ'],
                ] as const
              ).map(([r, lbl]) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setContactModal({ ...contactModal, contact_role: r })}
                  className={`py-2.5 rounded-xl border-2 font-extrabold cursor-pointer ${
                    contactModal.contact_role === r
                      ? 'border-stone-900 bg-stone-900 text-white'
                      : 'border-stone-200 bg-white text-stone-700'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {/* Optional Link to Registered User */}
            <div className="rounded-2xl bg-sky-50/70 border border-sky-200 p-3.5 space-y-2">
              <div className="text-xs font-extrabold text-sky-950 flex items-center gap-1.5">
                <Link2 className="w-4 h-4 text-sky-600" />
                Kết nối với tài khoản đã đăng ký trên Ngôi Nhà Số (không bắt buộc)
              </div>
              {contactModal.user_id ? (
                <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-xl border border-emerald-300 text-xs">
                  <span className="font-bold text-emerald-800">
                    ✓ Đang liên kết: {contactModal.linked_user_label || contactModal.user_id}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setContactModal({
                        ...contactModal,
                        user_id: '',
                        linked_user_label: '',
                        contact_type: 'guest',
                      })
                    }
                    className="text-red-600 font-bold cursor-pointer"
                  >
                    Gỡ liên kết
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <input
                      value={userSearchText}
                      onChange={(e) => setUserSearchText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchUsersForLink();
                        }
                      }}
                      placeholder="Nhập tên, SĐT hoặc email để tìm..."
                      className="flex-1 px-3 py-2 rounded-xl border border-sky-300 bg-white text-xs"
                    />
                    <button
                      type="button"
                      disabled={searchingUsers}
                      onClick={handleSearchUsersForLink}
                      className="px-3.5 py-2 rounded-xl bg-sky-700 text-white text-xs font-bold cursor-pointer"
                    >
                      {searchingUsers ? '...' : 'Tìm kiếm'}
                    </button>
                  </div>
                  {userCandidates.length > 0 && (
                    <div className="max-h-32 overflow-y-auto space-y-1 bg-white rounded-xl border border-sky-200 p-1.5">
                      {userCandidates.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            setContactModal({
                              ...contactModal,
                              contact_type: 'linked_user',
                              user_id: u.id,
                              linked_user_label: `${u.full_name} (${u.email})`,
                              full_name: contactModal.full_name || u.full_name,
                              phone_number: contactModal.phone_number || u.phone_number || '',
                              email: contactModal.email || u.email,
                              address: contactModal.address || u.address || '',
                            });
                            setUserCandidates([]);
                          }}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-sky-50 text-xs flex items-center justify-between cursor-pointer"
                        >
                          <span>
                            <strong>{u.full_name}</strong> · {u.email}
                            {u.phone_number ? ` · ${u.phone_number}` : ''}
                          </span>
                          <span className="text-sky-700 font-bold">Chọn</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="font-bold text-stone-700 block mb-1">
                  {contactModal.contact_role === 'customer'
                    ? 'Họ tên Khách hàng *'
                    : 'Tên Nhà cung cấp / Cửa hàng / Tổ đội *'}
                </label>
                <input
                  required
                  value={contactModal.full_name}
                  onChange={(e) => setContactModal({ ...contactModal, full_name: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-200 font-bold text-sm"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700 block mb-1">Số điện thoại</label>
                <input
                  value={contactModal.phone_number}
                  onChange={(e) => setContactModal({ ...contactModal, phone_number: e.target.value })}
                  placeholder="09xx..."
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 font-semibold"
                />
              </div>
              <div>
                <label className="font-bold text-stone-700 block mb-1">Email</label>
                <input
                  type="email"
                  value={contactModal.email}
                  onChange={(e) => setContactModal({ ...contactModal, email: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200"
                />
              </div>
              {contactModal.contact_role !== 'customer' && (
                <div className="sm:col-span-2">
                  <label className="font-bold text-stone-700 block mb-1">Chuyên cung cấp / Hạng mục</label>
                  <input
                    value={contactModal.specialty}
                    onChange={(e) => setContactModal({ ...contactModal, specialty: e.target.value })}
                    placeholder="VD: Sắt thép & Xi măng, Bê tông tươi, Gạch ốp lát, Điện nước..."
                    className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 font-semibold"
                  />
                </div>
              )}
              <div className="sm:col-span-2">
                <label className="font-bold text-stone-700 block mb-1">Địa chỉ</label>
                <input
                  value={contactModal.address}
                  onChange={(e) => setContactModal({ ...contactModal, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="font-bold text-stone-700 block mb-1">Ghi chú</label>
                <input
                  value={contactModal.notes}
                  onChange={(e) => setContactModal({ ...contactModal, notes: e.target.value })}
                  placeholder="Số tài khoản ngân hàng, chiết khấu, lưu ý..."
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setContactModal(null)}
                className="px-4 py-2.5 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingContact}
                className="px-5 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5"
              >
                {savingContact && <Loader2 className="w-4 h-4 animate-spin" />}
                Lưu vào danh bạ
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: COMPANY CUSTOM PRICING ==================== */}
      {pricingModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePricingModal}
            className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-stone-200 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base text-stone-900">
                {pricingModal.code || pricingModal.id
                  ? '✏️ Sửa đơn giá'
                  : '➕ Thêm hạng mục đơn giá mới'}
              </h3>
              <button
                type="button"
                onClick={() => setPricingModal(null)}
                className="p-1.5 rounded-xl hover:bg-stone-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Tên hạng mục *</label>
                <input
                  required
                  value={pricingModal.name}
                  onChange={(e) => setPricingModal({ ...pricingModal, name: e.target.value })}
                  placeholder="VD: Đơn giá xây phần thô & nhân công hoàn thiện"
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-200 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Nhóm hạng mục</label>
                  <select
                    value={pricingModal.category}
                    onChange={(e) => setPricingModal({ ...pricingModal, category: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold"
                  >
                    {Object.entries(PRICING_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-stone-700 text-xs block mb-1">Đơn vị tính</label>
                  <input
                    required
                    value={pricingModal.unit}
                    onChange={(e) => setPricingModal({ ...pricingModal, unit: e.target.value })}
                    placeholder="VNĐ/m², VNĐ/bộ, VNĐ/m dài..."
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 font-semibold text-xs"
                  />
                </div>
              </div>

              {(() => {
                const isCurrencyUnit = /vnđ|vnd|đ/i.test(pricingModal.unit || '');
                return (
                  <div>
                    <label className="font-extrabold text-stone-800 text-xs block mb-1">
                      {isCurrencyUnit ? 'Đơn giá (VNĐ) *' : `Giá trị / Định mức (${pricingModal.unit || 'số'}) *`}
                    </label>
                    <input
                      required
                      type="number"
                      min={0}
                      step="any"
                      value={pricingModal.unit_price}
                      onChange={(e) => setPricingModal({ ...pricingModal, unit_price: e.target.value })}
                      placeholder={isCurrencyUnit ? 'VD: 3800000' : 'VD: 13 hoặc 0.75'}
                      className="w-full px-4 py-3 rounded-2xl border-2 border-amber-300 bg-amber-50/40 font-extrabold text-lg tabular-nums"
                    />
                    {Number(pricingModal.unit_price) > 0 && (
                      <div className="text-xs font-extrabold text-emerald-800 mt-1">
                        {isCurrencyUnit
                          ? `= ${formatVndHumanWords(Number(pricingModal.unit_price))} / ${pricingModal.unit}`
                          : `= ${Number(pricingModal.unit_price)} ${pricingModal.unit}`}
                      </div>
                    )}
                  </div>
                );
              })()}

              <div>
                <label className="font-bold text-stone-700 text-xs block mb-1">Ghi chú / Quy cách vật tư</label>
                <textarea
                  rows={2}
                  value={pricingModal.description}
                  onChange={(e) => setPricingModal({ ...pricingModal, description: e.target.value })}
                  placeholder="VD: Thép Việt Nhật, xi măng Hà Tiên, gạch Tuynel Bình Dương..."
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPricingModal(null)}
                className="px-4 py-2.5 rounded-xl bg-stone-100 text-stone-700 text-xs font-bold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingPricing}
                className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5"
              >
                {savingPricing && <Loader2 className="w-4 h-4 animate-spin" />}
                Lưu đơn giá
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MODAL: COMPANY CATALOG ASSET (VẬT PHẨM & MẶT TIỀN RIÊNG — ĐỢT 3) ==================== */}
      {catalogModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveCatalogModal}
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl border border-stone-200 my-auto max-h-[92vh] flex flex-col"
          >
            <div className="bg-stone-900 text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h3 className="font-extrabold text-base sm:text-lg">
                  {catalogModal.id
                    ? '✏️ Cập nhật Vật phẩm / Mặt tiền'
                    : catalogModal.override_slug
                    ? '✏️ Chỉnh sửa theo thông số của bạn'
                    : catalogModal.asset_type === 'facade'
                    ? '🏛️ Tạo mẫu Mặt tiền riêng'
                    : '📦 Thêm Vật phẩm / Vật liệu mới'}
                </h3>
                <p className="text-xs text-stone-300">
                  Mọi thay đổi được lưu riêng cho công ty và tự động dùng khi thiết kế 3D &amp; tính dự toán.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatalogModal(null)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1">Loại mục *</label>
                  <select
                    disabled={Boolean(catalogModal.override_slug)}
                    value={catalogModal.asset_type}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setCatalogModal({
                        ...catalogModal,
                        asset_type: nextType,
                        category:
                          nextType === 'facade' || nextType === 'roof' || nextType === 'tum'
                            ? 'exterior'
                            : nextType === 'wallpaper' || nextType === 'floor_tile' || nextType === 'ceiling'
                            ? 'material'
                            : nextType === 'staircase'
                            ? 'structure'
                            : 'living',
                      });
                    }}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold disabled:bg-stone-100"
                  >
                    {Object.entries(COMPANY_ASSET_TYPE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-stone-700 block mb-1">Khu vực áp dụng</label>
                  <select
                    value={catalogModal.category}
                    onChange={(e) => setCatalogModal({ ...catalogModal, category: e.target.value })}
                    className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-bold"
                  >
                    {Object.entries(COMPANY_ASSET_CATEGORY_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-stone-700 block mb-1">Tên hiển thị *</label>
                <input
                  required
                  value={catalogModal.name}
                  onChange={(e) => setCatalogModal({ ...catalogModal, name: e.target.value })}
                  placeholder={
                    catalogModal.asset_type === 'facade'
                      ? 'VD: Mặt tiền Tân cổ điển ốp đá Moka'
                      : 'VD: Gạch Granite vân mây 80x80 cao cấp'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border-2 border-stone-300 font-bold text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-stone-700 block mb-1">Mô tả quy cách / vật liệu</label>
                <textarea
                  rows={2}
                  value={catalogModal.description}
                  onChange={(e) => setCatalogModal({ ...catalogModal, description: e.target.value })}
                  placeholder="Ghi chú kích thước, thương hiệu hoặc vật liệu để tư vấn chủ nhà..."
                  className="w-full px-3 py-2 rounded-xl border-2 border-stone-200 text-xs"
                />
              </div>

              {/* Đơn giá gắn vào vật phẩm */}
              <div className="rounded-2xl bg-emerald-50/70 border border-emerald-200 p-4 space-y-3">
                <div className="text-xs font-extrabold text-emerald-950">
                  💰 Đơn giá dự toán (tự cộng vào bảng báo giá khi dùng trên bản vẽ 3D)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-stone-700 block mb-1">
                      Nhập đơn giá trực tiếp (VNĐ)
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="any"
                      value={catalogModal.unit_price}
                      onChange={(e) => setCatalogModal({ ...catalogModal, unit_price: e.target.value })}
                      placeholder="VD: 12500000"
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-emerald-300 bg-white font-extrabold text-sm tabular-nums"
                    />
                    {Number(catalogModal.unit_price) > 0 && (
                      <div className="text-[11px] font-bold text-emerald-800 mt-1">
                        = {formatVndHumanWords(Number(catalogModal.unit_price))}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-stone-700 block mb-1">
                      Hoặc gắn theo mục trong Bảng đơn giá
                    </label>
                    <select
                      value={catalogModal.pricing_material_id}
                      onChange={(e) =>
                        setCatalogModal({ ...catalogModal, pricing_material_id: e.target.value })
                      }
                      className="w-full px-3 py-2.5 rounded-xl border-2 border-stone-200 bg-white text-xs font-semibold"
                    >
                      <option value="">-- Không liên kết mục đơn giá --</option>
                      {pricingData &&
                        [...pricingData.company_items, ...pricingData.system_defaults].map((pr) => (
                          <option key={pr.id} value={pr.id}>
                            {pr.name} — {formatPricingValue(pr.unit_price, pr.unit)} {pr.unit}
                          </option>
                        ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Tùy chọn Mặt tiền trực quan (không cần gõ JSON) */}
              {catalogModal.asset_type === 'facade' && (
                <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-4 space-y-3">
                  <div className="text-xs font-extrabold text-amber-950">
                    🏛️ Cấu hình Kiến trúc Mặt tiền 3D
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold text-stone-700 block mb-1">
                        Phong cách hình khối chính
                      </label>
                      <select
                        value={catalogModal.facade_base_style}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_base_style: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
                      >
                        {FACADE_BASE_STYLE_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-stone-700 block mb-1">Kiểu Lan can ban công</label>
                      <select
                        value={catalogModal.facade_railing_style}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_railing_style: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
                      >
                        {FACADE_RAILING_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-stone-700 block mb-1">Hệ lam che nắng</label>
                      <select
                        value={catalogModal.facade_shading_type}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_shading_type: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
                      >
                        {FACADE_SHADING_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-stone-700 block mb-1">Vật liệu ốp điểm nhấn</label>
                      <select
                        value={catalogModal.facade_cladding_material}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_cladding_material: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
                      >
                        {FACADE_CLADDING_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-stone-700 block mb-1">Kiểu cột mặt tiền</label>
                      <select
                        value={catalogModal.facade_column_style}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_column_style: e.target.value })
                        }
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
                      >
                        {FACADE_COLUMN_OPTIONS.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-stone-700 block mb-1">
                        Tên nút ngắn trên Studio 3D
                      </label>
                      <input
                        value={catalogModal.facade_short_label}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_short_label: e.target.value })
                        }
                        placeholder="VD: Đá Moka VIP"
                        maxLength={28}
                        className="w-full px-3 py-2 rounded-xl border border-amber-300 bg-white text-xs font-bold"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-4 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={catalogModal.facade_has_led_trim}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_has_led_trim: e.target.checked })
                        }
                        className="w-4 h-4 accent-amber-500"
                      />
                      Có đèn LED viền ban công buổi tối
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-stone-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={catalogModal.facade_has_planter_box}
                        onChange={(e) =>
                          setCatalogModal({ ...catalogModal, facade_has_planter_box: e.target.checked })
                        }
                        className="w-4 h-4 accent-emerald-600"
                      />
                      Có bồn hoa / cây xanh ban công
                    </label>
                  </div>
                </div>
              )}

              {/* Ảnh đại diện & Tệp 3D */}
              <div className="rounded-2xl bg-stone-50 border border-stone-200 p-4 space-y-3">
                <div className="text-xs font-extrabold text-stone-900">
                  🖼️ Hình ảnh minh họa &amp; Màu sắc
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  {catalogModal.thumbnail_url && (
                    <img
                      src={resolveCompanyImageUrl(catalogModal.thumbnail_url)}
                      alt="Xem trước"
                      className="w-16 h-16 rounded-xl object-cover border border-stone-300 bg-white"
                    />
                  )}
                  <div className="flex-1 min-w-[200px] space-y-1.5">
                    <div className="flex items-center gap-2">
                      <label className="px-3.5 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                        {uploadingCatalogFile ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5 text-amber-400" />
                        )}
                        Tải ảnh từ máy
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif"
                          className="hidden"
                          onChange={async (ev) => {
                            const f = ev.target.files?.[0];
                            ev.target.value = '';
                            if (!f) return;
                            setUploadingCatalogFile(true);
                            try {
                              const up = await uploadCompanyCatalogAssetFile(f, 'catalog');
                              setCatalogModal((prev) =>
                                prev ? { ...prev, thumbnail_url: up.url } : prev
                              );
                            } catch (err) {
                              setError(err instanceof Error ? err.message : 'Tải ảnh thất bại.');
                            } finally {
                              setUploadingCatalogFile(false);
                            }
                          }}
                        />
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-bold text-stone-600">Màu chủ đạo:</span>
                        <input
                          type="color"
                          value={catalogModal.default_color || '#E8E3D9'}
                          onChange={(e) =>
                            setCatalogModal({ ...catalogModal, default_color: e.target.value })
                          }
                          className="w-8 h-8 rounded-lg border border-stone-300 cursor-pointer"
                        />
                      </div>
                    </div>
                    <input
                      value={catalogModal.thumbnail_url}
                      onChange={(e) =>
                        setCatalogModal({ ...catalogModal, thumbnail_url: e.target.value })
                      }
                      placeholder="Hoặc dán đường dẫn hình ảnh..."
                      className="w-full px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                    />
                  </div>
                </div>

                {catalogModal.asset_type === 'furniture' && (
                  <div className="pt-2 border-t border-stone-200 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] text-stone-600">
                      <span className="font-bold text-stone-800">Mô hình 3D riêng (.glb)</span> (không bắt buộc — nếu không tải sẽ dùng dáng 3D chuẩn)
                    </div>
                    <label className="px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-300 text-stone-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer">
                      <Box className="w-3.5 h-3.5 text-amber-600" />
                      {catalogModal.model_url ? 'Đổi file 3D (.glb)' : 'Tải file 3D (.glb)'}
                      <input
                        type="file"
                        accept=".glb,.gltf"
                        className="hidden"
                        onChange={async (ev) => {
                          const f = ev.target.files?.[0];
                          ev.target.value = '';
                          if (!f) return;
                          setUploadingCatalogFile(true);
                          try {
                            const up = await uploadCompanyCatalogAssetFile(f, 'models');
                            setCatalogModal((prev) =>
                              prev ? { ...prev, model_url: up.url } : prev
                            );
                          } catch (err) {
                            setError(err instanceof Error ? err.message : 'Tải file 3D thất bại.');
                          } finally {
                            setUploadingCatalogFile(false);
                          }
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 bg-stone-50 border-t border-stone-200 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  setPreviewAsset({
                    asset_type: catalogModal.asset_type,
                    category: catalogModal.category,
                    kind: catalogModal.kind,
                    name: catalogModal.name || 'Xem trước 3D',
                    description: catalogModal.description,
                    icon: catalogModal.icon,
                    thumbnail_url: resolveCompanyImageUrl(catalogModal.thumbnail_url),
                    default_color: catalogModal.default_color || undefined,
                    metadata_json:
                      catalogModal.asset_type === 'facade'
                        ? {
                            base_style: catalogModal.facade_base_style,
                            railing_style: catalogModal.facade_railing_style,
                            shading_type: catalogModal.facade_shading_type,
                            cladding_material: catalogModal.facade_cladding_material,
                            column_style: catalogModal.facade_column_style,
                            has_led_trim: catalogModal.facade_has_led_trim,
                            has_planter_box: catalogModal.facade_has_planter_box,
                          }
                        : catalogModal.model_url
                        ? { model_url: catalogModal.model_url }
                        : {},
                  })
                }
                className="px-4 py-2.5 rounded-xl bg-sky-100 hover:bg-sky-200 text-sky-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Eye className="w-4 h-4" />
                Xem thử 3D ngay
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setCatalogModal(null)}
                  className="px-4 py-2.5 rounded-xl bg-white border border-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={savingCatalog}
                  className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs sm:text-sm font-extrabold cursor-pointer inline-flex items-center gap-1.5"
                >
                  {savingCatalog && <Loader2 className="w-4 h-4 animate-spin" />}
                  Lưu vào kho
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* ==================== MOBILE BOTTOM NAVIGATION BAR (APP-STYLE) ==================== */}
      <nav
        aria-label="Điều hướng Quản lý công trình"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-stone-200 shadow-[0_-6px_24px_rgba(28,25,23,0.08)]"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
      >
        <div className="grid grid-cols-5 h-16 max-w-lg mx-auto">
          {(
            [
              ['dashboard', LayoutDashboard, 'Tổng quan', null],
              ['projects', HardHat, 'Công trình', projects.length > 0 ? projects.length : null],
              ['contacts', Users, 'Danh bạ', contacts.length > 0 ? contacts.length : null],
              ['pricing', Calculator, 'Đơn giá', null],
              ['catalog', Package, 'Vật phẩm', null],
            ] as const
          ).map(([id, Icon, label, badge]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setTab(id);
                  if (id !== 'projects') setSelectedProject(null);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`relative flex flex-col items-center justify-center gap-1 px-1 transition-colors cursor-pointer ${
                  active ? 'text-amber-700' : 'text-stone-500 hover:text-stone-800'
                }`}
              >
                {active && (
                  <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-b-full bg-amber-500" />
                )}
                <div className="relative">
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`} />
                  {badge !== null && (
                    <span
                      className={`absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full text-[9px] font-extrabold flex items-center justify-center ${
                        active ? 'bg-amber-500 text-stone-950' : 'bg-stone-200 text-stone-700'
                      }`}
                    >
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </div>
                <span className={`text-[10px] leading-none truncate max-w-full ${active ? 'font-extrabold' : 'font-semibold'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ==================== WELCOME DIALOG: 30-DAY PRO TRIAL FOR NEW CONTRACTORS ==================== */}
      {welcomeTrialModal && (
        <div className="fixed inset-0 z-50 bg-stone-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-md w-full overflow-hidden shadow-2xl border-2 border-amber-300 my-auto">
            <div className="bg-gradient-to-br from-stone-900 via-stone-800 to-amber-950 text-white p-6 text-center space-y-2.5 relative">
              <button
                type="button"
                onClick={() => setWelcomeTrialModal(null)}
                className="absolute top-3.5 right-3.5 p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-stone-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
              <div className="w-14 h-14 rounded-2xl bg-amber-400 text-stone-950 flex items-center justify-center mx-auto shadow-lg">
                <Crown className="w-8 h-8" />
              </div>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/20 border border-amber-400/40 text-amber-300 text-xs font-extrabold">
                🎉 Ưu đãi dành riêng cho Nhà thầu mới
              </div>
              <h3 className="text-xl font-extrabold leading-snug">
                Chào mừng {welcomeTrialModal.full_name}!
              </h3>
              <p className="text-xs sm:text-sm text-stone-200 leading-relaxed">
                Bạn đã được kích hoạt ưu đãi dùng thử{' '}
                <strong className="text-amber-300">MIỄN PHÍ 30 ngày</strong> gói{' '}
                <strong className="text-white">{welcomeTrialModal.trial_plan_name}</strong>
                {welcomeTrialModal.trial_ends_at
                  ? ` (hiệu lực đến ${formatDateVN(welcomeTrialModal.trial_ends_at)})`
                  : ''}
                .
              </p>
            </div>

            <div className="p-5 sm:p-6 space-y-4">
              <div className="rounded-2xl bg-amber-50/70 border border-amber-200 p-4 space-y-2 text-xs text-stone-800">
                <div className="font-extrabold text-amber-950 text-xs uppercase tracking-wide">
                  Quyền lợi đã mở sẵn cho tài khoản của bạn:
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Quản lý tới <strong>25 công trình</strong> song song cùng bộ mốc tiến độ chuẩn xây dựng.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Sổ sách <strong>Thu – Chi</strong>, phụ lục phát sinh, xuất Excel &amp; <strong>In Phiếu Quyết toán</strong>.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Tùy chỉnh <strong>Bảng đơn giá</strong>, <strong>Kho vật phẩm &amp; mặt tiền riêng</strong> đồng bộ vào Thiết kế 3D.
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <span>
                    Gửi link theo dõi tiến độ trực tiếp cho Chủ nhà (ẩn hoàn toàn sổ chi nội bộ).
                  </span>
                </div>
              </div>

              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => {
                    setWelcomeTrialModal(null);
                    setTab('projects');
                    openNewProjectModal();
                  }}
                  className="w-full py-3.5 px-5 rounded-2xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md cursor-pointer transition-colors"
                >
                  <Plus className="w-5 h-5 stroke-[2.5]" />
                  Tạo công trình đầu tiên ngay
                </button>
                <button
                  type="button"
                  onClick={() => setWelcomeTrialModal(null)}
                  className="w-full py-2.5 px-4 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-bold cursor-pointer"
                >
                  Khám phá bảng điều hành trước
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================== 3D PREVIEW MODAL FOR COMPANY ASSETS ==================== */}
      {previewAsset && (
        <AdminAsset3DPreviewModal asset={previewAsset} onClose={() => setPreviewAsset(null)} />
      )}
    </div>
  );
};
