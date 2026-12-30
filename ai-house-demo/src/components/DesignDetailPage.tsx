import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Building2,
  Calculator,
  Check,
  Copy,
  DoorOpen,
  Eye,
  Heart,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  Loader2,
  Maximize2,
  MessageCircle,
  Minimize2,
  Moon,
  Paintbrush,
  Save,
  Send,
  Share2,
  Sparkles,
  Sun,
  Sunset,
  Trash2,
  Wand2,
} from 'lucide-react';
import { getFacadeStyleInfo, HOUSE_TEMPLATES } from '../data/houseTemplates';
import { DEFAULT_PAINT_CONFIG, PAINT_ZONE_LABELS } from '../data/paintPalettes';
import {
  adminListTemplates,
  AdminTemplateItem,
  adminUpdateTemplate,
  AuthUser,
} from '../services/authApi';
import {
  CompositeGalleryItem,
  deleteDesignCommentApi,
  DesignCommentItem,
  fetchDesignEngagement,
  fetchDesignFromBackend,
  fetchPublicCatalogAssets,
  fetchPublicPricingMaterials,
  fetchPublicTemplates,
  getGuestSessionId,
  postDesignCommentApi,
  PublicCatalogAssetRow,
  PublicPricingMaterial,
  recordDesignView,
  renameDesignApi,
  syncDesignToBackend,
  toggleDesignLikeApi,
} from '../services/backendApi';
import { ArchitecturalConcept, CameraViewMode, HouseConfig, LightingMode, PaintZone } from '../types/house';
import { calculatePaintEstimate, formatVND, getFloorSpaceAudit, getUnifiedFloorAreaM2 } from '../utils/calculations';
import { shouldUseSolverV2ForConfig, solveIrregularConfigV2 } from '../utils/solverV2/adapterV2';
import { isIrregularLandPolygon } from '../utils/landPolygon';
import { buildIrregularShellPlan } from '../utils/layoutEngine/polygonSolver';
import { computeBuildingLayout } from '../utils/roomLayout';
import { applyPageSEO } from '../utils/seo';
import { listSavedDesigns, upsertSavedDesign } from '../utils/storage';
import { Floorplan2DViewer } from './Floorplan2DViewer';
import { House3DViewer } from './House3DViewer';

interface DesignDetailPageProps {
  designSlugOrId: string;
  baseInitialConfig: HouseConfig;
  currentUser: AuthUser | null;
  onOpenLogin: () => void;
  onBackHome: () => void;
  onCloneToStudio: (config: HouseConfig, concept: ArchitecturalConcept | null, title: string) => void;
  onEditOwnDesign?: (
    designId: string,
    config: HouseConfig,
    concept: ArchitecturalConcept | null,
    title: string,
    isPublic?: boolean
  ) => void;
  onAdminEditTemplate?: (tpl: AdminTemplateItem) => void;
}

const ROOF_NAMES: Record<HouseConfig['roofType'], string> = {
  flat: 'Mái bằng hiện đại',
  japanese: 'Mái Nhật 4 dốc',
  thai: 'Mái Thái chữ A',
  'half-terrace': 'Mái lửng kèm sân phơi',
  'tum-terrace': 'Tầng tum + Sân thượng',
};

const STAIR_NAMES: Record<NonNullable<HouseConfig['stairMaterial']>, string> = {
  concrete: 'Bê tông đúc sẵn áp tường',
  wood: 'Gỗ hiện đại',
  stone: 'Đá Marble',
  glass: 'Kính cường lực',
  steel: 'Xương cá sắt',
};

export const DesignDetailPage: React.FC<DesignDetailPageProps> = ({
  designSlugOrId,
  baseInitialConfig,
  currentUser,
  onOpenLogin,
  onBackHome,
  onCloneToStudio,
  onEditOwnDesign,
  onAdminEditTemplate,
}) => {
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [title, setTitle] = useState('Thiết kế nhà 3D');
  const [serverDesignMeta, setServerDesignMeta] = useState<{
    id: string;
    user_id?: string | null;
    session_id?: string | null;
    is_public?: boolean;
  } | null>(null);
  const [isRenamingTitle, setIsRenamingTitle] = useState(false);
  const [renameTitleDraft, setRenameTitleDraft] = useState('');
  const [savingTitleRename, setSavingTitleRename] = useState(false);
  const [config, setConfig] = useState<HouseConfig>(baseInitialConfig);
  const [concept, setConcept] = useState<ArchitecturalConcept | null>(null);
  const [compositeUrl, setCompositeUrl] = useState<string | null>(null);
  const [compositeGallery, setCompositeGallery] = useState<CompositeGalleryItem[]>([]);
  const [thumbnailUrl, setThumbnailUrl] = useState<string>('/static/previews/templates/tropical-curved-3f.svg');

  const [viewMode, setViewMode] = useState<'3d' | '2d' | 'composite'>('3d');
  const [cameraViewMode, setCameraViewMode] = useState<CameraViewMode>('exterior');
  const [cutawayFloor, setCutawayFloor] = useState<number>(1);
  const [selectedRoomId, setSelectedRoomId] = useState<string>('f1-living');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);

  // Social engagement state (Views, Likes in design_likes, Comments in design_comments)
  const [viewCount, setViewCount] = useState<number>(1);
  const [likeCount, setLikeCount] = useState<number>(0);
  const [likedByMe, setLikedByMe] = useState<boolean>(false);
  const [comments, setComments] = useState<DesignCommentItem[]>([]);
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [socialNotice, setSocialNotice] = useState<string | null>(null);

  // Local 3D edit tracking -> allow saving edits directly as a brand-new design!
  const [hasLocalEdits, setHasLocalEdits] = useState(false);
  const [savingAsNew, setSavingAsNew] = useState(false);
  const [savingAdminOverwrite, setSavingAdminOverwrite] = useState(false);
  const isTemplateDesign = designSlugOrId.startsWith('tpl-');
  const templateSlug = isTemplateDesign ? designSlugOrId.slice(4) : null;
  const isAdmin = currentUser?.role === 'ADMIN';
  const isOwnDesign = Boolean(
    !isTemplateDesign &&
      serverDesignMeta &&
      (isAdmin ||
        (currentUser && serverDesignMeta.user_id && serverDesignMeta.user_id === currentUser.id) ||
        (!serverDesignMeta.user_id && serverDesignMeta.session_id && serverDesignMeta.session_id === getGuestSessionId()))
  );

  const handleSaveTitleRename = async () => {
    if (!serverDesignMeta || !renameTitleDraft.trim() || savingTitleRename) return;
    setSavingTitleRename(true);
    try {
      const updated = await renameDesignApi(serverDesignMeta.id, renameTitleDraft.trim());
      if (updated) {
        setTitle(updated.name);
        setIsRenamingTitle(false);
        setSocialNotice(`✅ Đã đổi tên thiết kế thành "${updated.name}"!`);
      } else {
        setSocialNotice('Không thể đổi tên thiết kế (kiểm tra quyền sở hữu).');
      }
    } finally {
      setSavingTitleRename(false);
    }
  };

  const handleAdminOverwriteTemplate = async () => {
    if (!isAdmin || !templateSlug || savingAdminOverwrite) return;
    setSavingAdminOverwrite(true);
    setSocialNotice(null);
    try {
      const allTpls = await adminListTemplates();
      const target = allTpls.find((t) => t.slug === templateSlug);
      if (!target) {
        setSocialNotice(`Không tìm thấy mẫu "${templateSlug}" trong cơ sở dữ liệu Admin.`);
        return;
      }
      const nextSpecs = `${config.landWidth}×${config.landDepth}m • ${config.floors} tầng • ${config.bedrooms} PN`;
      await adminUpdateTemplate(target.id, {
        ...target,
        specs_label: nextSpecs,
        main_hex: config.paint.mainWall.hex,
        accent_hex: config.paint.accentWall.hex,
        roof_hex: config.paint.roof.hex,
        preset_json: config as unknown as Record<string, unknown>,
      });
      await fetchPublicTemplates(true);
      setHasLocalEdits(false);
      setSocialNotice(`✅ Đã lưu đè thiết kế mới lên mẫu gốc "${target.name}"!`);
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'Lưu đè mẫu gốc thất bại.');
    } finally {
      setSavingAdminOverwrite(false);
    }
  };

  const handleOpenAdminTemplateStudio = async () => {
    if (!isAdmin || !templateSlug || !onAdminEditTemplate) return;
    try {
      const allTpls = await adminListTemplates();
      const target = allTpls.find((t) => t.slug === templateSlug);
      if (target) {
        onAdminEditTemplate({
          ...target,
          preset_json: config as unknown as Record<string, unknown>,
        });
      }
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'Không thể tải dữ liệu mẫu từ Admin.');
    }
  };
  const [savedNewDesign, setSavedNewDesign] = useState<{ id: string; name: string } | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const applyLocalEdit = (updater: (prev: HouseConfig) => HouseConfig) => {
    setConfig(updater);
    setHasLocalEdits(true);
    setSavedNewDesign(null);
    setSaveError(null);
  };

  const handleSaveAsNewDesign = async () => {
    if (savingAsNew) return;
    setSavingAsNew(true);
    setSaveError(null);
    try {
      const baseName = title.replace(/\s*\(Tùy chỉnh\)$/i, '').trim();
      const shortGuest = getGuestSessionId().replace(/^fp_/i, '').slice(-4).toUpperCase() || 'GUEST';
      const ownerTag = currentUser?.full_name?.trim() || `Khách_${shortGuest}`;
      const newName = `${baseName} của ${ownerTag}`;
      const serverRes = await syncDesignToBackend({
        designId: undefined,
        userId: currentUser?.id || undefined,
        authorName: ownerTag,
        name: newName,
        status: 'saved',
        isPublic: false,
        source: 'manual',
        revisionNote: 'Tạo thiết kế mới từ chỉnh sửa trực tiếp trên trang tham quan 3D',
        templateSlug: designSlugOrId.startsWith('tpl-') ? designSlugOrId.slice(4) : undefined,
        config,
        concept,
        thumbnailUrl,
        createRevision: true,
      });
      const newId = serverRes?.id || `local-${Date.now()}`;
      upsertSavedDesign({
        id: newId,
        name: newName,
        savedAt: Date.now(),
        config,
        thumbnail: thumbnailUrl,
      });
      setHasLocalEdits(false);
      setSavedNewDesign({
        id: newId,
        name: newName,
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Không thể lưu thiết kế mới. Vui lòng thử lại.');
    } finally {
      setSavingAsNew(false);
    }
  };

  useEffect(() => {
    let active = true;
    // Record view & load engagement (likes + comments)
    recordDesignView(designSlugOrId).then((res) => {
      if (active && res) {
        setViewCount(res.view_count);
        setLikeCount(res.like_count);
      }
    });
    fetchDesignEngagement(designSlugOrId).then((data) => {
      if (active && data) {
        setViewCount((prev) => Math.max(prev, data.view_count));
        setLikeCount(data.like_count);
        setLikedByMe(data.liked_by_me);
        setComments(data.comments);
      }
    });
    return () => {
      active = false;
    };
  }, [designSlugOrId, currentUser?.id]);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setNotFound(false);
      setHasLocalEdits(false);
      setSavedNewDesign(null);
      setSaveError(null);

      // 1. Check built-in/DB template slug: /design/tpl-<slug>
      if (designSlugOrId.startsWith('tpl-')) {
        const slug = designSlugOrId.slice(4);
        const liveList = await fetchPublicTemplates();
        const tpl = liveList.find((t) => t.id === slug) || HOUSE_TEMPLATES.find((t) => t.id === slug);
        if (tpl) {
          const merged: HouseConfig = {
            ...baseInitialConfig,
            ...tpl.preset,
            studioBackdrop: 'garden',
            userNotes: tpl.samplePrompt,
            paint: {
              ...DEFAULT_PAINT_CONFIG,
              mainWall: { ...DEFAULT_PAINT_CONFIG.mainWall, hex: tpl.mainHex, name: `Tông mẫu (${tpl.mainHex})` },
              accentWall: { ...DEFAULT_PAINT_CONFIG.accentWall, hex: tpl.accentHex, name: `Điểm nhấn (${tpl.accentHex})` },
              roof: { ...DEFAULT_PAINT_CONFIG.roof, hex: tpl.roofHex, name: `Mái (${tpl.roofHex})` },
            },
          };
          if (!cancelled) {
            setTitle(tpl.name);
            setConfig(merged);
            setConcept({
              title: tpl.name,
              tagline: tpl.summary,
              highlights: [
                `Diện tích khu đất ${tpl.preset.landWidth}m × ${tpl.preset.landDepth}m, ${tpl.preset.floors} tầng`,
                `Mặt tiền ${getFacadeStyleInfo(tpl.preset.facadeStyle).label}`,
                `${tpl.preset.bedrooms} phòng ngủ • ${tpl.preset.bathrooms} nhà vệ sinh`,
              ],
              colorStory: `Bảng màu hài hòa giữa sơn chính ${tpl.mainHex}, điểm nhấn ${tpl.accentHex} và mái ${tpl.roofHex}.`,
              usedRealAI: false,
            });
            setThumbnailUrl(tpl.thumbnailUrl || `/static/previews/templates/${tpl.id}.svg`);
            setLoading(false);
          }
          return;
        }
      }

      // 2. Check localStorage saved designs (instant for local shares)
      const localSaved = listSavedDesigns().find((d) => d.id === designSlugOrId);
      if (localSaved) {
        if (!cancelled) {
          setTitle(localSaved.name);
          setConfig({ ...baseInitialConfig, ...localSaved.config, studioBackdrop: 'garden' });
          setConcept(null);
          if (localSaved.thumbnail) setThumbnailUrl(localSaved.thumbnail);
          setLoading(false);
        }
        return;
      }

      // 3. Check PostgreSQL backend GET /api/v1/designs/{id}
      const serverDesign = await fetchDesignFromBackend(designSlugOrId);
      if (serverDesign && !cancelled) {
        setServerDesignMeta({
          id: serverDesign.id,
          user_id: serverDesign.user_id,
          session_id: serverDesign.guest_session_id,
          is_public: serverDesign.is_public,
        });
        setTitle(serverDesign.name);
        setConfig({ ...baseInitialConfig, ...serverDesign.config_json, studioBackdrop: 'garden' });
        setConcept(serverDesign.concept_json || null);
        if (serverDesign.composite_image_url) setCompositeUrl(serverDesign.composite_image_url);
        if (Array.isArray(serverDesign.composite_gallery) && serverDesign.composite_gallery.length > 0) {
          setCompositeGallery(serverDesign.composite_gallery);
          if (!serverDesign.composite_image_url) {
            setCompositeUrl(serverDesign.composite_gallery[serverDesign.composite_gallery.length - 1].url);
          }
        }
        if (serverDesign.thumbnail_url) setThumbnailUrl(serverDesign.thumbnail_url);
        setLoading(false);
        return;
      }

      if (!cancelled) {
        setNotFound(true);
        setLoading(false);
      }
    };

    load();
    return () => {
      cancelled = true;
    };
  }, [designSlugOrId, baseInitialConfig]);

  const [pricingMaterials, setPricingMaterials] = useState<PublicPricingMaterial[]>([]);
  const [publicCatalogAssets, setPublicCatalogAssets] = useState<PublicCatalogAssetRow[]>([]);
  useEffect(() => {
    const companyScopeId =
      currentUser && (currentUser.role === 'COMPANY_ADMIN' || currentUser.role === 'ADMIN')
        ? currentUser.id
        : undefined;
    fetchPublicPricingMaterials(companyScopeId).then((rows) => {
      if (rows.length > 0) setPricingMaterials(rows);
    });
    fetchPublicCatalogAssets(false, companyScopeId).then((rows) => {
      if (rows.length > 0) setPublicCatalogAssets(rows);
    });
  }, [currentUser?.id, currentUser?.role]);

  const layouts = useMemo(() => computeBuildingLayout(config), [config]);
  const allRooms = useMemo(() => layouts.flatMap((fl) => fl.rooms), [layouts]);
  const paintEstimate = useMemo(
    () => calculatePaintEstimate(config, pricingMaterials, { catalogAssets: publicCatalogAssets }),
    [config, pricingMaterials, publicCatalogAssets]
  );
  const totalFloorArea = useMemo(() => {
    if (shouldUseSolverV2ForConfig(config)) {
      const v2 = solveIrregularConfigV2(config);
      if (v2.derived.totalEnclosedAreaM2 > 0) return v2.derived.totalEnclosedAreaM2;
    }
    const shell =
      isIrregularLandPolygon(config.landPolygon) && config.landPolygon && layouts[0]
        ? buildIrregularShellPlan(
            config.landPolygon,
            config.frontSetback,
            layouts[0].bounds,
            config.irregularWedgeOverrides
          )
        : null;
    return Math.round(layouts.reduce((sum, fl) => sum + getUnifiedFloorAreaM2(fl, shell), 0) * 10) / 10;
  }, [layouts, config]);

  // Dynamic SEO metadata + SingleFamilyResidence JSON-LD for Google / Zalo / Facebook sharing
  useEffect(() => {
    if (loading || notFound) return;
    const desc =
      concept?.tagline ||
      `Tham quan mô hình 3D căn nhà ${title} (${config.landWidth}×${config.landDepth}m, ${config.floors} tầng, ${config.bedrooms} phòng ngủ, ${config.bathrooms} WC, ${ROOF_NAMES[config.roofType]}).`;
    applyPageSEO({
      title: `${title} (${config.landWidth}×${config.landDepth}m, ${config.floors} tầng) — Tham quan 3D | Ngôi Nhà Số`,
      description: desc,
      canonicalPath: `/design/${designSlugOrId}`,
      ogImage: compositeUrl || thumbnailUrl,
      ogType: 'article',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'SingleFamilyResidence',
        name: title,
        description: desc,
        numberOfRooms: allRooms.length,
        numberOfBedrooms: config.bedrooms,
        numberOfBathroomsTotal: config.bathrooms,
        floorSize: {
          '@type': 'QuantitativeValue',
          value: totalFloorArea,
          unitCode: 'MTK',
        },
      },
    });
  }, [loading, notFound, title, config, concept, designSlugOrId, compositeUrl, thumbnailUrl, allRooms.length, totalFloorArea]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore clipboard error
    }
  };

  const handleToggleLike = async () => {
    if (!currentUser) {
      setSocialNotice('Vui lòng đăng nhập để thả tim cho thiết kế này.');
      onOpenLogin();
      return;
    }
    setSocialNotice(null);
    try {
      const res = await toggleDesignLikeApi(designSlugOrId);
      setLikedByMe(res.liked_by_me);
      setLikeCount(res.like_count);
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'Không thể cập nhật lượt thích.');
    }
  };

  const handleOpenShare = () => {
    setShowShareMenu((v) => !v);
  };

  const handleSharePlatform = (platform: 'facebook' | 'zalo' | 'telegram' | 'x' | 'native') => {
    const shareUrl = window.location.href;
    const shareTitle = `${title} — Tham quan ngôi nhà 3D trên Ngôi Nhà Số`;
    if (platform === 'facebook') {
      window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, '_blank', 'noopener,noreferrer');
    } else if (platform === 'telegram') {
      window.open(
        `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`,
        '_blank',
        'noopener,noreferrer'
      );
    } else if (platform === 'x') {
      window.open(
        `https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`,
        '_blank',
        'noopener,noreferrer'
      );
    } else if (platform === 'zalo') {
      handleCopyShareLink();
      window.open(`https://zalo.me/share?url=${encodeURIComponent(shareUrl)}`, '_blank', 'noopener,noreferrer');
    } else if (platform === 'native' && navigator.share) {
      navigator.share({ title: shareTitle, url: shareUrl }).catch(() => {});
    }
    setShowShareMenu(false);
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    const text = commentText.trim();
    if (!text || submittingComment) return;
    setSubmittingComment(true);
    setSocialNotice(null);
    try {
      const created = await postDesignCommentApi(designSlugOrId, text);
      setComments((prev) => [created, ...prev]);
      setCommentText('');
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'Không thể gửi nhận xét.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    try {
      await deleteDesignCommentApi(designSlugOrId, commentId);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
    } catch (err) {
      setSocialNotice(err instanceof Error ? err.message : 'Không thể xóa nhận xét.');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF8F4] text-stone-700 gap-3">
        <Loader2 className="w-7 h-7 animate-spin text-amber-600" />
        <p className="text-sm font-semibold">Đang tải không gian tham quan 3D...</p>
      </div>
    );
  }

  if (notFound) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-[#FAF8F4] px-4 text-center space-y-4">
        <Building2 className="w-12 h-12 text-stone-400" />
        <h1 className="text-xl font-extrabold text-stone-900">Không tìm thấy thiết kế nhà này</h1>
        <p className="text-sm text-stone-600 max-w-md">
          Đường dẫn có thể đã bị xóa hoặc chỉ mới được lưu trên máy khác. Bạn có thể quay về trang chủ để xem 10 mẫu nhà đẹp.
        </p>
        <button
          type="button"
          onClick={onBackHome}
          className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-bold cursor-pointer"
        >
          ← Về trang chủ Ngôi Nhà Số
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF8F4] text-stone-900">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-stone-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 flex items-center justify-between gap-2 sm:gap-3">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBackHome}
              className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 text-xs font-semibold cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Trang chủ</span>
            </button>
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-extrabold text-stone-900 truncate">{title}</div>
              <div className="text-[10px] sm:text-[11px] text-stone-500 truncate">
                {config.landWidth}m × {config.landDepth}m · {config.floors} tầng · {config.bedrooms} PN · {config.bathrooms} WC
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 relative">
            <button
              type="button"
              onClick={handleToggleLike}
              title={currentUser ? (likedByMe ? 'Bỏ thích' : 'Thích thiết kế này') : 'Đăng nhập để thả tim'}
              className={`inline-flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                likedByMe
                  ? 'bg-rose-50 border-rose-300 text-rose-600'
                  : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-700'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 shrink-0 ${likedByMe ? 'fill-rose-500 text-rose-500' : ''}`} />
              <span>{likeCount}</span>
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={handleOpenShare}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" /> : <Share2 className="w-3.5 h-3.5 shrink-0" />}
                <span className="hidden xs:inline sm:inline">{copiedLink ? 'Đã chép' : 'Chia sẻ'}</span>
              </button>

              {showShareMenu && (
                <div className="absolute right-0 mt-2 w-52 bg-white rounded-2xl border border-stone-200 shadow-xl p-2 z-50 space-y-1 text-xs">
                  <button
                    type="button"
                    onClick={() => handleSharePlatform('facebook')}
                    className="w-full px-3 py-2 rounded-xl hover:bg-blue-50 text-left font-semibold text-stone-800 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="w-5 h-5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center justify-center">f</span>
                    Chia sẻ lên Facebook
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSharePlatform('zalo')}
                    className="w-full px-3 py-2 rounded-xl hover:bg-sky-50 text-left font-semibold text-stone-800 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="w-5 h-5 rounded-full bg-sky-500 text-white text-[10px] font-bold flex items-center justify-center">Z</span>
                    Chia sẻ qua Zalo
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSharePlatform('telegram')}
                    className="w-full px-3 py-2 rounded-xl hover:bg-cyan-50 text-left font-semibold text-stone-800 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="w-5 h-5 rounded-full bg-cyan-600 text-white text-[10px] font-bold flex items-center justify-center">T</span>
                    Chia sẻ qua Telegram
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSharePlatform('x')}
                    className="w-full px-3 py-2 rounded-xl hover:bg-stone-100 text-left font-semibold text-stone-800 flex items-center gap-2 cursor-pointer"
                  >
                    <span className="w-5 h-5 rounded-full bg-stone-900 text-white text-[10px] font-bold flex items-center justify-center">X</span>
                    Chia sẻ lên X (Twitter)
                  </button>
                  <div className="border-t border-stone-100 my-1" />
                  <button
                    type="button"
                    onClick={() => {
                      handleCopyShareLink();
                      setShowShareMenu(false);
                    }}
                    className="w-full px-3 py-2 rounded-xl hover:bg-amber-50 text-left font-semibold text-amber-900 flex items-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Sao chép đường dẫn
                  </button>
                </div>
              )}
            </div>

            {hasLocalEdits && (
              <>
                {isAdmin && isTemplateDesign && (
                  <button
                    type="button"
                    disabled={savingAdminOverwrite}
                    onClick={handleAdminOverwriteTemplate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {savingAdminOverwrite ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Save className="w-3.5 h-3.5" />
                    )}
                    <span>Lưu đè mẫu gốc (Admin)</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={savingAsNew}
                  onClick={handleSaveAsNewDesign}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
                >
                  {savingAsNew ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>Lưu thành thiết kế của bạn</span>
                </button>
              </>
            )}

            {isAdmin && isTemplateDesign && onAdminEditTemplate && (
              <button
                type="button"
                onClick={handleOpenAdminTemplateStudio}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap"
              >
                <Box className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sửa mẫu gốc (Admin)</span>
                <span className="sm:hidden">Sửa mẫu</span>
              </button>
            )}

            {isOwnDesign && serverDesignMeta && onEditOwnDesign && (
              <button
                type="button"
                onClick={() =>
                  onEditOwnDesign(serverDesignMeta.id, config, concept, title, serverDesignMeta.is_public)
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-stone-950 text-xs font-extrabold shadow-sm transition-colors cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chỉnh sửa thiết kế này</span>
                <span className="sm:hidden">Sửa thiết kế</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onCloneToStudio(config, concept, title)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">{isOwnDesign ? 'Tạo bản sao mới' : 'Tùy chỉnh mẫu này với AI'}</span>
              <span className="sm:hidden">{isOwnDesign ? 'Bản sao' : 'Sửa với AI'}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Title & Breadcrumb (SEO Semantic H1) */}
        <section className="space-y-2">
          <nav aria-label="Breadcrumb" className="text-xs text-stone-500 flex items-center gap-1.5">
            <button type="button" onClick={onBackHome} className="hover:text-stone-900 cursor-pointer">
              Trang chủ
            </button>
            <span>/</span>
            <span>Tham quan 3D</span>
            <span>/</span>
            <span className="text-stone-900 font-medium truncate">{title}</span>
          </nav>
          {isRenamingTitle ? (
            <div className="flex flex-wrap items-center gap-2 max-w-2xl">
              <input
                type="text"
                value={renameTitleDraft}
                onChange={(e) => setRenameTitleDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleSaveTitleRename();
                  } else if (e.key === 'Escape') {
                    setIsRenamingTitle(false);
                  }
                }}
                autoFocus
                maxLength={160}
                className="flex-1 min-w-[220px] px-3 py-2 rounded-xl border-2 border-amber-400 bg-white text-lg font-extrabold text-stone-900 focus:outline-none"
              />
              <button
                type="button"
                disabled={savingTitleRename}
                onClick={handleSaveTitleRename}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
              >
                {savingTitleRename ? 'Đang lưu...' : '✓ Lưu tên'}
              </button>
              <button
                type="button"
                onClick={() => setIsRenamingTitle(false)}
                className="px-3 py-2 rounded-xl bg-stone-200 hover:bg-stone-300 text-stone-700 text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-900">{title}</h1>
              {isOwnDesign && (
                <button
                  type="button"
                  onClick={() => {
                    setRenameTitleDraft(title);
                    setIsRenamingTitle(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold cursor-pointer transition-colors"
                >
                  ✏️ Đổi tên
                </button>
              )}
            </div>
          )}
          {concept?.tagline && <p className="text-sm text-stone-600 max-w-3xl">{concept.tagline}</p>}

          {/* Views, Likes, Comments & Multi-Platform Quick Share Bar */}
          <div className="flex flex-wrap items-center gap-3 pt-1 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-stone-200 text-stone-700 font-semibold">
              <Eye className="w-3.5 h-3.5 text-stone-500" />
              <span>{viewCount.toLocaleString()} lượt xem</span>
            </span>
            <button
              type="button"
              onClick={handleToggleLike}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border font-semibold transition-colors cursor-pointer ${
                likedByMe
                  ? 'bg-rose-50 border-rose-300 text-rose-600'
                  : 'bg-white hover:bg-rose-50 border-stone-200 text-stone-700'
              }`}
            >
              <Heart className={`w-3.5 h-3.5 ${likedByMe ? 'fill-rose-500 text-rose-500' : 'text-rose-500'}`} />
              <span>{likeCount.toLocaleString()} lượt thích</span>
            </button>
            <a
              href="#binh-luan"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-stone-100 border border-stone-200 text-stone-700 font-semibold"
            >
              <MessageCircle className="w-3.5 h-3.5 text-amber-600" />
              <span>{comments.length} nhận xét</span>
            </a>
            {socialNotice && <span className="text-amber-800 font-medium">⚠️ {socialNotice}</span>}
          </div>
        </section>

        {/* Main 3D Showcase + Sidebar Info */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Interactive 3D / 2D / Composite Tour + Remix CTA + Comments */}
          <div className="lg:col-span-8 space-y-5">
            {hasLocalEdits && !isFullscreen && (
              <div className="p-3.5 rounded-2xl bg-emerald-50 border-2 border-emerald-300 flex flex-wrap items-center justify-between gap-3 shadow-xs">
                <div className="text-xs text-emerald-950 space-y-0.5">
                  <div className="font-bold">✨ Bạn vừa chỉnh sửa trực tiếp trên bản xem trước 3D</div>
                  <div className="text-emerald-800">
                    Bấm <strong>Lưu thành thiết kế mới</strong> để tạo bản thiết kế riêng từ các thay đổi này (không ảnh hưởng mẫu gốc).
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={savingAsNew}
                    onClick={handleSaveAsNewDesign}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold shadow-sm cursor-pointer"
                  >
                    {savingAsNew ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                    Lưu thành thiết kế mới
                  </button>
                  <button
                    type="button"
                    onClick={() => onCloneToStudio(config, concept, title)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-stone-100 border border-emerald-300 text-stone-800 text-xs font-semibold cursor-pointer"
                  >
                    <Wand2 className="w-3.5 h-3.5 text-amber-600" />
                    Mở trong Studio
                  </button>
                </div>
              </div>
            )}

            {savedNewDesign && !isFullscreen && (
              <div className="p-3.5 rounded-2xl bg-stone-900 text-white flex flex-wrap items-center justify-between gap-3 shadow-md">
                <div className="text-xs space-y-0.5">
                  <div className="font-bold text-emerald-400">
                    ✓ Đã lưu thành thiết kế mới: &ldquo;{savedNewDesign.name}&rdquo;
                  </div>
                  <div className="text-stone-300">
                    Thiết kế mới đã được lưu riêng cho bạn — bạn có thể xem link chia sẻ mới hoặc tiếp tục sửa trong Studio.
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={`/design/${savedNewDesign.id}`}
                    className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-xs font-extrabold"
                  >
                    Xem thiết kế mới →
                  </a>
                  <button
                    type="button"
                    onClick={() => onCloneToStudio(config, concept, savedNewDesign.name)}
                    className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold cursor-pointer"
                  >
                    Sửa trong Studio
                  </button>
                </div>
              </div>
            )}

            {saveError && !isFullscreen && (
              <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 font-medium">
                ⚠️ {saveError}
              </div>
            )}

            <div className={isFullscreen ? 'fixed inset-0 z-50 bg-stone-950 p-3 flex flex-col gap-2' : 'space-y-3'}>
            {/* View Mode Toolbar */}
            <div className="bg-white rounded-2xl border border-stone-200 p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-xs">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('3d');
                    setCameraViewMode('exterior');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    viewMode === '3d' && cameraViewMode === 'exterior'
                      ? 'bg-stone-900 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <Box className="w-3.5 h-3.5" /> Ngoại thất 3D
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('3d');
                    setCameraViewMode('cutaway');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    viewMode === '3d' && cameraViewMode === 'cutaway'
                      ? 'bg-stone-900 text-white'
                      : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <Layers className="w-3.5 h-3.5" /> Mặt cắt tầng
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setViewMode('3d');
                    setCameraViewMode('inside');
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    viewMode === '3d' && cameraViewMode === 'inside'
                      ? 'bg-amber-500 text-white'
                      : 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                  }`}
                >
                  <DoorOpen className="w-3.5 h-3.5" /> Đi vào trong nhà
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('2d')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer ${
                    viewMode === '2d' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" /> Mặt bằng 2D
                </button>
                {compositeUrl && (
                  <button
                    type="button"
                    onClick={() => setViewMode('composite')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                      viewMode === 'composite'
                        ? 'bg-amber-500 text-stone-950 shadow-xs'
                        : 'bg-amber-50 text-amber-900 border border-amber-300 hover:bg-amber-100'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> Phối cảnh trên đất
                    {compositeGallery.length > 1 ? ` (${compositeGallery.length})` : ''}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {config.floors > 1 && (
                  <div className="flex items-center gap-1 bg-stone-100 p-0.5 rounded-lg">
                    {Array.from({ length: config.floors }, (_, i) => i + 1).map((fl) => {
                      const activeRoomFloor = allRooms.find((r) => r.id === selectedRoomId)?.floor;
                      const isCurrentFloor =
                        cameraViewMode === 'inside' && viewMode === '3d'
                          ? activeRoomFloor === fl
                          : cutawayFloor === fl && (cameraViewMode === 'cutaway' || viewMode === '2d');
                      return (
                        <button
                          key={fl}
                          type="button"
                          onClick={() => {
                            setCutawayFloor(fl);
                            if (viewMode === '3d' && cameraViewMode === 'inside') {
                              const targetRoom = allRooms.find((r) => r.floor === fl);
                              if (targetRoom) setSelectedRoomId(targetRoom.id);
                            } else if (viewMode !== '2d') {
                              setViewMode('3d');
                              setCameraViewMode('cutaway');
                            }
                          }}
                          className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all cursor-pointer ${
                            isCurrentFloor
                              ? 'bg-amber-500 text-white shadow-xs'
                              : 'text-stone-600 hover:bg-white hover:text-stone-900'
                          }`}
                        >
                          Tầng {fl}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center bg-stone-100 p-0.5 rounded-lg">
                  {(
                    [
                      ['day', Sun, 'Ban ngày'],
                      ['sunset', Sunset, 'Hoàng hôn'],
                      ['night', Moon, 'Buổi tối'],
                    ] as Array<[LightingMode, typeof Sun, string]>
                  ).map(([m, Icon, lbl]) => (
                    <button
                      key={m}
                      type="button"
                      title={lbl}
                      onClick={() => setConfig((prev) => ({ ...prev, lighting: m }))}
                      className={`p-1.5 rounded-md cursor-pointer ${
                        config.lighting === m ? 'bg-white text-amber-600 shadow-xs' : 'text-stone-500'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setIsFullscreen((v) => !v)}
                  className="p-1.5 rounded-lg bg-stone-100 hover:bg-stone-200 text-stone-700 cursor-pointer"
                  title={isFullscreen ? 'Thu nhỏ' : 'Toàn màn hình'}
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Viewport */}
            <div
              className={`relative rounded-2xl overflow-hidden border border-stone-200 bg-white shadow-sm ${
                isFullscreen ? 'flex-1 min-h-0' : 'h-[480px] sm:h-[560px]'
              }`}
            >
              {viewMode === '3d' ? (
                <House3DViewer
                  config={config}
                  activePaintZone={null}
                  cameraViewMode={cameraViewMode}
                  cutawayFloor={cutawayFloor}
                  selectedRoomId={selectedRoomId}
                  readOnly={true}
                  onEnterRoom={(roomId) => {
                    setSelectedRoomId(roomId);
                    setCameraViewMode('inside');
                  }}
                />
              ) : viewMode === '2d' ? (
                <div className="w-full h-full overflow-auto p-4 bg-stone-50">
                  <Floorplan2DViewer
                    config={config}
                    selectedFloor={cutawayFloor}
                    onSelectFloor={setCutawayFloor}
                    onEnterRoom={(roomId: string) => {
                      setSelectedRoomId(roomId);
                      setViewMode('3d');
                      setCameraViewMode('inside');
                    }}
                  />
                </div>
              ) : (
                <div className="relative w-full h-full bg-stone-900 flex flex-col">
                  <div className="flex-1 min-h-0 relative">
                    <img
                      src={compositeUrl || thumbnailUrl}
                      alt={`Ảnh phối cảnh thực tế ${title}`}
                      className="w-full h-full object-contain bg-stone-900"
                    />
                  </div>
                  {compositeGallery.length > 1 && (
                    <div className="px-3 py-2 bg-stone-950/90 border-t border-stone-800 flex items-center gap-2 overflow-x-auto">
                      <span className="text-[11px] font-bold text-amber-300 shrink-0">
                        Thư viện ({compositeGallery.length} ảnh):
                      </span>
                      {compositeGallery.map((item, idx) => (
                        <button
                          key={`${item.url}-${idx}`}
                          type="button"
                          onClick={() => setCompositeUrl(item.url)}
                          className={`shrink-0 w-16 h-11 rounded-lg overflow-hidden border-2 transition-all cursor-pointer ${
                            compositeUrl === item.url
                              ? 'border-amber-400 ring-2 ring-amber-400/50'
                              : 'border-stone-700 opacity-75 hover:opacity-100'
                          }`}
                        >
                          <img src={item.url} alt={item.label || `Phối cảnh ${idx + 1}`} className="w-full h-full object-cover" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            </div>

            {/* ==================== EYE-CATCHING REMIX CTA BANNER ==================== */}
            <section className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-stone-900 via-stone-800 to-amber-950 p-5 sm:p-6 text-white shadow-lg border border-amber-500/30">
              <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-amber-400/20 blur-2xl" />
              <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5 max-w-xl">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-300 text-[11px] font-bold">
                    <Sparkles className="w-3 h-3" />
                    Miễn phí · Không cần đăng nhập
                  </div>
                  <h2 className="text-lg sm:text-xl font-extrabold tracking-tight text-white">
                    Thích mẫu nhà này? Biến thành thiết kế của riêng bạn!
                  </h2>
                  <p className="text-xs sm:text-sm text-stone-300 leading-relaxed">
                    Tạo ngay bản thiết kế mới từ mẫu này — tự đổi kích thước đất, số tầng, bố trí phòng, chọn màu sơn và chat với AI Kiến trúc sư theo đúng nhu cầu gia đình bạn.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onCloneToStudio(config, concept, title)}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-stone-950 text-sm font-extrabold shadow-lg shadow-amber-500/30 hover:scale-[1.02] active:scale-[0.99] transition-all cursor-pointer shrink-0"
                >
                  <Wand2 className="w-4 h-4" />
                  Chỉnh lại mẫu nhà này
                </button>
              </div>
            </section>

            {/* ==================== COMMENTS & FEEDBACK SECTION ==================== */}
            <section id="binh-luan" className="bg-white rounded-2xl border border-stone-200 p-5 sm:p-6 shadow-xs space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-stone-900 flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-amber-600" />
                  Nhận xét &amp; Góp ý từ bạn bè ({comments.length})
                </h2>
              </div>

              {currentUser ? (
                <form onSubmit={handleSubmitComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={`Viết nhận xét với tư cách ${currentUser.full_name}...`}
                    className="flex-1 px-4 py-2.5 rounded-xl border border-stone-200 text-xs sm:text-sm focus:outline-none focus:border-stone-900"
                  />
                  <button
                    type="submit"
                    disabled={submittingComment || !commentText.trim()}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Gửi
                  </button>
                </form>
              ) : (
                <div className="p-4 rounded-xl bg-stone-50 border border-stone-200 flex flex-wrap items-center justify-between gap-3">
                  <span className="text-xs text-stone-600">
                    Đăng nhập để thả tim, chia sẻ lên mạng xã hội và viết nhận xét góp ý cho thiết kế nhà này.
                  </span>
                  <button
                    type="button"
                    onClick={onOpenLogin}
                    className="px-4 py-2 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Đăng nhập ngay
                  </button>
                </div>
              )}

              {comments.length === 0 ? (
                <p className="text-xs text-stone-400 text-center py-4">
                  Chưa có nhận xét nào — hãy là người đầu tiên góp ý cho ngôi nhà này nhé!
                </p>
              ) : (
                <div className="space-y-2.5">
                  {comments.map((c) => {
                    const canDelete = currentUser && (currentUser.id === c.user_id || currentUser.role === 'ADMIN');
                    return (
                      <div key={c.id} className="p-3.5 rounded-xl bg-stone-50 border border-stone-100 flex items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-bold text-stone-900">{c.author_name}</span>
                            <span className="text-[11px] text-stone-400">
                              {new Date(c.created_at).toLocaleString('vi-VN')}
                            </span>
                          </div>
                          <p className="text-xs sm:text-sm text-stone-700 leading-relaxed">{c.content}</p>
                        </div>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => handleDeleteComment(c.id)}
                            title="Xóa nhận xét"
                            className="p-1.5 rounded-lg hover:bg-red-50 text-stone-400 hover:text-red-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right: Architectural Spec Card + Floor Rooms + Paint Estimate */}
          <aside className="lg:col-span-4 space-y-4">
            {/* Specs Grid */}
            <section className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-3">
              <h2 className="text-sm font-extrabold text-stone-900 flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-amber-500" /> Thông số kiến trúc
              </h2>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                  <div className="text-[10px] text-stone-500">Kích thước đất</div>
                  <div className="font-bold text-stone-900">
                    {config.landWidth}m × {config.landDepth}m
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                  <div className="text-[10px] text-stone-500">Tổng diện tích sàn</div>
                  <div className="font-bold text-stone-900">~{totalFloorArea} m²</div>
                </div>
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                  <div className="text-[10px] text-stone-500">Quy mô</div>
                  <div className="font-bold text-stone-900">
                    {config.floors} tầng · {config.bedrooms} PN · {config.bathrooms} WC
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                  <div className="text-[10px] text-stone-500">Kiểu mái</div>
                  <div className="font-bold text-stone-900">{ROOF_NAMES[config.roofType]}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                  <div className="text-[10px] text-stone-500">Mặt tiền</div>
                  <div className="font-bold text-stone-900">
                    {getFacadeStyleInfo(config.facadeStyle).short}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-stone-50 border border-stone-100">
                  <div className="text-[10px] text-stone-500">Cầu thang / Thang máy</div>
                  <div className="font-bold text-stone-900 leading-snug">
                    {STAIR_NAMES[config.stairMaterial || 'concrete']}
                    {config.hasElevator ? ' + Thang máy' : ''}
                  </div>
                </div>
              </div>
            </section>

            {/* Floor-by-floor Room Breakdown (Single Source of Truth including Stair, Corridor, Slanted Wedges & Walls) */}
            <section className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-3">
              <h2 className="text-sm font-extrabold text-stone-900 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-amber-500" /> Bố trí công năng từng tầng
              </h2>
              <div className="space-y-2.5">
                {(() => {
                  const detailIrregularShell =
                    isIrregularLandPolygon(config.landPolygon) && config.landPolygon && layouts[0]
                      ? buildIrregularShellPlan(
                          config.landPolygon,
                          config.frontSetback,
                          layouts[0].bounds,
                          config.irregularWedgeOverrides
                        )
                      : null;
                  return layouts.map((fl) => {
                    const audit = getFloorSpaceAudit(fl, detailIrregularShell);
                    return (
                      <div key={fl.floor} className="p-3 rounded-xl bg-stone-50 border border-stone-100 space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-bold text-stone-900">{fl.floorName}</span>
                          <span className="text-[11px] font-semibold text-amber-800">{audit.totalFloorAreaM2} m²</span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {fl.rooms.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              onClick={() => {
                                setSelectedRoomId(r.id);
                                setViewMode('3d');
                                setCameraViewMode('inside');
                              }}
                              className="text-[11px] px-2 py-0.5 rounded-md bg-white border border-stone-200 hover:border-amber-400 text-stone-700 cursor-pointer"
                            >
                              {r.label} ({r.areaM2}m²)
                            </button>
                          ))}
                          {audit.stairAreaM2 > 0 && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-stone-700">
                              Cầu thang ({audit.stairAreaM2}m²)
                            </span>
                          )}
                          {audit.corridorAreaM2 > 0 && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-stone-100 border border-stone-200 text-stone-700">
                              Hành lang ({audit.corridorAreaM2}m²)
                            </span>
                          )}
                          {detailIrregularShell?.smartWedges
                            .filter((w) => w.kind === 'rear-utility' && !w.isOpenZone)
                            .map((w) => (
                              <span
                                key={w.id}
                                className="text-[11px] px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-900"
                              >
                                {fl.floor === 1 ? w.labelFloor1 : w.labelUpper} ({w.areaM2}m²)
                              </span>
                            ))}
                          {audit.wallAndCircResidualM2 >= 0.2 && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-stone-100/80 border border-stone-200/80 text-stone-500">
                              Tường bao &amp; vách ({audit.wallAndCircResidualM2}m² · {audit.wallPct}%)
                            </span>
                          )}
                          {audit.unassignedCoreGapM2 >= 0.2 && (
                            <span className="text-[11px] px-2 py-0.5 rounded-md bg-rose-50 border border-rose-200 text-rose-700">
                              Khoảng trống chưa gán ({audit.unassignedCoreGapM2}m²)
                            </span>
                          )}
                          {detailIrregularShell?.smartWedges
                            .filter((w) => w.isOpenZone || w.kind !== 'rear-utility')
                            .map((w) => (
                              <span
                                key={w.id}
                                className="text-[11px] px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800"
                              >
                                {fl.floor === 1 ? w.labelFloor1 : w.labelUpper} ({w.areaM2}m² · {w.isOpenZone ? 'vùng mở' : 'tủ nông'})
                              </span>
                            ))}
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </section>

            {/* Paint Palette & Estimate */}
            <section className="bg-white rounded-2xl border border-stone-200 p-5 shadow-xs space-y-3">
              <h2 className="text-sm font-extrabold text-stone-900 flex items-center gap-1.5">
                <Paintbrush className="w-4 h-4 text-amber-500" /> Bảng màu sơn &amp; Dự toán
              </h2>
              <div className="space-y-1.5">
                {(['mainWall', 'accentWall', 'trim', 'roof', 'gate'] as PaintZone[]).map((z) => {
                  const sw = config.paint[z];
                  return (
                    <div key={z} className="flex items-center justify-between text-xs py-1 border-b border-stone-100 last:border-0">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-4 h-4 rounded-md border border-stone-300 shrink-0"
                          style={{ backgroundColor: sw.hex }}
                        />
                        <span className="text-stone-600">{PAINT_ZONE_LABELS[z].label}</span>
                      </div>
                      <span className="font-semibold text-stone-900 text-[11px]">{sw.name}</span>
                    </div>
                  );
                })}
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-amber-950 flex items-center gap-1.5">
                    <Calculator className="w-3.5 h-3.5 text-amber-700" /> Dự toán sơn tham khảo
                  </span>
                  <span className="text-sm font-extrabold text-amber-900">{formatVND(paintEstimate.estimatedPaintCostVND)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-amber-900/90 pt-1 border-t border-amber-200/70">
                  <span>Lan can an toàn ({paintEstimate.railingLengthM} md)</span>
                  <span className="font-bold">{formatVND(paintEstimate.estimatedRailingCostVND)}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-amber-900/90 pt-1 border-t border-amber-200/70">
                  <span>Ước tính xây dựng trọn gói</span>
                  <span className="font-bold">
                    {formatVND(paintEstimate.estimatedBuildCostMinVND)} – {formatVND(paintEstimate.estimatedBuildCostMaxVND)}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                * Lưu ý: Các con số diện tích &amp; dự toán trên <strong>chỉ mang tính chất tham khảo sơ bộ</strong> ở giai đoạn lên ý tưởng, không thay thế bản vẽ kỹ thuật và báo giá thực tế từ Kiến trúc sư / nhà thầu.
              </p>
            </section>
          </aside>
        </div>
      </main>
    </div>
  );
};
