#!/usr/bin/env python3
"""
Builds the unified Claridad Financiera application into a single self-contained
index.html with 100% static offline CSS (Apple Calm / Liquid Precision, zero Tailwind CDN).
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"

PARTS = [
    "head.html",
    "layout.html",
    "icons.js",
    "core.js",
    "db_money.js",
    "security.js",
    "portability.js",
    "predictive_coach.js",
    "social_split.js",
    "voice_ocr.js",
    "open_banking.js",
    "gamification.js",
    "notifications_engine.js",
    "e2e_a11y_polish.js",
    "onboarding_gestures.js",
    "views.js",
    "views_extra.js",
    "view_ajustes.js",
    "modals_actions.js",
    "modals_personal.js",
]

# Design token color map (Tailwind semantic + standard palette used in src/)
COLOR_MAP = {
    "transparent": "transparent",
    "current": "currentColor",
    "white": "#ffffff",
    "black": "#000000",
    "background": "var(--background)",
    "surface": "var(--surface)",
    "surface-bright": "var(--surface-bright)",
    "surface-container-lowest": "var(--surface-container-lowest)",
    "surface-container-low": "var(--surface-container-low)",
    "surface-container": "var(--surface-container)",
    "surface-container-high": "var(--surface-container-high)",
    "surface-container-highest": "var(--surface-container-highest)",
    "on-surface": "var(--on-surface)",
    "on-background": "var(--on-background)",
    "on-surface-variant": "var(--on-surface-variant)",
    "outline": "var(--outline)",
    "outline-variant": "var(--outline-variant)",
    "primary": "var(--primary)",
    "primary-container": "var(--primary-container)",
    "on-primary": "var(--on-primary)",
    "primary-fixed": "var(--primary-fixed)",
    "on-primary-fixed": "var(--on-primary-fixed)",
    "primary-fixed-dim": "var(--primary-fixed-dim)",
    "secondary": "var(--secondary)",
    "on-secondary": "var(--on-secondary)",
    "secondary-fixed": "var(--secondary-fixed)",
    "on-secondary-fixed": "var(--on-secondary-fixed)",
    "secondary-container": "var(--secondary-container)",
    "tertiary": "var(--tertiary)",
    "on-tertiary": "var(--on-tertiary)",
    "tertiary-fixed": "var(--tertiary-fixed)",
    "on-tertiary-fixed": "var(--on-tertiary-fixed)",
    "tertiary-container": "var(--tertiary-container)",
    "error": "var(--error)",
    "on-error": "var(--on-error)",
    "error-container": "var(--error-container)",
    "inverse-surface": "var(--inverse-surface)",
    "inverse-on-surface": "var(--inverse-on-surface)",
    "slate-50": "#f8fafc", "slate-100": "#f1f5f9", "slate-200": "#e2e8f0", "slate-300": "#cbd5e1",
    "slate-400": "#94a3b8", "slate-500": "#64748b", "slate-600": "#475569", "slate-700": "#334155",
    "slate-800": "#1e293b", "slate-900": "#0f172a", "slate-950": "#020617",
    "amber-50": "#fffbeb", "amber-100": "#fef3c7", "amber-200": "#fde68a", "amber-300": "#fcd34d",
    "amber-400": "#fbbf24", "amber-500": "#D9822B", "amber-600": "#b86819", "amber-700": "#92400e",
    "amber-800": "#78350f", "amber-900": "#78350f",
    "emerald-400": "#34d399", "emerald-500": "#129A63", "emerald-600": "#0f8354", "emerald-700": "#047857",
    "green-500": "#1D8A56", "green-600": "#166e44", "green-700": "#15803d",
    "indigo-400": "#5B8BFF", "indigo-500": "#1F5EFF", "indigo-600": "#154BE0",
    "sky-400": "#38bdf8", "sky-500": "#0ea5e9", "sky-600": "#0284c7", "sky-700": "#0369a1", "sky-300": "#7dd3fc",
    "rose-400": "#E5606A", "rose-500": "#D64550", "rose-600": "#be2f3a",
    "red-400": "#f87171", "red-500": "#D64550", "red-600": "#b91c1c", "red-700": "#991b1b",
    "violet-400": "#a78bfa", "violet-500": "#8b5cf6", "violet-600": "#7c3aed",
    "purple-500": "#a855f7", "purple-600": "#9333ea",
    "pink-400": "#f472b6", "pink-500": "#ec4899", "pink-600": "#db2777",
    "teal-400": "#2dd4bf", "teal-500": "#14b8a6", "teal-600": "#0d9488",
    "orange-400": "#fb923c", "orange-500": "#C85A32", "orange-600": "#a84824",
    "yellow-400": "#facc15", "yellow-500": "#eab308",
    "blue-500": "#1F5EFF", "blue-600": "#154BE0",
}

SPACING = {
    "0": "0px", "px": "1px", "0.5": "0.125rem", "1": "0.25rem", "1.5": "0.375rem",
    "2": "0.5rem", "2.5": "0.625rem", "3": "0.75rem", "3.5": "0.875rem", "4": "1rem",
    "5": "1.25rem", "6": "1.5rem", "7": "1.75rem", "8": "2rem", "9": "2.25rem",
    "10": "2.5rem", "11": "2.75rem", "12": "3rem", "13": "3.25rem", "14": "3.5rem",
    "16": "4rem", "20": "5rem", "24": "6rem", "28": "7rem", "32": "8rem",
    "36": "9rem", "40": "10rem", "44": "11rem", "48": "12rem", "52": "13rem",
    "56": "14rem", "60": "15rem", "64": "16rem", "72": "18rem", "80": "20rem",
    "full": "100%", "screen": "100vw", "auto": "auto", "fit": "fit-content",
    "1/2": "50%", "1/3": "33.333333%", "2/3": "66.666667%", "1/4": "25%", "3/4": "75%",
}

FONT_SIZES = {
    "xs": ("0.75rem", "1rem"),
    "sm": ("0.875rem", "1.25rem"),
    "base": ("1rem", "1.5rem"),
    "lg": ("1.125rem", "1.75rem"),
    "xl": ("1.25rem", "1.75rem"),
    "2xl": ("1.5rem", "2rem"),
    "3xl": ("1.875rem", "2.25rem"),
    "4xl": ("2.25rem", "2.5rem"),
}

RADII = {
    "none": "0px", "sm": "0.25rem", "DEFAULT": "0.5rem", "md": "0.75rem",
    "lg": "1rem", "xl": "1.25rem", "2xl": "1.5rem", "3xl": "1.75rem", "full": "9999px",
}

MAX_W = {
    "xs": "20rem", "sm": "24rem", "md": "28rem", "lg": "32rem", "xl": "36rem",
    "2xl": "42rem", "3xl": "48rem", "4xl": "56rem", "5xl": "64rem", "full": "100%", "none": "none",
}

SHADOWS = {
    "xs": "0 1px 2px rgba(17,19,21,0.05)",
    "sm": "0 1px 3px rgba(17,19,21,0.08), 0 1px 2px rgba(17,19,21,0.04)",
    "md": "0 4px 12px -2px rgba(17,19,21,0.10), 0 2px 4px -2px rgba(17,19,21,0.06)",
    "lg": "0 10px 24px -4px rgba(17,19,21,0.12), 0 4px 8px -4px rgba(17,19,21,0.06)",
    "xl": "0 16px 32px -6px rgba(17,19,21,0.16), 0 6px 12px -6px rgba(17,19,21,0.08)",
    "2xl": "0 24px 48px -12px rgba(17,19,21,0.28)",
    "none": "none",
}

STATIC_UTILITIES = {
    "block": "display:block", "inline-block": "display:inline-block", "inline": "display:inline",
    "flex": "display:flex", "inline-flex": "display:inline-flex", "grid": "display:grid",
    "hidden": "display:none", "table": "display:table",
    "static": "position:static", "fixed": "position:fixed", "absolute": "position:absolute",
    "relative": "position:relative", "sticky": "position:sticky",
    "inset-0": "inset:0", "inset-x-0": "left:0;right:0", "inset-y-0": "top:0;bottom:0",
    "flex-row": "flex-direction:row", "flex-col": "flex-direction:column",
    "flex-wrap": "flex-wrap:wrap", "flex-nowrap": "flex-wrap:nowrap",
    "flex-1": "flex:1 1 0%", "flex-auto": "flex:1 1 auto", "flex-none": "flex:none",
    "flex-shrink-0": "flex-shrink:0", "shrink-0": "flex-shrink:0", "grow": "flex-grow:1",
    "items-start": "align-items:flex-start", "items-center": "align-items:center",
    "items-end": "align-items:flex-end", "items-baseline": "align-items:baseline", "items-stretch": "align-items:stretch",
    "justify-start": "justify-content:flex-start", "justify-center": "justify-content:center",
    "justify-end": "justify-content:flex-end", "justify-between": "justify-content:space-between",
    "justify-around": "justify-content:space-around",
    "self-start": "align-self:flex-start", "self-center": "align-self:center", "self-end": "align-self:flex-end", "self-auto": "align-self:auto",
    "text-left": "text-align:left", "text-center": "text-align:center", "text-right": "text-align:right",
    "font-normal": "font-weight:400", "font-medium": "font-weight:500", "font-semibold": "font-weight:600",
    "font-bold": "font-weight:700", "font-extrabold": "font-weight:800", "font-black": "font-weight:900",
    "font-mono": "font-family:ui-monospace,SFMono-Regular,Menlo,monospace",
    "italic": "font-style:italic", "uppercase": "text-transform:uppercase", "lowercase": "text-transform:lowercase",
    "capitalize": "text-transform:capitalize", "underline": "text-decoration:underline",
    "line-through": "text-decoration:line-through", "no-underline": "text-decoration:none",
    "truncate": "overflow:hidden;text-overflow:ellipsis;white-space:nowrap",
    "whitespace-nowrap": "white-space:nowrap", "whitespace-pre-wrap": "white-space:pre-wrap",
    "break-words": "overflow-wrap:break-word", "break-all": "word-break:break-all",
    "leading-none": "line-height:1", "leading-tight": "line-height:1.25", "leading-snug": "line-height:1.375",
    "leading-normal": "line-height:1.5", "leading-relaxed": "line-height:1.625",
    "tracking-tight": "letter-spacing:-0.025em", "tracking-wide": "letter-spacing:0.025em",
    "tracking-wider": "letter-spacing:0.05em", "tracking-widest": "letter-spacing:0.1em",
    "overflow-hidden": "overflow:hidden", "overflow-auto": "overflow:auto",
    "overflow-x-auto": "overflow-x:auto", "overflow-y-auto": "overflow-y:auto", "overflow-x-hidden": "overflow-x:hidden",
    "pointer-events-none": "pointer-events:none", "pointer-events-auto": "pointer-events:auto",
    "cursor-pointer": "cursor:pointer", "cursor-not-allowed": "cursor:not-allowed",
    "select-none": "user-select:none;-webkit-user-select:none", "select-all": "user-select:all",
    "antialiased": "-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale",
    "transition": "transition-property:color,background-color,border-color,opacity,transform,box-shadow;transition-duration:150ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1)",
    "transition-all": "transition-property:all;transition-duration:150ms;transition-timing-function:cubic-bezier(0.4,0,0.2,1)",
    "transition-colors": "transition-property:color,background-color,border-color;transition-duration:150ms",
    "transition-transform": "transition-property:transform;transition-duration:150ms",
    "transition-opacity": "transition-property:opacity;transition-duration:150ms",
    "border": "border-width:1px", "border-0": "border-width:0", "border-2": "border-width:2px",
    "border-t": "border-top-width:1px", "border-b": "border-bottom-width:1px",
    "border-l": "border-left-width:1px", "border-r": "border-right-width:1px",
    "border-l-4": "border-left-width:4px", "border-l-2": "border-left-width:2px",
    "border-dashed": "border-style:dashed", "border-solid": "border-style:solid",
    "divide-y": "",
    "object-cover": "object-fit:cover", "object-contain": "object-fit:contain",
    "backdrop-blur-xs": "backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px)",
    "backdrop-blur-sm": "backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px)",
    "backdrop-blur-md": "backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)",
    "backdrop-blur-xl": "backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px)",
    "focus:outline-none": "outline:none",
    "ring-1": "box-shadow:0 0 0 1px var(--tw-ring-color,var(--primary))",
    "ring-2": "box-shadow:0 0 0 2px var(--tw-ring-color,var(--primary))",
    "ring-4": "box-shadow:0 0 0 4px var(--tw-ring-color,var(--surface))",
    "shadow": f"box-shadow:{SHADOWS['sm']}",
    "w-screen": "width:100vw", "h-screen": "height:100vh", "min-h-screen": "min-height:100dvh",
    "min-w-0": "min-width:0", "min-h-0": "min-height:0",
    "aspect-square": "aspect-ratio:1/1",
    "-translate-y-full": "transform:translateY(-100%)",
    "translate-y-0": "transform:translateY(0)",
    "scale-110": "transform:scale(1.10)",
    "scale-95": "transform:scale(0.95)",
    "rotate-180": "transform:rotate(180deg)",
    "col-span-full": "grid-column:1 / -1",
}


def css_escape(cls: str) -> str:
    return re.sub(r"([^a-zA-Z0-9_-])", lambda m: "\\" + m.group(1), cls)


def resolve_color(token: str):
    if "/" in token:
        base, alpha_s = token.rsplit("/", 1)
        if base in COLOR_MAP and alpha_s.isdigit():
            pct = int(alpha_s)
            return f"color-mix(in srgb, {COLOR_MAP[base]} {pct}%, transparent)"
    if token in COLOR_MAP:
        return COLOR_MAP[token]
    if token.startswith("[") and token.endswith("]"):
        return token[1:-1]
    return None


def resolve_spacing(val: str):
    if val in SPACING:
        return SPACING[val]
    if val.startswith("[") and val.endswith("]"):
        return val[1:-1].replace("_", " ")
    return None


def compile_base_utility(u: str):
    if u in STATIC_UTILITIES:
        return STATIC_UTILITIES[u] or None

    # Negative margins / positions
    neg = False
    raw = u
    if raw.startswith("-"):
        neg = True
        raw = raw[1:]

    # Padding / Margin
    m = re.match(r"^(p|px|py|pt|pb|pl|pr|m|mx|my|mt|mb|ml|mr)-(.+)$", raw)
    if m:
        prop, val = m.group(1), m.group(2)
        sp = resolve_spacing(val)
        if sp:
            if neg:
                sp = f"-{sp}"
            p_map = {
                "p": f"padding:{sp}", "px": f"padding-left:{sp};padding-right:{sp}", "py": f"padding-top:{sp};padding-bottom:{sp}",
                "pt": f"padding-top:{sp}", "pb": f"padding-bottom:{sp}", "pl": f"padding-left:{sp}", "pr": f"padding-right:{sp}",
                "m": f"margin:{sp}", "mx": f"margin-left:{sp};margin-right:{sp}", "my": f"margin-top:{sp};margin-bottom:{sp}",
                "mt": f"margin-top:{sp}", "mb": f"margin-bottom:{sp}", "ml": f"margin-left:{sp}", "mr": f"margin-right:{sp}",
            }
            return p_map[prop]

    # Top / Bottom / Left / Right
    m = re.match(r"^(top|bottom|left|right)-(.+)$", raw)
    if m:
        sp = resolve_spacing(m.group(2))
        if sp:
            return f"{m.group(1)}:{'-' if neg else ''}{sp}"

    if neg:
        return None

    # Width / Height / Min / Max
    m = re.match(r"^(w|h|min-w|min-h|max-w|max-h)-(.+)$", u)
    if m:
        kind, val = m.group(1), m.group(2)
        if kind == "max-w" and val in MAX_W:
            return f"max-width:{MAX_W[val]}"
        sp = resolve_spacing(val)
        if sp:
            prop = {"w": "width", "h": "height", "min-w": "min-width", "min-h": "min-height", "max-w": "max-width", "max-h": "max-height"}[kind]
            return f"{prop}:{sp}"

    # Gap
    m = re.match(r"^gap(?:-([xy]))?-(.+)$", u)
    if m:
        sp = resolve_spacing(m.group(2))
        if sp:
            if m.group(1) == "x":
                return f"column-gap:{sp}"
            if m.group(1) == "y":
                return f"row-gap:{sp}"
            return f"gap:{sp}"

    # Grid columns & col-span
    m = re.match(r"^grid-cols-(\d+)$", u)
    if m:
        return f"grid-template-columns:repeat({m.group(1)},minmax(0,1fr))"
    m = re.match(r"^col-span-(\d+)$", u)
    if m:
        return f"grid-column:span {m.group(1)} / span {m.group(1)}"

    # Z-index
    m = re.match(r"^z-(\d+|\[[^\]]+\])$", u)
    if m:
        v = m.group(1).strip("[]")
        return f"z-index:{v}"

    # Opacity
    m = re.match(r"^opacity-(\d+)$", u)
    if m:
        return f"opacity:{int(m.group(1)) / 100}"

    # Duration
    m = re.match(r"^duration-(\d+)$", u)
    if m:
        return f"transition-duration:{m.group(1)}ms"

    # Line height
    m = re.match(r"^leading-(\d+)$", u)
    if m:
        return f"line-height:{int(m.group(1)) * 0.25}rem"

    # Tracking arbitrary
    m = re.match(r"^tracking-\[([^\]]+)\]$", u)
    if m:
        return f"letter-spacing:{m.group(1)}"

    # Rounded
    m = re.match(r"^rounded(?:-(t|b|l|r|tl|tr|bl|br))?(?:-(.+))?$", u)
    if m:
        side, sz = m.group(1), m.group(2) or "DEFAULT"
        rad = RADII.get(sz) or (sz[1:-1] if sz.startswith("[") and sz.endswith("]") else None)
        if rad:
            if not side:
                return f"border-radius:{rad}"
            side_map = {
                "t": f"border-top-left-radius:{rad};border-top-right-radius:{rad}",
                "b": f"border-bottom-left-radius:{rad};border-bottom-right-radius:{rad}",
                "l": f"border-top-left-radius:{rad};border-bottom-left-radius:{rad}",
                "r": f"border-top-right-radius:{rad};border-bottom-right-radius:{rad}",
            }
            return side_map.get(side)

    # Shadows
    m = re.match(r"^shadow-(.+)$", u)
    if m and m.group(1) in SHADOWS:
        return f"box-shadow:{SHADOWS[m.group(1)]}"

    # Text size or color
    if u.startswith("text-"):
        rest = u[5:]
        if rest in FONT_SIZES:
            fs, lh = FONT_SIZES[rest]
            return f"font-size:{fs};line-height:{lh}"
        if rest.startswith("[") and rest.endswith("]"):
            inner = rest[1:-1]
            if any(inner.endswith(unit) for unit in ("px", "rem", "em", "%")):
                return f"font-size:{inner}"
            return f"color:{inner}"
        col = resolve_color(rest)
        if col:
            return f"color:{col}"

    # Background color or gradient
    if u.startswith("bg-gradient-to-"):
        dirs = {"r": "to right", "l": "to left", "b": "to bottom", "t": "to top", "br": "to bottom right", "tr": "to top right"}
        d = dirs.get(u[15:])
        if d:
            return f"background-image:linear-gradient({d},var(--tw-grad-from,transparent),var(--tw-grad-to,transparent))"
    if u.startswith("from-"):
        col = resolve_color(u[5:])
        if col:
            return f"--tw-grad-from:{col}"
    if u.startswith("to-"):
        col = resolve_color(u[3:])
        if col:
            return f"--tw-grad-to:{col}"
    if u.startswith("bg-"):
        col = resolve_color(u[3:])
        if col:
            return f"background-color:{col}"

    # Border color
    m = re.match(r"^border-(?:(t|b|l|r)-)?(.+)$", u)
    if m:
        side, rest = m.group(1), m.group(2)
        col = resolve_color(rest)
        if col:
            if not side:
                return f"border-color:{col}"
            smap = {"t": "border-top-color", "b": "border-bottom-color", "l": "border-left-color", "r": "border-right-color"}
            return f"{smap[side]}:{col}"

    # Ring color
    if u.startswith("ring-"):
        col = resolve_color(u[5:])
        if col:
            return f"--tw-ring-color:{col}"

    # Accent color
    if u.startswith("accent-"):
        col = resolve_color(u[7:])
        if col:
            return f"accent-color:{col}"

    return None


def generate_utility_css(source_text: str) -> str:
    tokens = set()
    for m in re.finditer(r'class(?:Name)?\s*=\s*["\'`]([^"\'`]+)["\'`]', source_text):
        for tok in m.group(1).split():
            if "${" in tok or "}" in tok or "{" in tok or "?" in tok or tok == ":":
                continue
            tokens.add(tok.strip("'\""))
    # Also scan single/double quoted class strings inside JS ternaries/arrays
    for m in re.finditer(r'["\']([a-z0-9_:\-\[\]/\. ]{3,160})["\']', source_text):
        for tok in m.group(1).split():
            if re.match(r"^(?:sm:|md:|lg:|dark:|hover:|active:|focus:|disabled:|group-hover:|selection:)*-?(?:flex|grid|hidden|block|inline|text-|bg-|border|rounded|p[xytrbl]?-|m[xytrbl]?-|w-|h-|min-|max-|gap|items-|justify-|font-|shadow|ring|z-|opacity-|top-|bottom-|left-|right-|col-span|overflow-|truncate|leading-|tracking-|from-|to-|duration-|space-|accent-)", tok):
                tokens.add(tok)

    base_rules = []
    sm_rules = []
    md_rules = []
    lg_rules = []

    for cls in sorted(tokens):
        parts = cls.split(":")
        util = parts[-1]
        variants = parts[:-1]
        decl = compile_base_utility(util)
        if not decl:
            continue

        sel = "." + css_escape(cls)
        prefix = ""
        pseudo = ""
        bp = None
        for v in variants:
            if v in ("sm", "md", "lg"):
                bp = v
            elif v == "dark":
                prefix = "html.dark " + prefix
            elif v == "hover":
                pseudo += ":hover"
            elif v == "active":
                pseudo += ":active"
            elif v == "focus":
                pseudo += ":focus"
            elif v == "disabled":
                pseudo += ":disabled"
            elif v == "selection":
                pseudo += "::selection"
            elif v == "group-hover":
                prefix = prefix + ".group:hover "

        rule = f"{prefix}{sel}{pseudo}{{{decl}}}"
        if bp == "sm":
            sm_rules.append(rule)
        elif bp == "md":
            md_rules.append(rule)
        elif bp == "lg":
            lg_rules.append(rule)
        else:
            base_rules.append(rule)

    out = ["\n/* Compiled Static Utilities (Zero Runtime Tailwind CDN) */"]
    out.extend(base_rules)
    if sm_rules:
        out.append("@media (min-width:640px){" + "".join(sm_rules) + "}")
    if md_rules:
        out.append("@media (min-width:768px){" + "".join(md_rules) + "}")
    if lg_rules:
        out.append("@media (min-width:1024px){" + "".join(lg_rules) + "}")
    return "\n".join(out)


def main():
    parts_text = []
    for part in PARTS:
        path = SRC / part
        parts_text.append(path.read_text(encoding="utf-8"))

    all_source = "\n".join(parts_text)
    base_css = (SRC / "styles.css").read_text(encoding="utf-8")
    util_css = generate_utility_css(all_source)
    style_tag = f"<style id=\"claridad-static-css\">\n{base_css}\n{util_css}\n</style>"

    out_html = all_source.replace("<!-- CLARIDAD_STATIC_CSS -->", style_tag, 1)
    target = ROOT / "index.html"
    target.write_text(out_html, encoding="utf-8")
    print(f"Built {target} ({len(out_html.splitlines())} lines, {len(out_html)} bytes, static CSS {len(base_css) + len(util_css)} bytes)")


if __name__ == "__main__":
    main()
