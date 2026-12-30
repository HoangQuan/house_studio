"""
Architectural SVG Preview Generator:
Tạo ảnh minh họa kiến trúc sắc nét (.svg) cho toàn bộ 10 mẫu nhà và 55+ đồ vật, cầu thang, tranh tường, vật liệu.
Ảnh lưu vào `static/previews/templates/*.svg` và `static/previews/catalog/*.svg` (có thể thay bằng ảnh render .webp/.png bất kỳ lúc nào).
"""

from pathlib import Path
from typing import Any, Dict, List


def _render_house_template_svg(tpl: Dict[str, Any]) -> str:
    preset = tpl.get("preset_json") or {}
    floors = int(preset.get("floors", 3))
    facade = str(preset.get("facadeStyle", "modern-box"))
    roof = str(preset.get("roofType", "flat"))
    main_hex = str(tpl.get("main_hex", "#F4F3EE"))
    accent_hex = str(tpl.get("accent_hex", "#B8895C"))
    roof_hex = str(tpl.get("roof_hex", "#546873"))
    has_pool = bool(preset.get("hasPool"))
    has_car = bool(preset.get("hasCar"))
    has_elev = bool(preset.get("hasElevator"))
    has_lshape = preset.get("houseShape") == "l-shape"

    # Layout coordinates (320x200 studio canvas)
    base_y = 162
    floor_h = 26 if floors >= 4 else (31 if floors == 3 else (38 if floors == 2 else 48))
    house_w = 152 if has_lshape or int(preset.get("landWidth", 5)) >= 8 else 112
    house_x = (320 - house_w) / 2
    top_y = base_y - floors * floor_h

    parts: List[str] = [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 200" width="320" height="200">',
        '<defs>',
        '  <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">',
        '    <stop offset="0%" stop-color="#F6F3EC"/><stop offset="72%" stop-color="#ECE7DC"/><stop offset="100%" stop-color="#DFD9CC"/>',
        '  </linearGradient>',
        '  <linearGradient id="glass" x1="0" y1="0" x2="1" y2="1">',
        '    <stop offset="0%" stop-color="#9BC0D4" stop-opacity="0.72"/><stop offset="100%" stop-color="#4A6C82" stop-opacity="0.88"/>',
        '  </linearGradient>',
        '</defs>',
        '<rect width="320" height="200" fill="url(#bg)"/>',
        # Soft architectural studio shadow
        f'<polygon points="{house_x + house_w},{base_y} {house_x + house_w + 46},{base_y} {house_x + house_w + 26},{top_y + 24} {house_x + house_w},{top_y + 12}" fill="#CFC8BC" opacity="0.55"/>',
        # Side 3D wall extrusion
        f'<polygon points="{house_x + house_w},{top_y} {house_x + house_w + 18},{top_y + 8} {house_x + house_w + 18},{base_y - 4} {house_x + house_w},{base_y}" fill="#D6D0C4"/>',
        # Main front volume
        f'<rect x="{house_x}" y="{top_y}" width="{house_w}" height="{base_y - top_y}" rx="2" fill="{main_hex}" stroke="#C8C1B4" stroke-width="1"/>',
    ]

    # Floor slabs & windows
    for i in range(floors):
        fy = base_y - (i + 1) * floor_h
        parts.append(f'<line x1="{house_x}" y1="{fy}" x2="{house_x + house_w}" y2="{fy}" stroke="#D5CFC3" stroke-width="1.2"/>')
        win_y = fy + 5
        win_h = max(12, floor_h - 10)
        if i == 0:
            # Ground floor sliding glass door
            parts.append(f'<rect x="{house_x + 14}" y="{fy + 6}" width="{house_w * 0.46}" height="{floor_h - 6}" fill="url(#glass)" stroke="#373A3F" stroke-width="1.2"/>')
            parts.append(f'<rect x="{house_x + house_w * 0.68}" y="{fy + 2}" width="{house_w * 0.24}" height="{floor_h - 2}" fill="{accent_hex}" opacity="0.85"/>')
        else:
            # Upper floor balcony + window
            parts.append(f'<rect x="{house_x + 12}" y="{win_y}" width="{house_w * 0.56}" height="{win_h}" fill="url(#glass)" stroke="#373A3F" stroke-width="1"/>')
            parts.append(f'<rect x="{house_x + house_w * 0.72}" y="{fy + 1}" width="{house_w * 0.24}" height="{floor_h - 2}" fill="{accent_hex}" opacity="0.9"/>')
            # Slim railing bars
            parts.append(f'<line x1="{house_x + 8}" y1="{fy + floor_h - 8}" x2="{house_x + house_w * 0.7}" y2="{fy + floor_h - 8}" stroke="#2F2C29" stroke-width="1.2"/>')

    # Signature facade overlays
    if facade == "tropical-curved" and floors >= 2:
        scr_w = house_w * 0.64
        scr_h = (floors - 1) * floor_h + 4
        parts.append(
            f'<rect x="{house_x - 3}" y="{top_y - 2}" width="{scr_w}" height="{scr_h}" rx="14" fill="{main_hex}" stroke="#BFB7A8" stroke-width="1.2"/>'
        )
        # Rounded balcony cutout + 3 leaf cutouts
        parts.append(
            f'<rect x="{house_x + 12}" y="{base_y - 2 * floor_h + 6}" width="{scr_w - 18}" height="{floor_h - 12}" rx="8" fill="url(#glass)" stroke="#3F4247" stroke-width="0.9"/>'
        )
        parts.append(f'<ellipse cx="{house_x + 16}" cy="{top_y + 12}" rx="5" ry="3" transform="rotate(-25 {house_x + 16} {top_y + 12})" fill="#8EA8B8"/>')
        parts.append(f'<ellipse cx="{house_x + 28}" cy="{top_y + 20}" rx="5.5" ry="3.2" transform="rotate(20 {house_x + 28} {top_y + 20})" fill="#8EA8B8"/>')
        parts.append(f'<ellipse cx="{house_x + 17}" cy="{top_y + 28}" rx="4.5" ry="2.8" transform="rotate(-15 {house_x + 17} {top_y + 28})" fill="#8EA8B8"/>')
        # Top pergola slats
        for s in range(6):
            sx = house_x + 6 + s * (house_w - 12) / 5
            parts.append(f'<line x1="{sx}" y1="{top_y - 5}" x2="{sx + 6}" y2="{top_y + 2}" stroke="#4B3A2E" stroke-width="2"/>')
    elif facade == "arch-classic" and floors >= 2:
        for i in range(1, floors):
            fy = base_y - (i + 1) * floor_h
            ax = house_x + house_w * 0.16
            aw = house_w * 0.56
            parts.append(
                f'<path d="M {ax} {fy + floor_h - 2} L {ax} {fy + 14} A {aw/2} 11 0 0 1 {ax + aw} {fy + 14} L {ax + aw} {fy + floor_h - 2}" fill="none" stroke="{accent_hex}" stroke-width="3.2"/>'
            )
    elif facade == "breeze-block" and floors >= 2:
        bx = house_x + 6
        bw = house_w * 0.36
        bh = (floors - 1) * floor_h - 6
        parts.append(f'<rect x="{bx}" y="{top_y + 3}" width="{bw}" height="{bh}" fill="#EAE5DA" stroke="#B7AEA0" stroke-width="1"/>')
        for r in range(5):
            for c in range(4):
                parts.append(f'<rect x="{bx + 3 + c * (bw/4 - 1)}" y="{top_y + 6 + r * (bh/5 - 1)}" width="{bw/4 - 4}" height="{bh/5 - 4}" fill="#7A7267" opacity="0.45"/>')

    # Roof silhouette
    if roof == "japanese":
        parts.append(f'<polygon points="{house_x - 10},{top_y + 2} {house_x + 16},{top_y - 18} {house_x + house_w - 14},{top_y - 18} {house_x + house_w + 12},{top_y + 2}" fill="{roof_hex}"/>')
    elif roof == "thai":
        parts.append(f'<polygon points="{house_x - 8},{top_y + 2} {house_x + house_w/2},{top_y - 26} {house_x + house_w + 8},{top_y + 2}" fill="{roof_hex}"/>')
    elif roof == "half-terrace":
        parts.append(f'<rect x="{house_x}" y="{top_y - 6}" width="{house_w * 0.55}" height="6" fill="{roof_hex}"/>')
        parts.append(f'<line x1="{house_x + house_w * 0.55}" y1="{top_y - 8}" x2="{house_x + house_w}" y2="{top_y - 8}" stroke="#5A5550" stroke-width="1.5"/>')
    elif roof == "tum-terrace":
        parts.append(f'<rect x="{house_x + house_w * 0.25}" y="{top_y - 18}" width="{house_w * 0.5}" height="18" fill="{main_hex}" stroke="#BFB7A8" stroke-width="1"/>')
        parts.append(f'<rect x="{house_x + house_w * 0.22}" y="{top_y - 21}" width="{house_w * 0.56}" height="4" fill="{roof_hex}"/>')
    else:
        parts.append(f'<rect x="{house_x - 2}" y="{top_y - 5}" width="{house_w + 4}" height="6" fill="{roof_hex}"/>')

    # Front courtyard, slim gate, pool/car accents
    parts.append(f'<rect x="{house_x - 16}" y="{base_y}" width="{house_w + 34}" height="16" fill="#D4CEC3"/>')
    parts.append(f'<line x1="{house_x - 12}" y1="{base_y + 12}" x2="{house_x + house_w + 14}" y2="{base_y + 12}" stroke="#4A4642" stroke-width="2"/>')
    if has_pool:
        parts.append(f'<rect x="{house_x + house_w - 42}" y="{base_y + 2}" width="36" height="8" rx="2" fill="#5CB8D1"/>')
    if has_car:
        parts.append(f'<rect x="{house_x - 6}" y="{base_y + 2}" width="26" height="9" rx="3" fill="#F2F0EC" stroke="#666" stroke-width="0.9"/>')
    if has_elev:
        parts.append(f'<rect x="{house_x + house_w - 14}" y="{top_y + 4}" width="8" height="{base_y - top_y - 8}" fill="#7FB5CE" opacity="0.7"/>')

    # Greenery accent
    parts.append(f'<circle cx="{house_x - 20}" cy="{base_y - 6}" r="11" fill="#6D9165" opacity="0.88"/>')
    parts.append(f'<circle cx="{house_x + house_w + 24}" cy="{base_y - 9}" r="13" fill="#5B8054" opacity="0.85"/>')
    parts.append('</svg>')
    return "\n".join(parts)


def _render_catalog_asset_svg(asset: Dict[str, Any]) -> str:
    kind = str(asset.get("kind", ""))
    asset_type = str(asset.get("asset_type", "furniture"))
    color = str(asset.get("default_color") or "#8B6F52")

    body = ""
    if asset_type == "staircase" or kind == "stair-compact":
        # Draw realistic staircase steps matching material (concrete solid vs glass/wood/steel)
        is_concrete = kind == "concrete"
        step_fill = "#D6D1C7" if is_concrete else (color or "#9E7751")
        body = (
            (f'<polygon points="24,106 116,106 116,32 24,106" fill="#C4BFB5" stroke="#9B958B" stroke-width="1.5"/>' if is_concrete else "")
            + "".join(
                f'<rect x="{26 + i * 14}" y="{94 - i * 11}" width="18" height="10" rx="1" fill="{step_fill}" stroke="#57534E" stroke-width="1"/>'
                for i in range(6)
            )
            + '<line x1="26" y1="74" x2="114" y2="20" stroke="#3B82A6" stroke-width="3" opacity="0.8"/>'
        )
    elif kind == "elevator":
        body = (
            '<rect x="34" y="18" width="72" height="92" rx="4" fill="#DCEAF2" stroke="#475569" stroke-width="2.5"/>'
            '<rect x="44" y="28" width="25" height="78" fill="#CBD5E1" stroke="#64748B" stroke-width="1.2"/>'
            '<rect x="71" y="28" width="25" height="78" fill="#CBD5E1" stroke="#64748B" stroke-width="1.2"/>'
            '<rect x="61" y="12" width="18" height="9" rx="2" fill="#0F172A"/>'
            '<text x="70" y="19" font-size="7" fill="#38BDF8" text-anchor="middle" font-family="monospace">02</text>'
        )
    elif asset_type == "wall_art":
        # Framed decorative wall painting
        if "landscape" in kind:
            art = '<rect x="30" y="30" width="80" height="56" fill="#DDEBF2"/><circle cx="92" cy="44" r="7" fill="#F59E0B"/><polygon points="30,86 58,52 84,86" fill="#64748B"/><polygon points="62,86 88,58 110,86" fill="#475569"/>'
        elif "botanical" in kind:
            art = '<rect x="30" y="30" width="80" height="56" fill="#F5F2EA"/><ellipse cx="62" cy="58" rx="14" ry="22" transform="rotate(-22 62 58)" fill="#5E8C61"/><ellipse cx="80" cy="60" rx="12" ry="18" transform="rotate(24 80 60)" fill="#84A98C"/>'
        else:
            art = '<rect x="30" y="30" width="80" height="56" fill="#F4EFE6"/><circle cx="56" cy="58" r="18" fill="#D97706" opacity="0.8"/><rect x="66" y="42" width="32" height="32" rx="4" fill="#1E293B" opacity="0.82"/>'
        body = f'<rect x="24" y="24" width="92" height="68" rx="3" fill="#3B2F27" stroke="#29201B" stroke-width="2"/>{art}'
    elif kind in ("double-bed", "bunk-bed"):
        if kind == "bunk-bed":
            body = (
                '<rect x="26" y="24" width="6" height="84" fill="#8B6342"/><rect x="108" y="24" width="6" height="84" fill="#8B6342"/>'
                '<rect x="32" y="42" width="76" height="14" rx="2" fill="#6B9E78"/><rect x="32" y="80" width="76" height="16" rx="2" fill="#D6C6B2"/>'
                '<rect x="36" y="36" width="18" height="6" rx="2" fill="#FFFFFF"/><rect x="36" y="74" width="18" height="6" rx="2" fill="#FFFFFF"/>'
            )
        else:
            body = (
                f'<rect x="22" y="44" width="96" height="56" rx="4" fill="{color}" stroke="#57534E" stroke-width="1.5"/>'
                '<rect x="22" y="30" width="96" height="16" rx="3" fill="#7C634E"/>'
                '<rect x="30" y="48" width="34" height="16" rx="3" fill="#FAF8F5"/><rect x="76" y="48" width="34" height="16" rx="3" fill="#FAF8F5"/>'
                '<rect x="24" y="70" width="92" height="28" rx="2" fill="#E7E0D5"/>'
            )
    elif kind in ("tv-wall", "tv-rolling", "tv-set"):
        body = (
            '<rect x="22" y="26" width="96" height="56" rx="4" fill="#1E293B" stroke="#0F172A" stroke-width="2.5"/>'
            '<rect x="27" y="31" width="86" height="46" fill="#38BDF8" opacity="0.35"/>'
            + (
                '<line x1="70" y1="82" x2="70" y2="102" stroke="#334155" stroke-width="5"/><line x1="46" y1="102" x2="94" y2="102" stroke="#334155" stroke-width="4"/><circle cx="50" cy="107" r="3" fill="#0F172A"/><circle cx="90" cy="107" r="3" fill="#0F172A"/>'
                if kind == "tv-rolling"
                else '<rect x="24" y="88" width="92" height="18" rx="2" fill="#B58A5E"/>'
                if kind == "tv-set"
                else '<line x1="50" y1="86" x2="90" y2="86" stroke="#94A3B8" stroke-width="2" stroke-dasharray="3 3"/>'
            )
        )
    elif kind in ("toilet", "bathtub", "sink-vanity", "sink-only", "wall-mirror", "shower-head", "shower-glass"):
        if kind == "bathtub":
            body = '<rect x="18" y="48" width="104" height="44" rx="16" fill="#FFFFFF" stroke="#94A3B8" stroke-width="2"/><ellipse cx="70" cy="54" rx="42" ry="10" fill="#E0F2FE"/>'
        elif kind == "toilet":
            body = '<rect x="50" y="24" width="40" height="28" rx="4" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.8"/><ellipse cx="70" cy="76" rx="22" ry="26" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.8"/><ellipse cx="70" cy="76" rx="14" ry="18" fill="#E0F2FE"/>'
        elif kind == "wall-mirror":
            body = '<ellipse cx="70" cy="60" rx="34" ry="42" fill="#E0F2FE" stroke="#FBBF24" stroke-width="4"/><line x1="52" y1="42" x2="84" y2="74" stroke="#FFFFFF" stroke-width="3" opacity="0.8"/>'
        elif kind in ("shower-head", "shower-glass"):
            body = '<rect x="28" y="20" width="84" height="86" rx="3" fill="#E0F2FE" opacity="0.55" stroke="#64748B" stroke-width="2"/><path d="M 52 34 Q 70 22 86 38" fill="none" stroke="#334155" stroke-width="3"/><line x1="76" y1="44" x2="70" y2="76" stroke="#38BDF8" stroke-width="1.8" stroke-dasharray="3 3"/><line x1="84" y1="44" x2="82" y2="78" stroke="#38BDF8" stroke-width="1.8" stroke-dasharray="3 3"/>'
        else:
            body = '<rect x="30" y="54" width="80" height="48" rx="3" fill="#B58A5E" stroke="#785A3A" stroke-width="1.5"/><ellipse cx="70" cy="48" rx="26" ry="10" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.8"/>'
    elif asset_type == "facade":
        accent = str((asset.get("metadata_json") or {}).get("accent_color") or "#475569")
        base_style = str((asset.get("metadata_json") or {}).get("base_style") or kind)
        if base_style in ("arch-classic", "neoclassical-columns"):
            body = (
                f'<rect x="24" y="18" width="92" height="86" rx="2" fill="{color}" stroke="#57534E" stroke-width="1.6"/>'
                f'<path d="M 46 66 L 46 42 A 24 24 0 0 1 94 42 L 94 66 Z" fill="#93C5FD" opacity="0.65" stroke="{accent}" stroke-width="2"/>'
                f'<rect x="28" y="22" width="10" height="82" fill="{accent}" opacity="0.8"/>'
                f'<rect x="102" y="22" width="10" height="82" fill="{accent}" opacity="0.8"/>'
                '<rect x="20" y="14" width="100" height="7" rx="1" fill="#D6D1C7"/>'
                '<rect x="38" y="64" width="64" height="10" fill="#FAF8F5" stroke="#78716C" stroke-width="1"/>'
                '<rect x="52" y="76" width="36" height="28" fill="#475569" opacity="0.85"/>'
            )
        elif base_style == "tropical-curved":
            body = (
                f'<rect x="24" y="18" width="92" height="86" rx="3" fill="{color}" stroke="#57534E" stroke-width="1.6"/>'
                f'<path d="M 28 24 L 84 24 Q 92 24 92 34 L 92 72 L 28 72 Z" fill="#FAF8F5" stroke="{accent}" stroke-width="2"/>'
                '<circle cx="48" cy="40" r="5" fill="#5A7D56"/><circle cx="62" cy="48" r="5" fill="#5A7D56"/><circle cx="48" cy="56" r="4.5" fill="#5A7D56"/>'
                f'<rect x="94" y="22" width="18" height="80" fill="{accent}"/>'
                '<rect x="44" y="76" width="44" height="28" fill="#38BDF8" opacity="0.45"/>'
            )
        elif base_style == "breeze-block":
            body = (
                f'<rect x="24" y="18" width="92" height="86" rx="3" fill="{color}" stroke="#57534E" stroke-width="1.6"/>'
                '<rect x="30" y="26" width="42" height="44" fill="#FAF8F5" stroke="#78716C" stroke-width="1.2"/>'
                '<line x1="44" y1="26" x2="44" y2="70" stroke="#A8A29E" stroke-width="1.4"/><line x1="58" y1="26" x2="58" y2="70" stroke="#A8A29E" stroke-width="1.4"/>'
                '<line x1="30" y1="40" x2="72" y2="40" stroke="#A8A29E" stroke-width="1.4"/><line x1="30" y1="54" x2="72" y2="54" stroke="#A8A29E" stroke-width="1.4"/>'
                '<rect x="78" y="26" width="32" height="44" fill="#93C5FD" opacity="0.65"/>'
                '<rect x="42" y="76" width="56" height="28" fill="#475569" opacity="0.8"/>'
            )
        elif base_style == "full-glass-luxury":
            body = (
                f'<rect x="24" y="18" width="92" height="86" rx="3" fill="{accent}" stroke="#0F172A" stroke-width="1.8"/>'
                '<rect x="30" y="24" width="80" height="36" fill="#7DD3FC" opacity="0.72" stroke="#0F172A" stroke-width="1.4"/>'
                '<rect x="30" y="66" width="80" height="34" fill="#38BDF8" opacity="0.58" stroke="#0F172A" stroke-width="1.4"/>'
                '<line x1="56" y1="24" x2="56" y2="100" stroke="#0F172A" stroke-width="1.4"/>'
                '<line x1="84" y1="24" x2="84" y2="100" stroke="#0F172A" stroke-width="1.4"/>'
                '<line x1="28" y1="62" x2="112" y2="62" stroke="#FBBF24" stroke-width="2"/>'
            )
        elif base_style == "green-terrace":
            body = (
                f'<rect x="24" y="18" width="92" height="86" rx="3" fill="{color}" stroke="#57534E" stroke-width="1.6"/>'
                '<rect x="32" y="26" width="76" height="26" fill="#93C5FD" opacity="0.6"/>'
                '<rect x="22" y="52" width="96" height="10" rx="2" fill="#D6D1C7" stroke="#57534E" stroke-width="1"/>'
                '<circle cx="38" cy="50" r="6" fill="#4E7A51"/><circle cx="56" cy="49" r="7" fill="#5A8F5E"/><circle cx="78" cy="50" r="6" fill="#4E7A51"/><circle cx="98" cy="49" r="6.5" fill="#689F6B"/>'
                '<rect x="36" y="68" width="68" height="34" fill="#475569" opacity="0.75"/>'
            )
        else:
            body = (
                f'<rect x="24" y="18" width="92" height="86" rx="3" fill="{color}" stroke="#57534E" stroke-width="1.6"/>'
                f'<rect x="20" y="34" width="68" height="28" rx="2" fill="none" stroke="{accent}" stroke-width="3.2"/>'
                '<rect x="30" y="38" width="48" height="20" fill="#93C5FD" opacity="0.68"/>'
                f'<rect x="92" y="26" width="4" height="38" fill="{accent}"/><rect x="99" y="26" width="4" height="38" fill="{accent}"/><rect x="106" y="26" width="4" height="38" fill="{accent}"/>'
                '<line x1="22" y1="64" x2="116" y2="64" stroke="#F59E0B" stroke-width="1.8"/>'
                '<rect x="42" y="72" width="56" height="32" fill="#334155" opacity="0.82"/>'
            )
    elif asset_type == "ceiling" and kind == "linear-magnetic":
        body = (
            '<rect x="12" y="12" width="116" height="96" rx="6" fill="#FAF9F6" stroke="#CBD5E1" stroke-width="1.5"/>'
            '<rect x="26" y="24" width="88" height="72" rx="2" fill="none" stroke="#181C22" stroke-width="6"/>'
            '<rect x="26" y="24" width="88" height="72" rx="2" fill="none" stroke="#FDE68A" stroke-width="2.2"/>'
            '<line x1="26" y1="60" x2="114" y2="60" stroke="#181C22" stroke-width="5.5"/>'
            '<line x1="36" y1="60" x2="104" y2="60" stroke="#FEF08A" stroke-width="2"/>'
            '<circle cx="48" cy="24" r="4.5" fill="#111827" stroke="#F59E0B" stroke-width="1.2"/>'
            '<circle cx="92" cy="24" r="4.5" fill="#111827" stroke="#F59E0B" stroke-width="1.2"/>'
            '<circle cx="48" cy="96" r="4.5" fill="#111827" stroke="#F59E0B" stroke-width="1.2"/>'
            '<circle cx="92" cy="96" r="4.5" fill="#111827" stroke="#F59E0B" stroke-width="1.2"/>'
        )
    elif asset_type == "ceiling" and kind == "gold-trim-neoclassic":
        body = (
            '<rect x="10" y="10" width="120" height="100" rx="6" fill="#EFE7DA" stroke="#D6C7B2" stroke-width="1.5"/>'
            '<rect x="22" y="21" width="96" height="78" rx="4" fill="#FAF7F2" stroke="#FCD34D" stroke-width="4" opacity="0.9"/>'
            '<rect x="22" y="21" width="96" height="78" rx="3" fill="none" stroke="#C99B3B" stroke-width="2.6"/>'
            '<rect x="35" y="33" width="70" height="54" rx="2" fill="none" stroke="#D4AF5A" stroke-width="2"/>'
            '<rect x="31" y="29" width="8" height="8" rx="1" fill="#D4AF5A"/>'
            '<rect x="101" y="29" width="8" height="8" rx="1" fill="#D4AF5A"/>'
            '<rect x="31" y="83" width="8" height="8" rx="1" fill="#D4AF5A"/>'
            '<rect x="101" y="83" width="8" height="8" rx="1" fill="#D4AF5A"/>'
            '<circle cx="70" cy="60" r="8" fill="none" stroke="#D4AF5A" stroke-width="1.8"/>'
            '<circle cx="70" cy="60" r="3" fill="#FDE68A"/>'
        )
    elif asset_type == "ceiling" and kind == "starry-sky":
        body = (
            '<rect x="10" y="10" width="120" height="100" rx="6" fill="#F5F2EB" stroke="#CBD5E1" stroke-width="1.2"/>'
            '<rect x="20" y="19" width="100" height="82" rx="5" fill="#0B1324" stroke="#FBBF24" stroke-width="3.2"/>'
            '<circle cx="34" cy="33" r="1.8" fill="#FFFFFF"/><circle cx="52" cy="29" r="2.5" fill="#FDE68A"/>'
            '<circle cx="70" cy="38" r="1.5" fill="#E0F2FE"/><circle cx="92" cy="31" r="2.2" fill="#FFFFFF"/>'
            '<circle cx="106" cy="44" r="1.6" fill="#FBBF24"/><circle cx="42" cy="52" r="2.4" fill="#E0F2FE"/>'
            '<circle cx="62" cy="56" r="1.6" fill="#FFFFFF"/><circle cx="80" cy="51" r="2.6" fill="#FDE68A"/>'
            '<circle cx="102" cy="63" r="1.8" fill="#FFFFFF"/><circle cx="33" cy="74" r="1.5" fill="#FBBF24"/>'
            '<circle cx="50" cy="78" r="2.2" fill="#FFFFFF"/><circle cx="68" cy="72" r="1.8" fill="#E0F2FE"/>'
            '<circle cx="88" cy="81" r="2.4" fill="#FDE68A"/><circle cx="107" cy="86" r="1.6" fill="#FFFFFF"/>'
        )
    elif asset_type == "ceiling" and kind == "curved-wave-led":
        body = (
            '<rect x="10" y="10" width="120" height="100" rx="6" fill="#FAF8F4" stroke="#D6D3CD" stroke-width="1.4"/>'
            '<ellipse cx="70" cy="60" rx="48" ry="37" fill="#EFECE4" stroke="#D6CFC2" stroke-width="5"/>'
            '<ellipse cx="70" cy="60" rx="44" ry="33" fill="none" stroke="#FBBF24" stroke-width="2.6"/>'
            '<ellipse cx="70" cy="60" rx="29" ry="21" fill="#FBF9F5" stroke="#D4AF6A" stroke-width="2.4"/>'
            '<ellipse cx="70" cy="60" rx="25" ry="17.5" fill="none" stroke="#FDE68A" stroke-width="2"/>'
            '<circle cx="70" cy="60" r="4" fill="#F59E0B" opacity="0.85"/>'
        )
    elif asset_type in ("wallpaper", "floor_tile", "ceiling"):
        body = (
            f'<rect x="20" y="20" width="100" height="80" rx="6" fill="{color}" stroke="#94A3B8" stroke-width="1.5"/>'
            '<line x1="20" y1="46" x2="120" y2="46" stroke="#FFFFFF" stroke-width="1.2" opacity="0.5"/>'
            '<line x1="20" y1="74" x2="120" y2="74" stroke="#FFFFFF" stroke-width="1.2" opacity="0.5"/>'
            '<line x1="54" y1="20" x2="54" y2="100" stroke="#FFFFFF" stroke-width="1.2" opacity="0.5"/>'
            '<line x1="86" y1="20" x2="86" y2="100" stroke="#FFFFFF" stroke-width="1.2" opacity="0.5"/>'
        )
    elif kind in ("door-single", "door-double", "window-custom", "curtain-fabric", "curtain-blind"):
        body = (
            f'<rect x="34" y="18" width="72" height="90" rx="2" fill="{color}" stroke="#334155" stroke-width="2"/>'
            '<rect x="42" y="26" width="56" height="74" fill="#BAE6FD" opacity="0.55" stroke="#475569" stroke-width="1.2"/>'
            '<circle cx="96" cy="64" r="3" fill="#F59E0B"/>'
        )
    else:
        # Clean furniture card illustration (sofa, wardrobe, bookshelf, fridge, dining, AC, wall)
        body = (
            f'<rect x="24" y="34" width="92" height="58" rx="6" fill="{color}" stroke="#57534E" stroke-width="1.6"/>'
            '<rect x="32" y="42" width="76" height="20" rx="3" fill="#FFFFFF" opacity="0.28"/>'
            '<rect x="32" y="92" width="8" height="10" rx="1" fill="#44403C"/><rect x="100" y="92" width="8" height="10" rx="1" fill="#44403C"/>'
        )

    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 140 120" width="140" height="120">'
        '<rect width="140" height="120" rx="10" fill="#F5F2EB"/>'
        f"{body}"
        "</svg>"
    )


def generate_all_preview_svgs(
    static_root: Path,
    templates: List[Dict[str, Any]],
    catalog_assets: List[Dict[str, Any]],
) -> Dict[str, int]:
    tpl_dir = static_root / "previews" / "templates"
    cat_dir = static_root / "previews" / "catalog"
    tpl_dir.mkdir(parents=True, exist_ok=True)
    cat_dir.mkdir(parents=True, exist_ok=True)

    for tpl in templates:
        slug = tpl["slug"]
        (tpl_dir / f"{slug}.svg").write_text(_render_house_template_svg(tpl), encoding="utf-8")

    for asset in catalog_assets:
        slug = asset["slug"]
        (cat_dir / f"{slug}.svg").write_text(_render_catalog_asset_svg(asset), encoding="utf-8")

    return {"templates": len(templates), "catalog": len(catalog_assets)}
