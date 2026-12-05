"""
ExBOS Editable User Guide Book Generator (Simple English + Kinyarwanda).

Generates two complete, publication-grade, 100% editable books with real ExBOS screenshots:
  1. docs/ExBOS_User_Guide_Simple_English.docx (+ .odt + .pdf)
  2. docs/ExBOS_User_Guide_Kinyarwanda.docx    (+ .odt + .pdf)

Design standards:
- Simple, everyday English and natural, clear Kinyarwanda (zero hard technical jargon).
- Zero emojis anywhere.
- Editable native Word (.docx) styles, tables, callout boxes, running headers/footers,
  page numbers, and properly scaled high-resolution screenshots with captions.
"""

from __future__ import annotations

import os
import subprocess
from pathlib import Path
from PIL import Image

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor

DOCS_DIR = Path("/home/engineer/ExBos/docs")
SHOT_DIR = DOCS_DIR / "handbook_screenshots"

NAVY = RGBColor(0x07, 0x15, 0x44)
SAPPHIRE = RGBColor(0x0A, 0x27, 0x86)
BLUE = RGBColor(0x21, 0x8D, 0xFF)
EMERALD = RGBColor(0x04, 0x78, 0x57)
TEXT_DARK = RGBColor(0x1E, 0x29, 0x3B)
TEXT_MUTED = RGBColor(0x47, 0x55, 0x69)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)

HEX_NAVY = "071544"
HEX_SAPPHIRE = "0A2786"
HEX_BLUE = "218DFF"
HEX_LIGHT_BLUE = "EDF4FF"
HEX_LIGHT_GREEN = "ECFDF5"
HEX_BORDER_GREEN = "10B981"
HEX_LIGHT_AMBER = "FFFBEB"
HEX_BORDER_AMBER = "D97706"
HEX_ROW_ALT = "F8FAFC"
HEX_BORDER_GRAY = "CBD5E1"


def set_cell_shading(cell, fill_hex: str) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    shd = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{fill_hex}"/>')
    tcPr.append(shd)


def set_cell_margins(cell, top=100, bottom=100, left=140, right=140) -> None:
    tcPr = cell._tc.get_or_add_tcPr()
    tcMar = OxmlElement("w:tcMar")
    for m, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{m}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tcMar.append(node)
    tcPr.append(tcMar)


def set_table_borders(table, color=HEX_BORDER_GRAY, sz="4") -> None:
    tblPr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:left w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:bottom w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:right w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideH w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f'<w:insideV w:val="single" w:sz="{sz}" w:space="0" w:color="{color}"/>'
        f"</w:tblBorders>"
    )
    tblPr.append(borders)


def add_page_number_field(run) -> None:
    fldChar1 = parse_xml(r'<w:fldChar %s w:fldCharType="begin"/>' % nsdecls("w"))
    instrText = parse_xml(r'<w:instrText %s xml:space="preserve"> PAGE </w:instrText>' % nsdecls("w"))
    fldChar2 = parse_xml(r'<w:fldChar %s w:fldCharType="separate"/>' % nsdecls("w"))
    fldChar3 = parse_xml(r'<w:fldChar %s w:fldCharType="end"/>' % nsdecls("w"))
    run._r.append(fldChar1)
    run._r.append(instrText)
    run._r.append(fldChar2)
    run._r.append(fldChar3)


def add_callout(doc: Document, title: str, body: str, kind: str = "tip", add_spacer: bool = True) -> None:
    fill = HEX_LIGHT_GREEN if kind == "tip" else (HEX_LIGHT_AMBER if kind == "warn" else HEX_LIGHT_BLUE)
    accent = HEX_BORDER_GREEN if kind == "tip" else (HEX_BORDER_AMBER if kind == "warn" else HEX_BLUE)
    title_color = EMERALD if kind == "tip" else (RGBColor(0xB4, 0x53, 0x09) if kind == "warn" else SAPPHIRE)

    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    tbl.columns[0].width = Inches(6.5)
    cell = tbl.cell(0, 0)
    cell.width = Inches(6.5)
    set_cell_shading(cell, fill)
    set_cell_margins(cell, top=120, bottom=120, left=180, right=160)
    tcPr = cell._tc.get_or_add_tcPr()
    tcBorders = parse_xml(
        f'<w:tcBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="4" w:space="0" w:color="{fill}"/>'
        f'<w:right w:val="single" w:sz="4" w:space="0" w:color="{fill}"/>'
        f'<w:bottom w:val="single" w:sz="4" w:space="0" w:color="{fill}"/>'
        f'<w:left w:val="single" w:sz="24" w:space="0" w:color="{accent}"/>'
        f"</w:tcBorders>"
    )
    tcPr.append(tcBorders)

    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(2)
    r_title = p.add_run(title + "\n")
    r_title.bold = True
    r_title.font.name = "Calibri"
    r_title.font.size = Pt(10.5)
    r_title.font.color.rgb = title_color

    r_body = p.add_run(body)
    r_body.font.name = "Calibri"
    r_body.font.size = Pt(10)
    r_body.font.color.rgb = TEXT_DARK

    if add_spacer:
        sp = doc.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(6)


def add_chapter_banner(doc: Document, ch_num: int, ch_title: str, ch_subtitle: str, ch_word: str, add_spacer: bool = True) -> None:
    doc.add_page_break()
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    tbl.columns[0].width = Inches(6.5)
    cell = tbl.cell(0, 0)
    cell.width = Inches(6.5)
    set_cell_shading(cell, HEX_SAPPHIRE)
    set_cell_margins(cell, top=160, bottom=160, left=200, right=200)

    p = cell.paragraphs[0]
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(2)

    r_num = p.add_run(f"{ch_word.upper()} {ch_num}\n")
    r_num.bold = True
    r_num.font.name = "Calibri"
    r_num.font.size = Pt(9.5)
    r_num.font.color.rgb = RGBColor(0x9E, 0xDC, 0xFF)

    r_title = p.add_run(ch_title + "\n")
    r_title.bold = True
    r_title.font.name = "Calibri"
    r_title.font.size = Pt(17)
    r_title.font.color.rgb = WHITE

    r_sub = p.add_run(ch_subtitle)
    r_sub.font.name = "Calibri"
    r_sub.font.size = Pt(10.5)
    r_sub.font.color.rgb = RGBColor(0xE2, 0xE8, 0xF0)

    if add_spacer:
        sp = doc.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(6)


def add_subheading(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(10)
    p.paragraph_format.space_after = Pt(4)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(text)
    r.bold = True
    r.font.name = "Calibri"
    r.font.size = Pt(12.5)
    r.font.color.rgb = SAPPHIRE


def add_body(doc: Document, text: str) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(0)
    p.paragraph_format.space_after = Pt(6)
    p.paragraph_format.line_spacing = 1.18
    r = p.add_run(text)
    r.font.name = "Calibri"
    r.font.size = Pt(10.5)
    r.font.color.rgb = TEXT_DARK


def add_steps(doc: Document, steps: list[str]) -> None:
    for idx, step in enumerate(steps, start=1):
        p = doc.add_paragraph()
        p.paragraph_format.left_indent = Inches(0.25)
        p.paragraph_format.first_line_indent = Inches(-0.25)
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(4)
        p.paragraph_format.line_spacing = 1.15

        r_num = p.add_run(f"Step {idx}. " if not step.startswith("Intambwe") else "")
        if r_num.text:
            r_num.bold = True
            r_num.font.name = "Calibri"
            r_num.font.size = Pt(10.5)
            r_num.font.color.rgb = SAPPHIRE

        if ":" in step and step.index(":") < 45:
            head, rest = step.split(":", 1)
            r_h = p.add_run(head + ":")
            r_h.bold = True
            r_h.font.name = "Calibri"
            r_h.font.size = Pt(10.5)
            r_h.font.color.rgb = NAVY
            r_b = p.add_run(rest)
            r_b.font.name = "Calibri"
            r_b.font.size = Pt(10.5)
            r_b.font.color.rgb = TEXT_DARK
        else:
            r_b = p.add_run(step)
            r_b.font.name = "Calibri"
            r_b.font.size = Pt(10.5)
            r_b.font.color.rgb = TEXT_DARK


def add_styled_table(doc: Document, headers: list[str], rows: list[list[str]], col_widths: list[float] | None = None, add_spacer: bool = True) -> None:
    tbl = doc.add_table(rows=len(rows) + 1, cols=len(headers))
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_borders(tbl)

    total_w = 6.5
    widths = col_widths or [total_w / len(headers)] * len(headers)

    # Header row
    hdr_row = tbl.rows[0]
    trPr = hdr_row._tr.get_or_add_trPr()
    trPr.append(parse_xml(f'<w:tblHeader {nsdecls("w")}/>'))
    for c_idx, h_text in enumerate(headers):
        cell = hdr_row.cells[c_idx]
        cell.width = Inches(widths[c_idx])
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(cell, HEX_NAVY)
        set_cell_margins(cell, top=90, bottom=90, left=110, right=110)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(h_text)
        r.bold = True
        r.font.name = "Calibri"
        r.font.size = Pt(9.5)
        r.font.color.rgb = WHITE

    for r_idx, row_vals in enumerate(rows):
        row = tbl.rows[r_idx + 1]
        bg = HEX_ROW_ALT if r_idx % 2 == 1 else "FFFFFF"
        for c_idx, val in enumerate(row_vals):
            cell = row.cells[c_idx]
            cell.width = Inches(widths[c_idx])
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
            set_cell_shading(cell, bg)
            set_cell_margins(cell, top=80, bottom=80, left=110, right=110)
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.12
            r = p.add_run(str(val))
            r.font.name = "Calibri"
            r.font.size = Pt(9.5)
            r.bold = c_idx == 0
            r.font.color.rgb = NAVY if c_idx == 0 else TEXT_DARK

    if add_spacer:
        sp = doc.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(6)


def add_screenshot(doc: Document, filename: str, caption: str, max_width_in: float = 6.2, max_height_in: float = 3.8, add_spacer: bool = True) -> None:
    img_path = SHOT_DIR / filename
    if not img_path.exists():
        return
    try:
        with Image.open(img_path) as im:
            w_px, h_px = im.size
        aspect = w_px / max(1, h_px)
        # Keep portrait mobile screenshots neat & compact
        if aspect < 0.85:
            target_h = min(max_height_in, 3.6)
            target_w = target_h * aspect
        else:
            target_w = max_width_in
            target_h = target_w / aspect
            if target_h > max_height_in:
                target_h = max_height_in
                target_w = target_h * aspect
    except Exception:
        target_w = max_width_in

    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    tbl.columns[0].width = Inches(6.5)
    cell = tbl.cell(0, 0)
    cell.width = Inches(6.5)
    set_cell_shading(cell, "F8FAFC")
    set_cell_margins(cell, top=80, bottom=80, left=80, right=80)
    set_table_borders(tbl, color=HEX_BORDER_GRAY, sz="6")

    p_img = cell.paragraphs[0]
    p_img.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_img.paragraph_format.space_before = Pt(2)
    p_img.paragraph_format.space_after = Pt(4)
    p_img.paragraph_format.keep_with_next = True
    run_img = p_img.add_run()
    run_img.add_picture(str(img_path), width=Inches(target_w))

    p_cap = cell.add_paragraph()
    p_cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    p_cap.paragraph_format.space_before = Pt(2)
    p_cap.paragraph_format.space_after = Pt(2)
    r_cap = p_cap.add_run(caption)
    r_cap.italic = True
    r_cap.font.name = "Calibri"
    r_cap.font.size = Pt(9)
    r_cap.font.color.rgb = TEXT_MUTED

    if add_spacer:
        sp = doc.add_paragraph()
        sp.paragraph_format.space_before = Pt(0)
        sp.paragraph_format.space_after = Pt(6)


def build_book(spec: dict, out_base: Path) -> None:
    doc = Document()

    # Standard Letter / A4 clean margins (0.95 in left/right, 0.85 in top/bottom)
    for section in doc.sections:
        section.page_width = Inches(8.27)   # A4
        section.page_height = Inches(11.69) # A4
        section.top_margin = Inches(0.8)
        section.bottom_margin = Inches(0.8)
        section.left_margin = Inches(0.88)
        section.right_margin = Inches(0.88)
        section.different_first_page_header_footer = True

        # Header on interior pages
        hdr = section.header
        hp = hdr.paragraphs[0]
        hp.alignment = WD_ALIGN_PARAGRAPH.RIGHT
        hr = hp.add_run(f"{spec['header_title']}   |   PYLARIX")
        hr.font.name = "Calibri"
        hr.font.size = Pt(8.5)
        hr.font.color.rgb = TEXT_MUTED

        # Footer with page number
        ftr = section.footer
        fp = ftr.paragraphs[0]
        fp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        fr1 = fp.add_run(f"{spec['footer_label']}   —   {spec['page_word']} ")
        fr1.font.name = "Calibri"
        fr1.font.size = Pt(8.5)
        fr1.font.color.rgb = TEXT_MUTED
        fr_num = fp.add_run()
        fr_num.font.name = "Calibri"
        fr_num.font.size = Pt(8.5)
        fr_num.font.color.rgb = SAPPHIRE
        fr_num.bold = True
        add_page_number_field(fr_num)

    # ---- COVER PAGE ----
    cover_top = doc.add_table(rows=1, cols=1)
    cover_top.alignment = WD_TABLE_ALIGNMENT.CENTER
    cover_top.autofit = False
    cover_top.columns[0].width = Inches(6.5)
    c_cell = cover_top.cell(0, 0)
    c_cell.width = Inches(6.5)
    set_cell_shading(c_cell, HEX_NAVY)
    set_cell_margins(c_cell, top=150, bottom=150, left=220, right=220)

    cp0 = c_cell.paragraphs[0]
    cp0.alignment = WD_ALIGN_PARAGRAPH.CENTER
    seal_path = SHOT_DIR / "00_exbos_cover_logo_seal.png"
    if seal_path.exists():
        cp0.add_run().add_picture(str(seal_path), width=Inches(0.95))

    cp1 = c_cell.add_paragraph()
    cp1.alignment = WD_ALIGN_PARAGRAPH.CENTER
    cp1.paragraph_format.space_before = Pt(6)
    r_kicker = cp1.add_run(spec["cover_kicker"] + "\n")
    r_kicker.bold = True
    r_kicker.font.name = "Calibri"
    r_kicker.font.size = Pt(9.5)
    r_kicker.font.color.rgb = RGBColor(0x9E, 0xDC, 0xFF)

    r_main = cp1.add_run(spec["cover_title"] + "\n")
    r_main.bold = True
    r_main.font.name = "Calibri"
    r_main.font.size = Pt(22)
    r_main.font.color.rgb = WHITE

    r_sub = cp1.add_run(spec["cover_subtitle"])
    r_sub.font.name = "Calibri"
    r_sub.font.size = Pt(11)
    r_sub.font.color.rgb = RGBColor(0xE2, 0xE8, 0xF0)

    sp0 = doc.add_paragraph()
    sp0.paragraph_format.space_before = Pt(0)
    sp0.paragraph_format.space_after = Pt(4)

    banner_path = SHOT_DIR / "00_exbos_handbook_cover_banner.png"
    if banner_path.exists():
        bp = doc.add_paragraph()
        bp.alignment = WD_ALIGN_PARAGRAPH.CENTER
        bp.paragraph_format.space_before = Pt(2)
        bp.paragraph_format.space_after = Pt(6)
        bp.add_run().add_picture(str(banner_path), width=Inches(4.2))

    add_styled_table(
        doc,
        headers=spec["cover_meta_headers"],
        rows=spec["cover_meta_rows"],
        col_widths=[2.2, 4.3],
    )

    add_callout(doc, spec["editable_note_title"], spec["editable_note_body"], kind="info", add_spacer=False)

    # ---- TABLE OF CONTENTS PAGE ----
    doc.add_page_break()
    add_subheading(doc, spec["toc_heading"])
    add_body(doc, spec["toc_intro"])
    toc_rows = [[f"{idx}", ch["title"], ch["subtitle"]] for idx, ch in enumerate(spec["chapters"], start=1)]
    add_styled_table(doc, headers=spec["toc_headers"], rows=toc_rows, col_widths=[0.65, 2.35, 3.5])

    # ---- CHAPTERS ----
    for idx, ch in enumerate(spec["chapters"], start=1):
        add_chapter_banner(doc, idx, ch["title"], ch["subtitle"], spec["chapter_word"])
        for block in ch["blocks"]:
            btype = block["type"]
            if btype == "body":
                add_body(doc, block["text"])
            elif btype == "subheading":
                add_subheading(doc, block["text"])
            elif btype == "steps":
                add_steps(doc, block["items"])
            elif btype == "callout":
                add_callout(doc, block["title"], block["body"], kind=block.get("kind", "tip"))
            elif btype == "table":
                add_styled_table(doc, block["headers"], block["rows"], block.get("widths"))
            elif btype == "screenshot":
                add_screenshot(
                    doc,
                    block["file"],
                    block["caption"],
                    max_width_in=block.get("max_w", 6.1),
                    max_height_in=block.get("max_h", 3.6),
                )

    docx_path = out_base.with_suffix(".docx")
    doc.save(str(docx_path))
    print(f"Saved editable Word book: {docx_path}")

    # Convert to editable LibreOffice Writer (.odt) and print-ready PDF (.pdf)
    for fmt in ("odt", "pdf"):
        subprocess.run(
            ["soffice", "--headless", "--convert-to", fmt, "--outdir", str(out_base.parent), str(docx_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        print(f"Exported {fmt.upper()}: {out_base.with_suffix('.' + fmt)}")


# ==============================================================================
# BOOK 1: SIMPLE ENGLISH EDITION
# ==============================================================================
ENGLISH_BOOK = {
    "header_title": "ExBOS Step-by-Step User Guide (Simple English)",
    "footer_label": "ExBOS User Guide Book — Simple English Edition",
    "page_word": "Page",
    "chapter_word": "Chapter",
    "cover_kicker": "EXCELLENCE BUSINESS OPERATIONS SYSTEM (ExBOS) — BY PYLARIX",
    "cover_title": "ExBOS Step-by-Step User Guide Book",
    "cover_subtitle": "Written in Simple English with Real Screen Pictures — For Every Business Owner & Team",
    "cover_meta_headers": ["Book Information", "Details"],
    "cover_meta_rows": [
        ["Edition", "Simple English Complete Edition (Editable Word .docx, LibreOffice .odt & PDF)"],
        ["Built By", "PYLARIX — Kigali, Rwanda (Beyond Technology, Solution Matters)"],
        ["Official Website", "https://exbos.pages.dev"],
        ["Official WhatsApp Support", "+250 792 946 680 (English & Kinyarwanda)"],
        ["Official Payment Line", "+250 781 963 981 (MTN MoMo / Airtel Money)"],
        ["Updated Date", "December 2026"],
    ],
    "editable_note_title": "How to Edit This Book",
    "editable_note_body": (
        "This book is 100% editable. Open the .docx file in Microsoft Word or Google Docs (or the .odt file in LibreOffice Writer) "
        "to edit any text, change screenshots, add your company logo, or print copies for your staff."
    ),
    "toc_heading": "What You Will Learn in This Book",
    "toc_intro": "Follow these 14 short chapters step by step. Every chapter uses simple everyday words and real screen pictures so anyone can use ExBOS easily on a phone or computer.",
    "toc_headers": ["No.", "Chapter", "What You Can Do After Reading"],
    "chapters": [
        {
            "title": "Welcome to ExBOS & Your 6 Business Types",
            "subtitle": "What ExBOS does and which business type fits your work best.",
            "blocks": [
                {"type": "body", "text": "ExBOS (Excellence Business Operations System) is an easy business app made in Kigali, Rwanda by PYLARIX. It helps you record daily sales, check your stock, separate Cash and MoMo money, track who owes you, manage branches, and see your real profit every day."},
                {"type": "screenshot", "file": "01_public_landing_desktop_en.png", "caption": "Figure 1.1: The ExBOS home page (exbos.pages.dev). Click 'Start Free' to open your business account."},
                {"type": "subheading", "text": "Choose the Business Type That Matches Your Work"},
                {"type": "table", "headers": ["Business Type", "Who It Is For", "Main Things It Tracks"], "rows": [
                    ["1. Make & Sell", "Bakeries, tailors, carpenters, small factories", "Raw materials, batches made, finished items, and true unit cost."],
                    ["2. Buy & Sell", "Shops, supermarkets, pharmacies, hardware, electronics", "Stock count, buying price, selling price, sales, and supplier orders."],
                    ["3. Service-Based", "Salons, clinics, garages, repair shops, agencies", "Client bookings, service jobs, staff share, and unpaid bills."],
                    ["4. Farming & Livestock", "Dairy farms, poultry, pig farms, crop farms", "Animals, feed and medicine costs, milk/egg yields, and harvest sales."],
                    ["5. Food & Hospitality", "Restaurants, cafes, bars, hotels, lodges", "Menu items, kitchen orders, food ingredients, and guest room bills."],
                    ["6. Hybrid Business", "Businesses doing two or more types together", "Combines shop, services, food, or making items in one place."],
                ], "widths": [1.5, 2.2, 2.8]},
                {"type": "screenshot", "file": "05_register_architectures_desktop.png", "caption": "Figure 1.2: Picking your business type during setup so ExBOS shows the right tools for your work."},
                {"type": "callout", "title": "Helpful Tip", "body": "You can switch between English and Kinyarwanda anytime by clicking the language button at the top of the screen.", "kind": "tip"},
            ],
        },
        {
            "title": "Creating Your Account & Signing In",
            "subtitle": "How to open your business account in 3 minutes and sign in online or offline.",
            "blocks": [
                {"type": "subheading", "text": "Part A: Opening a New Account"},
                {"type": "steps", "items": [
                    "Open the website: Go to https://exbos.pages.dev on your phone or computer and click 'Start Free'.",
                    "Enter your details: Type your full name, email address, WhatsApp phone number, and a strong password.",
                    "Confirm your code: Enter the 6-digit code sent to your WhatsApp or email.",
                    "Pick your business type: Choose Make & Sell, Buy & Sell, Services, Farming, Food & Hotel, or Hybrid.",
                    "Enter your business name: Type your shop or company name and your city (for example Kigali, Rwanda).",
                    "Add a Partner Referral Code (Optional): If another ExBOS business invited you, enter their Referral OTP (like EXB-482917) and click 'Verify Code'.",
                    "Choose a plan and finish: Pick Forever Free (0 RWF) or a paid plan (50% OFF for your first 3 months) and click 'Complete Setup'.",
                ]},
                {"type": "subheading", "text": "Part B: Signing In to Your Account"},
                {"type": "steps", "items": [
                    "Open Sign In: Go to https://exbos.pages.dev/login.",
                    "Type your email and password: Enter the email and password you used when registering.",
                    "Click Sign In: Your dashboard opens right away.",
                ]},
                {"type": "screenshot", "file": "03_signin_desktop.png", "caption": "Figure 2.1: Sign In screen on computer. Enter your email and password to open your dashboard."},
                {"type": "screenshot", "file": "04_signin_mobile.png", "caption": "Figure 2.2: Sign In screen on a mobile phone. Clean and easy to tap with one hand."},
                {"type": "callout", "title": "Signing In Without Internet (Offline Mode)", "body": "After you sign in once with internet on your phone or computer, ExBOS remembers your account safely. If the internet goes off later, you can still sign in with your same email and password and keep working!", "kind": "tip"},
            ],
        },
        {
            "title": "Your Home Dashboard & 'Where Is My Money?'",
            "subtitle": "How to read your money, daily sales, and business health in 30 seconds.",
            "blocks": [
                {"type": "body", "text": "When you open your dashboard, ExBOS answers the 3 most important daily questions for every business owner: How much money did I make today? Where is my money sitting right now? Who owes me money?"},
                {"type": "screenshot", "file": "06_dashboard_overview_desktop.png", "caption": "Figure 3.1: Main Dashboard Overview showing sales, profit, stock value, and quick action buttons."},
                {"type": "screenshot", "file": "07_dashboard_overview_mobile.png", "caption": "Figure 3.2: Mobile Dashboard view built for busy shop owners on the move."},
                {"type": "subheading", "text": "Understanding the 'Where Is My Money?' Screen"},
                {"type": "table", "headers": ["Money Bucket", "What It Means in Simple Words"], "rows": [
                    ["Cash in Hand", "Physical cash sitting inside your shop drawer or cash box right now."],
                    ["MTN MoMo / Airtel Money", "Digital mobile money received from customers minus MoMo expenses."],
                    ["Bank Balance", "Business money sitting inside your bank account."],
                    ["Value of Stock", "Total money currently tied up in unsold items on your shelves."],
                    ["Owed to Me (Customer Debts)", "Money customers still need to pay you from credit sales."],
                    ["What I Owe (Supplier Bills)", "Money you still need to pay your suppliers for stock."],
                    ["Owner Withdrawals", "Money you took out of the business for personal or home use."],
                ], "widths": [2.2, 4.3]},
                {"type": "screenshot", "file": "08_cash_flow_curve_desktop.png", "caption": "Figure 3.3: Cash Flow Curve chart showing money coming in versus money going out over time."},
            ],
        },
        {
            "title": "Adding & Managing Your Products and Stock",
            "subtitle": "How to add products, set prices, add colors/styles, and avoid running out of stock.",
            "blocks": [
                {"type": "steps", "items": [
                    "Open Products: Click 'Products' (or 'Stock') in the left menu.",
                    "Click 'Add Product': A simple form pops up on your screen.",
                    "Fill in the product details: Enter Product Name, Category, Buying Cost (how much you paid), Selling Price (how much customers pay), and Starting Stock Quantity.",
                    "Add optional Color & Style: If you sell clothes, shoes, or phones, you can also type the Color (e.g. Black) and Style (e.g. Size 42).",
                    "Set Low-Stock Warning: Type a small number like 5 so ExBOS warns you before the item finishes.",
                    "Click 'Save Product': Your product appears immediately in your live stock list.",
                ]},
                {"type": "screenshot", "file": "12_add_product_modal_desktop.png", "caption": "Figure 4.1: Add New Product form. Enter buying cost and selling price so ExBOS calculates your real profit automatically."},
                {"type": "screenshot", "file": "10_products_table_desktop.png", "caption": "Figure 4.2: Live Products & Stock table showing stock counts, prices, and low-stock badges."},
                {"type": "screenshot", "file": "11_products_cards_mobile.png", "caption": "Figure 4.3: Mobile product cards — search, edit, or check stock quickly from your phone."},
                {"type": "callout", "title": "Why Buying Price Matters", "body": "Always enter your real buying cost (including transport or moto delivery). That way ExBOS calculates your true profit on every single sale and warns you if you ever sell below cost.", "kind": "warn"},
            ],
        },
        {
            "title": "Recording Daily Sales & Collecting Customer Debts",
            "subtitle": "How to record Cash, MoMo, or Credit sales and remind unpaid customers on WhatsApp.",
            "blocks": [
                {"type": "steps", "items": [
                    "Open Sales: Click 'Sales' in the left menu and tap 'Record Sale'.",
                    "Pick the product: Select the item from your list and type how many units the customer is buying.",
                    "Choose how they paid: Pick Cash, MTN MoMo, Airtel Money, Bank, or Credit (Unpaid).",
                    "For Partial or Credit sales: Enter the customer's name and phone number, plus any partial deposit they paid today.",
                    "Click 'Save Sale': ExBOS automatically reduces your stock count and updates your Cash/MoMo balance.",
                    "Collect Unpaid Debts: Open 'Customers' -> 'Unpaid Customers' and click 'Remind on WhatsApp' to send a polite payment reminder.",
                ]},
                {"type": "screenshot", "file": "15_record_sale_modal_desktop.png", "caption": "Figure 5.1: Record a Sale screen. Pick the product, quantity, and payment channel (Cash, MoMo, Bank, or Credit)."},
                {"type": "screenshot", "file": "14_sales_ledger_desktop.png", "caption": "Figure 5.2: Live Sales History showing paid sales, credit balances, and receipt actions."},
            ],
        },
        {
            "title": "Purchases, Daily Expenses & Monthly Fixed Bills",
            "subtitle": "How to track restocking, shop expenses, rent, salaries, and free safety calculators.",
            "blocks": [
                {"type": "subheading", "text": "1. Recording a Stock Purchase (Restock)"},
                {"type": "steps", "items": [
                    "Open Purchases: Click 'Purchases' -> 'Record Purchase'.",
                    "Pick the product & quantity: Type how many units you bought and the unit buying cost.",
                    "Choose payment method: Pick Cash, MoMo, Bank, or Supplier Credit (Pay Later).",
                    "Save: Your stock count automatically increases right away.",
                ]},
                {"type": "subheading", "text": "2. Recording Daily Expenses & Monthly Bills"},
                {"type": "steps", "items": [
                    "Daily Expenses: Click 'Expenses' -> 'Add Expense' for transport, lunch, electricity, bags, or repairs.",
                    "Monthly Fixed Bills: Inside 'Expenses', add your recurring Rent, Staff Salaries, Power, and Internet so ExBOS knows how much you must earn each month to stay profitable.",
                ]},
                {"type": "subheading", "text": "3. Using the 5 Free Business Calculators"},
                {"type": "body", "text": "Before you spend money on a new shop or stock, open 'Business Tools' to calculate your Break-Even Sales Target, 6-Month Safety Money (Monthly Bills x 6), Startup Capital, Profit Target, and Emergency Fund. All fields start empty so you simply type your own real numbers."},
                {"type": "screenshot", "file": "22_financial_calculators_clean_desktop.png", "caption": "Figure 6.1: Clean Free Financial Calculators — type your own monthly bills to see your 6-Month Safety Money target."},
            ],
        },
        {
            "title": "Cashier Shifts & Daily Cash-Up",
            "subtitle": "How to check that the cash inside your shop drawer matches your daily sales.",
            "blocks": [
                {"type": "body", "text": "At the start and end of every business day, use Cashier Shifts so money never disappears from your cash box without notice."},
                {"type": "steps", "items": [
                    "Open Shift (Morning): Click 'Open Shift' and type the starting change sitting in your cash box (for example 50,000 RWF).",
                    "Sell normally all day: Record every Cash sale, MoMo sale, and Cash expense as customers come in.",
                    "Close Shift (Evening): Count the physical money inside your cash box, click 'Close Shift', and enter the exact counted amount.",
                    "Check Expected vs. Counted: ExBOS automatically calculates Expected Cash = Starting Cash + Cash Sales - Cash Expenses (MoMo sales are separated cleanly).",
                    "Automatic Shortage Alert: If the cash box is short by more than 1,000 RWF, ExBOS immediately alerts the Business Owner on the dashboard and WhatsApp.",
                ]},
                {"type": "callout", "title": "Simple Daily Formula", "body": "Expected Cash in Drawer = Opening Cash + Cash Sales - Cash Expenses. Mobile Money (MTN MoMo / Airtel Money) is tracked separately so it never confuses your physical drawer count.", "kind": "info"},
            ],
        },
        {
            "title": "Managing Branches, Stock Transfers & Staff Roles",
            "subtitle": "How to grow to multiple shops while keeping Main HQ 100% in control.",
            "blocks": [
                {"type": "steps", "items": [
                    "Open Branches Hub: Click 'Branches' in the left sidebar (available to Business Owners).",
                    "Add a New Branch: Click 'Add Branch', type the branch name and location (for example Remera Branch), and save.",
                    "Invite a Branch Manager: Enter the manager's name, email, and phone. They receive a private invite link to set their own password.",
                    "Control Branch Permissions: Choose exactly what that Branch Manager is allowed to do — allow or block adding products, recording expenses, setting a maximum expense limit (for example 15,000 RWF), editing prices, or deleting records.",
                    "Send Stock from Main HQ: Click 'Transfer Stock', select the product and quantity to move from Main HQ to the branch. ExBOS deducts HQ stock and adds branch stock automatically.",
                    "Freeze a Branch (Emergency Lock): If anything looks wrong, click 'Freeze Branch' to make that branch read-only immediately on both the Web App and WhatsApp.",
                ]},
                {"type": "screenshot", "file": "17_multi_branch_center_desktop.png", "caption": "Figure 8.1: Multi-Branch Control Center — add branches, send stock, set limits, and compare branch performance."},
                {"type": "screenshot", "file": "19_owner_vs_hq_manager_hierarchy_desktop.png", "caption": "Figure 8.2: Clear security boundary — Business Owner sees all branches and total profit; each Branch Manager only sees their own assigned branch."},
                {"type": "screenshot", "file": "20_mobile_branch_cards_and_inspector.png", "caption": "Figure 8.3: Inspecting branch sales and stock from your phone."},
            ],
        },
        {
            "title": "Real Profit Reports & RRA Tax Center (VAT 18% / 3%)",
            "subtitle": "How to see true net profit and prepare clean RRA tax numbers in minutes.",
            "blocks": [
                {"type": "body", "text": "Cash coming in today is NOT your profit. ExBOS automatically subtracts Cost of Goods Sold (what you paid for the items sold) and Operating Expenses (rent, transport, salaries) to show your true Net Profit."},
                {"type": "screenshot", "file": "16_profit_and_loss_report_desktop.png", "caption": "Figure 9.1: Profit & Loss report showing Revenue, Cost of Goods Sold, Gross Profit, Expenses, and True Net Profit."},
                {"type": "subheading", "text": "Setting Up RRA Tax & EBM Reports"},
                {"type": "steps", "items": [
                    "Open Settings -> RRA Tax & EBM: Turn on RRA Tax tracking and enter your 9-digit RRA TIN.",
                    "Choose your tax type: Pick VAT 18% (if VAT registered) or 3% Turnover Tax (for small businesses).",
                    "Record EBM numbers on purchases: When buying stock from VAT suppliers, enter the Supplier TIN and EBM Receipt Number so ExBOS counts your Claimable Input VAT accurately.",
                    "Export for RRA e-Tax: Open 'Reports' -> 'RRA Tax Center' to view Output VAT, Claimable Input VAT, Net VAT Payable, and download Excel/CSV Annexes in 1 click.",
                ]},
            ],
        },
        {
            "title": "Sharing Receipts, Invoices & Public QR Links",
            "subtitle": "How to send professional receipts and invoices to customers without printing paper.",
            "blocks": [
                {"type": "steps", "items": [
                    "Open Document Sharing: Click 'Document Sharing' in the left menu.",
                    "Create or pick a document: Select any Sale Receipt, Customer Invoice, Quotation, or Purchase Order.",
                    "Preview & Download: View the clean branded document and download as PDF, Excel, or Word.",
                    "Share via WhatsApp or QR Link: Click 'Share Link' to send a safe public link (/d/...) with a scannable QR code. Your customer can open and verify their receipt on any phone without needing an ExBOS login.",
                ]},
                {"type": "callout", "title": "Privacy Guarantee", "body": "Public receipt links (/d/...) only show that single receipt and your business contact header. They NEVER expose your other sales, profit, or private business records.", "kind": "tip"},
            ],
        },
        {
            "title": "Using ExBOS on WhatsApp (Menus 1 to 12 & AI Photo Scanner)",
            "subtitle": "Run your whole shop straight from WhatsApp — by text, voice note, or notebook photo.",
            "blocks": [
                {"type": "body", "text": "Send 'Hi' to the official ExBOS WhatsApp Business number (+250 792 946 680). ExBOS replies with a numbered menu. Simply reply with a number! Every entry asks you to confirm (YES / EDIT / NO) before saving so you never save a mistake."},
                {"type": "table", "headers": ["Reply #", "What It Does on WhatsApp"], "rows": [
                    ["1", "View, Edit & Delete Products (see live stock counts)."],
                    ["2", "Record a Sale step by step (deducts stock automatically)."],
                    ["3", "Record a Purchase / Restock (adds stock automatically)."],
                    ["4", "Record an Expense (Cash or MoMo)."],
                    ["5", "Live Business Report (today's sales, profit, and stock summary)."],
                    ["6", "Unpaid Customers & Reminders (send debt reminders)."],
                    ["7", "Verify Customer Payment (mark an unpaid customer as paid)."],
                    ["8", "Add a New Product (even with optional Color & Style)."],
                    ["9", "Change Language (switch between English and Kinyarwanda)."],
                    ["11", "Branch Management (Owner only: check branches, freeze/unfreeze)."],
                    ["12", "Daily Draft Sheet AI Scanner: Send a PHOTO of your sales notebook, a VOICE NOTE, or a text note — ExBOS AI scans all items sold/spent and asks YES to save and update stock!"],
                ], "widths": [0.9, 5.6]},
                {"type": "callout", "title": "How Menu 12 (Notebook Photo Scanner) Works", "body": "At the end of a busy day, reply 12 on WhatsApp and take a clear photo of your handwritten sales sheet (or send a voice note explaining what you sold). ExBOS reads every product, quantity, and price, shows you a clean verification list, and saves everything when you reply YES!", "kind": "tip"},
            ],
        },
        {
            "title": "Trash & 1-Click Undo (Bringing Back Deleted Items)",
            "subtitle": "Never worry about deleting or editing something by mistake.",
            "blocks": [
                {"type": "body", "text": "Whenever you delete a product, sale, purchase, expense, customer, or monthly bill, ExBOS does NOT destroy it right away. It safely moves it into Trash. Even when you edit a product price or quantity, ExBOS saves the old version so you can undo your change anytime."},
                {"type": "steps", "items": [
                    "Open Settings: Click 'Settings' in the left menu.",
                    "Scroll to 'Trash & Undo (Bring Back Deleted Items)': You will see all deleted items and recent edits.",
                    "Filter if needed: Tap 'All Saved Actions', 'Deleted Items', or 'Recent Changes (Undo Edit)'.",
                    "Click 'Restore Item' (or 'Undo Change'): The item goes right back into your shop immediately!",
                    "Empty Trash (Optional): Only click 'Empty Trash' when you are 100% sure you never need those items again.",
                ]},
                {"type": "screenshot", "file": "18_settings_administration_desktop.png", "caption": "Figure 12.1: Settings area where Business Owners manage Business Profile, Trash & 1-Click Undo, Security, and Subscription."},
                {"type": "callout", "title": "Owner-Only Protection", "body": "Only the Business Owner can access Trash & Undo. Branch Managers cannot empty Trash or hide deleted records.", "kind": "warn"},
            ],
        },
        {
            "title": "Subscription Plans (50% OFF First 3 Months) & Referral OTP",
            "subtitle": "Transparent RWF plans, paying via MoMo, and earning Platinum status by inviting businesses.",
            "blocks": [
                {"type": "subheading", "text": "1. First 3 Months 50% OFF Intro Discount"},
                {"type": "body", "text": "New subscribers get a 50% discount for their first 3 monthly payments on paid plans (for example: if a plan is 10,000 RWF/month, you only pay 5,000 RWF/month for Month 1, Month 2, and Month 3; from Month 4 onward you pay the standard monthly price)."},
                {"type": "screenshot", "file": "21_pricing_50_percent_off_desktop.png", "caption": "Figure 13.1: ExBOS Subscription Plans showing the crossed-out regular price and 50% OFF rate for your first 3 months."},
                {"type": "subheading", "text": "2. How to Pay & Activate Your Plan"},
                {"type": "steps", "items": [
                    "Open Settings -> Subscription: Pick Bronze, Silver, or Gold.",
                    "Pay via MTN MoMo or Airtel Money: Send the exact discounted amount shown to the official ExBOS number: +250 781 963 981.",
                    "Paste your payment SMS message (or upload screenshot): Copy the MoMo confirmation SMS message and paste it into the Payment Confirmation box, then click 'Submit for Activation'.",
                    "Fast Activation: The ExBOS Super Admin checks your copied message proof and activates your plan for 30 days.",
                ]},
                {"type": "subheading", "text": "3. Earn Free Platinum Status with Your Generated Referral OTP"},
                {"type": "steps", "items": [
                    "Find your unique Referral OTP: Open Settings -> Subscription and scroll to 'Your Generated Referral OTP & Progress'. You will see your own code (like EXB-482917).",
                    "Share on WhatsApp: Click 'Copy Code' or 'Share on WhatsApp' and send it to fellow business owners.",
                    "Track your live progress: Whenever an invited business registers or upgrades using your code and completes a paid plan, your progress bar moves up (+1 Verified Paid) automatically!",
                    "Unlock Platinum: Once you reach the required number of verified paid businesses, ExBOS automatically unlocks your Platinum Partner reward!",
                ]},
            ],
        },
        {
            "title": "Working Offline, Business Guides & Getting Support",
            "subtitle": "Keep selling when internet is down and get help whenever you need it.",
            "blocks": [
                {"type": "subheading", "text": "1. Working Without Internet (Offline Mode)"},
                {"type": "steps", "items": [
                    "Keep recording normally: If your Wi-Fi or mobile data cuts off, keep recording sales, expenses, and restocks on ExBOS.",
                    "Safe device queue: ExBOS saves your entries safely on your phone/computer and shows a small pending sync badge.",
                    "Automatic sync when internet returns: As soon as internet comes back, ExBOS uploads everything automatically — with built-in protection so sales are never duplicated and stock is never deducted twice.",
                ]},
                {"type": "subheading", "text": "2. Simple Business Guides & Support"},
                {"type": "screenshot", "file": "23_resources_simple_guides_desktop.png", "caption": "Figure 14.1: Simple Guides to Grow Your Business (exbos.pages.dev/resources) — short, practical tips for every shop owner."},
                {"type": "table", "headers": ["Support Channel", "How to Reach PYLARIX / ExBOS"], "rows": [
                    ["Official WhatsApp Assistant & Support", "+250 792 946 680 (English & Kinyarwanda)"],
                    ["Official MoMo / Airtel Payment Line", "+250 781 963 981"],
                    ["Official Website", "https://exbos.pages.dev"],
                    ["Head Office", "PYLARIX — Kigali, Rwanda"],
                ], "widths": [2.4, 4.1]},
            ],
        },
    ],
}

# ==============================================================================
# BOOK 2: KINYARWANDA EDITION
# ==============================================================================
KINYARWANDA_BOOK = {
    "header_title": "Igitabo cy'Ukoresha ExBOS — Intambwe ku Ntambwe (Ikinyarwanda)",
    "footer_label": "Igitabo cy'Ukoresha ExBOS — Ikinyarwanda",
    "page_word": "Urupapuro",
    "chapter_word": "Igice cya",
    "cover_kicker": "EXCELLENCE BUSINESS OPERATIONS SYSTEM (ExBOS) — YAKOZWE NA PYLARIX",
    "cover_title": "Igitabo cy'Ukoresha ExBOS Intambwe ku Ntambwe",
    "cover_subtitle": "Igitabo Cyoroshye Gusoma mu Kinyarwanda gifite Amafoto Nyayo ya Sisitemu",
    "cover_meta_headers": ["Amakuru y'Igitabo", "Ibisobanuro"],
    "cover_meta_rows": [
        ["Ubwoko bw'Igitabo", "Ikinyarwanda — Gishobora Guhindurwa (Word .docx, LibreOffice .odt na PDF)"],
        ["Uwakoze Sisitemu", "PYLARIX — Kigali, Rwanda (Beyond Technology, Solution Matters)"],
        ["Urubuga Rwemewe", "https://exbos.pages.dev"],
        ["WhatsApp y'Ubufasha", "+250 792 946 680 (Ikinyarwanda n'Icyongereza)"],
        ["Nimero yo Kwishyura", "+250 781 963 981 (MTN MoMo / Airtel Money)"],
        ["Itariki", "Ukuboza 2026"],
    ],
    "editable_note_title": "Uko Wahindura Iki Gitabo (Editable Guide)",
    "editable_note_body": (
        "Iki gitabo gishobora guhindurwa 100%. Fungura dosiye ya .docx muri Microsoft Word cyangwa Google Docs "
        "(cyangwa .odt muri LibreOffice Writer) kugira ngo uhindure amagambo, ushyireho ikirango cy'ubucuruzi bwawe, "
        "cyangwa ugicapishe ugihe abakozi bawe."
    ),
    "toc_heading": "Ibyo Uziga Muri Iki Gitabo",
    "toc_intro": "Kurikiza ibi bice 14 intambwe ku ntambwe. Buri gice gikoresha Ikinyarwanda cyoroshye kandi gifite amafoto nyayo agaragaza aho ukanze kuri telefoni cyangwa mudasobwa.",
    "toc_headers": ["No.", "Igice", "Icyo Uzashobora Gukora"],
    "chapters": [
        {
            "title": "Ikaze kuri ExBOS n'Ubwoko 6 bw'Ubucuruzi",
            "subtitle": "Icyo ExBOS ikora n'ubwoko bw'ubucuruzi bukwiranye n'akazi kawe.",
            "blocks": [
                {"type": "body", "text": "ExBOS (Excellence Business Operations System) ni sisitemu y'ubucuruzi yakorewe i Kigali mu Rwanda na PYLARIX. Igufasha kwandika ibyo ugurisha buri munsi, gukurikirana ububiko (stock), gutandukanya Cash na MoMo, kumenya abagufitiye ideni, kugenzura amashami, no kumenya inyungu yawe nyakuri buri munsi."},
                {"type": "screenshot", "file": "02_public_landing_desktop_rw.png", "caption": "Ifoto 1.1: Urubuga rw'itangiriro rwa ExBOS mu Kinyarwanda (exbos.pages.dev). Kanda 'Tangira ku Buntu' ufungure konti."},
                {"type": "subheading", "text": "Hitamo Ubwoko bw'Ubucuruzi Buhuye n'Akazi Kawe"},
                {"type": "table", "headers": ["Ubwoko bw'Ubucuruzi", "Abo Bugenewe", "Ibyo Bukurikirana"], "rows": [
                    ["1. Gukora no Kugurisha (Make & Sell)", "Abakora imigati, abadozi, ababaji, inganda nto", "Ibikoresho fatizo, ibyakozwe, ibicuruzwa byuzuye, n'igiciro nyakuri cyo kubikora."],
                    ["2. Kurangura no Kugurisha (Buy & Sell)", "Amaduka, farumasi, amaguriro, ibikoresho by'ubwubatsi", "Umubare uri muri stock, igiciro waranguyeho, igiciro ugurishaho, n'abarangurirwa."],
                    ["3. Ubucuruzi bwa Serivisi", "Saloni, amavuriro, amagaraji, ibiro bya serivisi", "Abakiriya, serivisi zatanzwe, imishahara/komisiyo y'abakozi, n'amadeni."],
                    ["4. Ubuhinzi n'Ubworozi", "Aborozi b'inka, inkoko, ingurube, n'abahinzi", "Amatungo, ibiryo n'imiti, umukamo/amagi, n'ibyasaruwe byagurishijwe."],
                    ["5. Ibiribwa n'Amahoteli", "Resitora, kafeteriya, utubari, amahoteli, amacumbi", "Amoko y'ibiribwa (Menu), komande z'igikoni, ibirungo, n'ibyumba by'abashyitsi."],
                    ["6. Ubucuruzi Buvanze (Hybrid)", "Ubucuruzi bukora ibikorwa birenze kimwe icyarimwe", "Buhuriza hamwe iduka, serivisi, resitora, cyangwa gukora ibicuruzwa hamwe."],
                ], "widths": [1.6, 2.1, 2.8]},
                {"type": "screenshot", "file": "05_register_architectures_desktop.png", "caption": "Ifoto 1.2: Guhitamo ubwoko bw'ubucuruzi igihe ufungura konti kugira ngo ExBOS iguhe ibikoresho bigukwiriye."},
                {"type": "callout", "title": "Inama Yoroshye", "body": "Ushobora guhindura ururimi hagati y'Ikinyarwanda n'Icyongereza igihe icyo ari cyo cyose ukanze ahanditse ururimi hejuru.", "kind": "tip"},
            ],
        },
        {
            "title": "Gufungura Konti no Kwinjira (Online na Offline)",
            "subtitle": "Uko ufungura konti y'ubucuruzi mu minota 3 n'uko winjira nta interineti ihari.",
            "blocks": [
                {"type": "subheading", "text": "Igice A: Gufungura Konti Nshya"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura urubuga: Jya kuri https://exbos.pages.dev kuri telefoni cyangwa mudasobwa ukande 'Tangira ku Buntu'.",
                    "Intambwe 2 — Andika amakuru yawe: Shyriramo amazina yawe, imeri, nimero ya WhatsApp, n'ijambobanga rikomeye.",
                    "Intambwe 3 — Emeza kode: Andika kode y'imibare 6 yohererejwe kuri WhatsApp cyangwa imeri yawe.",
                    "Intambwe 4 — Hitamo ubwoko bw'ubucuruzi: Hitamo muri bwa bwoko 6 buhuye n'akazi kawe.",
                    "Intambwe 5 — Andika izina ry'ubucuruzi: Andika izina ry'iduka cyangwa sosiyete yawe n'aho ukorera (urugero: Kigali, Rwanda).",
                    "Intambwe 6 — Shyiramo Kode y'Uwakuzanye (Niba uyifite): Niba hari umucuruzi wa ExBOS waguhaye kode ye (urugero: EXB-482917), yishyiremo ukande 'Verify Code'.",
                    "Intambwe 7 — Hitamo ifatabuguzi urangize: Hitamo 'Ubuntu Iteka (0 RWF)' cyangwa ifatabuguzi ryishyurwa (rigabanyijwe 50% mu mezi 3 ya mbere) ukande 'Soza'.",
                ]},
                {"type": "subheading", "text": "Igice B: Kwinjira muri Konti Yawe (Sign In)"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura aho binjirira: Jya kuri https://exbos.pages.dev/login.",
                    "Intambwe 2 — Andika imeri n'ijambobanga: Shyiramo imeri n'ijambobanga wakoresheje ufungura konti.",
                    "Intambwe 3 — Kanda Kwinjira (Sign In): Sisitemu irahita ifungura ubucuruzi bwawe.",
                ]},
                {"type": "screenshot", "file": "03_signin_desktop.png", "caption": "Ifoto 2.1: Aho binjirira kuri mudasobwa. Andika imeri n'ijambobanga ukande Kwinjira."},
                {"type": "screenshot", "file": "04_signin_mobile.png", "caption": "Ifoto 2.2: Aho binjirira kuri telefoni — byoroshye gukoresha n'ukuboko kumwe."},
                {"type": "callout", "title": "Kwinjira Nta Interineti Ihari (Offline Mode)", "body": "Iyo winjiye rimwe ufite interineti kuri telefoni cyangwa mudasobwa yawe, ExBOS ibika amakuru yawe neza. Interineti yagenda, urakomeza kwinjira ukoresheje imeri n'ijambobanga byawe ugakomeza gucuruza!", "kind": "tip"},
            ],
        },
        {
            "title": "Ahabanza n'Igice cya 'Amafaranga Yanjye Ari He?'",
            "subtitle": "Uko usoma amafaranga yawe, ibyo wagurishije, n'ubuzima bw'ubucuruzi mu masegonda 30.",
            "blocks": [
                {"type": "body", "text": "Iyo ufunguye dashboard yawe, ExBOS ihita igusubiza ibibazo 3 by'ingenzi buri munsi: Nagurishije angahe uyu munsi? Amafaranga yanjye ari he ubu? Ninde umfitiye ideni?"},
                {"type": "screenshot", "file": "06_dashboard_overview_desktop.png", "caption": "Ifoto 3.1: Ahabanza kuri mudasobwa hagaragaza ibyagurishijwe, inyungu, agaciro ka stock, n'amabutoni yihuse."},
                {"type": "screenshot", "file": "07_dashboard_overview_mobile.png", "caption": "Ifoto 3.2: Ahabanza kuri telefoni igendanwa habugenewe ku bacuruzi bari mu kazi."},
                {"type": "subheading", "text": "Gusobanukirwa 'Amafaranga Yanjye Ari He?'"},
                {"type": "table", "headers": ["Aho Amafaranga Ari", "Ibisobanuro mu Kinyarwanda Cyoroshye"], "rows": [
                    ["Cash mu Ntoki", "Amafaranga afatika ari mu gasanduku (drawer) ko mu iduka ryawe ubu."],
                    ["MTN MoMo / Airtel Money", "Amafaranga yinjiye kuri MoMo akuwemo ayo wasohoye kuri MoMo."],
                    ["Amafaranga kuri Banki", "Amafaranga y'ubucuruzi abitse kuri konti yawe ya banki."],
                    ["Agaciro ka Stock", "Amafaranga ari mu bicuruzwa bitaragurishwa biri mu iduka."],
                    ["Ayo Bangomba (Amadeni y'Abakiriya)", "Amafaranga abakiriya bagomba kukwishyura ku byo baguze ku ideni."],
                    ["Ayo Ngomba Abandi (Abaranguzi)", "Amafaranga ugomba kwishyura abo waranguyeho ibicuruzwa."],
                    ["Ayo Wakoresheje ku Giti Cyawe", "Amafaranga wakuye mu bucuruzi ukayakoresha mu rugo cyangwa ibyawe bwite."],
                ], "widths": [2.2, 4.3]},
                {"type": "screenshot", "file": "08_cash_flow_curve_desktop.png", "caption": "Ifoto 3.3: Igishushanyo kigaragaza uko amafaranga yinjira n'uko asohoka mu gihe runaka."},
            ],
        },
        {
            "title": "Kongeramo Ibicuruzwa no Gucunga Stock",
            "subtitle": "Uko wandika ibicuruzwa, ugashyiraho ibiciro, ibara/ubwoko, n'integuza ya stock nke.",
            "blocks": [
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Ibicuruzwa: Kanda 'Products' (cyangwa 'Stock') mu ruhande rw'ibumoso.",
                    "Intambwe 2 — Kanda 'Add Product': Harafunguka ifishi yoroshye yo kwandikamo igicuruzwa.",
                    "Intambwe 3 — Uzuza amakuru: Andika Izina ry'Igicuruzwa, Icyiciro, Igiciro Waranguyeho, Igiciro Ugurishaho, n'Umubare Ufite muri Stock.",
                    "Intambwe 4 — Ibara n'Ubwoko (Niba bibikenewe): Niba ucuruza imyenda, inkweto, cyangwa telefoni, ushobora kwandika Ibara (urugero: Umukara) n'Ubwoko (urugero: Nomero 42).",
                    "Intambwe 5 — Integuza ya Stock Nke: Andika umubare muto nk'5 kugira ngo ExBOS ikuburire mbere y'uko igicuruzwa gishira.",
                    "Intambwe 6 — Kanda 'Save Product': Igicuruzwa gihita kigaragara muri stock yawe ako kanya.",
                ]},
                {"type": "screenshot", "file": "12_add_product_modal_desktop.png", "caption": "Ifoto 4.1: Aho bongerera igicuruzwa gishya. Shyiramo igiciro waranguyeho kugira ngo ExBOS ikubarire inyungu nyayo."},
                {"type": "screenshot", "file": "10_products_table_desktop.png", "caption": "Ifoto 4.2: Urutonde rw'ibicuruzwa bigaragaza umubare usigaye muri stock n'ibiciro."},
                {"type": "screenshot", "file": "11_products_cards_mobile.png", "caption": "Ifoto 4.3: Ibicuruzwa kuri telefoni — shakisha, hindura igiciro, cyangwa reba stock byihuse."},
                {"type": "callout", "title": "Impamvu Igiciro Waranguyeho Ari Ngombwa", "body": "Buri gihe shyiramo igiciro nyakuri waranguyeho (ubariyemo na tike/moto). Nibwo ExBOS ikubarira inyungu nyayo kandi ikakuburira igihe ugiye kugurisha uhomba.", "kind": "warn"},
            ],
        },
        {
            "title": "Kwandika Ibyagurishijwe no Kwishyuza Amadeni",
            "subtitle": "Uko wandika ibyagurishijwe kuri Cash, MoMo cyangwa Ideni ukanibutsa abakiriya kuri WhatsApp.",
            "blocks": [
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Ibyagurishijwe (Sales): Kanda 'Sales' hanyuma ukande 'Record Sale'.",
                    "Intambwe 2 — Hitamo igicuruzwa: Hitamo igicuruzwa ku rutonde wandike n'umubare umukiriya aguze.",
                    "Intambwe 3 — Hitamo uburyo yishyuye: Hitamo Cash, MTN MoMo, Airtel Money, Banki, cyangwa Ideni (Credit).",
                    "Intambwe 4 — Ku ideni cyangwa kwishyura igice: Andika izina n'inimero ya telefoni y'umukiriya, n'amafaranga yishyuye uyu munsi.",
                    "Intambwe 5 — Kanda 'Save Sale': ExBOS ihita ikura ibyagurishijwe muri stock ikanongera amafaranga yawe.",
                    "Intambwe 6 — Kwishyuza abakiriya kuri WhatsApp: Jya kuri 'Customers' -> 'Unpaid Customers' ukande 'Remind on WhatsApp' ubwoherereze ubutumwa bwo kubibutsa mu kinyabupfura.",
                ]},
                {"type": "screenshot", "file": "15_record_sale_modal_desktop.png", "caption": "Ifoto 5.1: Aho bandikira ibyagurishijwe. Hitamo igicuruzwa, ingano, n'uburyo bwo kwishyura."},
                {"type": "screenshot", "file": "14_sales_ledger_desktop.png", "caption": "Ifoto 5.2: Urutonde rw'ibyagurishijwe rugaragaza ibyishyuwe, amadeni asigaye, n'inyemezabuguzi."},
            ],
        },
        {
            "title": "Kurangura, Ibikoreshwa bya Buri Munsi n'Fagitire z'Ukwezi",
            "subtitle": "Uko wandika ibyo waranguye, amafaranga yasohotse, ubukode, imishahara, n'ibikoresho by'ubuntu.",
            "blocks": [
                {"type": "subheading", "text": "1. Kwandika Ibyo Waranguye (Purchases / Restock)"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Purchases: Kanda 'Purchases' -> 'Record Purchase'.",
                    "Intambwe 2 — Hitamo igicuruzwa n'umubare: Andika ingano waranguye n'igiciro kuri kimwe.",
                    "Intambwe 3 — Hitamo uko wishyuye: Cash, MoMo, Banki, cyangwa Ideni ry'uwaranguje.",
                    "Intambwe 4 — Emeza (Save): Umubare wa stock uhita wiyongera ako kanya.",
                ]},
                {"type": "subheading", "text": "2. Ibikoreshwa bya Buri Munsi na Fagitire z'Ukwezi"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Ibikoreshwa bya buri munsi: Kanda 'Expenses' -> 'Add Expense' wandike itike, umuriro, amasashi, cyangwa gusana.",
                    "Intambwe 2 — Fagitire z'ukwezi: Muri 'Expenses', andika Ubukode, Imishahara y'Abakozi, Umuriro na Interineti kugira ngo ExBOS ikwereke ayo ukeneye gucuruza buri kwezi ngo udahomba.",
                ]},
                {"type": "subheading", "text": "3. Ibikoresho 5 by'Ubuntu byo Kubara Imari"},
                {"type": "body", "text": "Mbere yo gutangira ubucuruzi cyangwa kugura ibindi bikoresho, fungura 'Business Tools' ubare Intego yo Kudahomba, Ubwizigame bw'Amezi 6 (Fagitire z'Ukwezi x 6), n'Igishoro cy'Itangiriro. Imyanya yose itangira irimo ubusa kugira ngo ushyiremo imibare yawe bwite."},
                {"type": "screenshot", "file": "22_financial_calculators_clean_desktop.png", "caption": "Ifoto 6.1: Ibikoresho by'ubuntu byo kubara imari — andika imibare yawe umenye amafaranga y'umutekano ukeneye mu mezi 6."},
            ],
        },
        {
            "title": "Gufungura no Gufunga Isanduku (Cashier Shifts)",
            "subtitle": "Uko ugenzura ko cash iri mu isanduku ihuye n'ibyo wagurishije uwo munsi.",
            "blocks": [
                {"type": "body", "text": "Buri gitondo na buri mugoroba, koresha Cashier Shifts kugira ngo utazigera ubura aho amafaranga ya cash yanyuze."},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Isanduku (Mu gitondo): Kanda 'Open Shift' wandike amafaranga y'icenga atangira ari mu isanduku (urugero: 50,000 RWF).",
                    "Intambwe 2 — Curuza bisanzwe umunsi wose: Andika ibyagurishijwe kuri Cash, MoMo, n'ibyakoreshejwe kuri Cash.",
                    "Intambwe 3 — Funga Isanduku (Nimugoroba): Bara cash ifatika iri mu isanduku, ukande 'Close Shift', wandike umubare wabaze.",
                    "Intambwe 4 — Reba ikinyuranyo: ExBOS ibara Cash Ikwiye Kuboneka = Cash Itangira + Ibyagurishijwe kuri Cash - Ibyasohotse kuri Cash (MoMo itandukanywa ukwayo).",
                    "Intambwe 5 — Integuza y'Ikinyuranyo: Niba habuzeho amafaranga arenga 1,000 RWF, ExBOS ihita imenyesha nyir'ubucuruzi kuri Dashboard no kuri WhatsApp.",
                ]},
                {"type": "callout", "title": "Imibare Yoroshye y'Isanduku", "body": "Cash Ikwiye Kuboneka = Amafaranga Atangira + Ibyagurishijwe kuri Cash - Ibyakoreshejwe kuri Cash. Amafaranga ya MTN MoMo / Airtel Money abarwa ukwayo.", "kind": "info"},
            ],
        },
        {
            "title": "Gucunga Amashami, Kohereza Stock n'Uburenganzira bw'Abakozi",
            "subtitle": "Uko wagura ubucuruzi ku mashami menshi ugakomeza kugenzura byose uri ku Cyicaro Gikuru.",
            "blocks": [
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Amashami: Kanda 'Branches' mu ruhande rw'ibumoso (ni ibya nyir'ubucuruzi gusa).",
                    "Intambwe 2 — Ongeramo Ishami Rishya: Kanda 'Add Branch', andika izina ry'ishami n'aho riri (urugero: Ishami rya Remera) ubyemeze.",
                    "Intambwe 3 — Tumira Umuyobozi w'Ishami: Andika izina, imeri, na telefoni bye. Arahita abona link yo kwishyiriraho ijambobanga rye.",
                    "Intambwe 4 — Genzura ibyo yemerewe gukora: Hitamo niba yemerewe kongeramo ibicuruzwa, kwandika ibikoreshwa (ushobora gushyiraho ntarengwa nk'15,000 RWF), guhindura ibiciro, cyangwa gusiba amakuru.",
                    "Intambwe 5 — Ohereza Stock uvuye ku Cyicaro Gikuru: Kanda 'Transfer Stock', hitamo igicuruzwa n'ingano. ExBOS ikura stock ku Cyicaro Gikuru ikayishyira ku Ishami ako kanya.",
                    "Intambwe 6 — Gufunga Ishami Byihutirwa (Freeze): Niba ubonye ikibazo, kanda 'Freeze Branch' kugira ngo iryo shami rihagarike kwandika ibishya kuri Web no kuri WhatsApp.",
                ]},
                {"type": "screenshot", "file": "17_multi_branch_center_desktop.png", "caption": "Ifoto 8.1: Igice cyo Gucunga Amashami — ongeramo amashami, ohereza stock, gena uburenganzira, ugereranye inyungu."},
                {"type": "screenshot", "file": "19_owner_vs_hq_manager_hierarchy_desktop.png", "caption": "Ifoto 8.2: Umutekano w'amakuru — Nyir'ubucuruzi areba amashami yose; umuyobozi w'ishami areba ishami rye gusa."},
                {"type": "screenshot", "file": "20_mobile_branch_cards_and_inspector.png", "caption": "Ifoto 8.3: Kugenzura imikorere y'amashami kuri telefoni igendanwa."},
            ],
        },
        {
            "title": "Raporo y'Inyungu Nyakuri n'Imisoro ya RRA (TVA 18% / 3%)",
            "subtitle": "Uko umenya inyungu yawe nyayo n'uko utegura imibare y'imisoro ya RRA mu minota mike.",
            "blocks": [
                {"type": "body", "text": "Amafaranga yose yinjiye uyu munsi SIYO nyungu. ExBOS ikuramo ikiguzi cy'ibicuruzwa byagurishijwe (COGS) ikanakuramo ibikoreshwa byose (ubukode, imishahara, itike) kugira ngo ikwereke Inyungu Nyakuri (Net Profit)."},
                {"type": "screenshot", "file": "16_profit_and_loss_report_desktop.png", "caption": "Ifoto 9.1: Raporo y'Inyungu n'Igihombo (Profit & Loss) igaragaza ibyagurishijwe, igiciro cyo kurangura, ibyasohotse, n'inyungu isigaye."},
                {"type": "subheading", "text": "Gushyiraho Imisoro ya RRA na EBM"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Settings -> RRA Tax & EBM: Fungura imisoro ya RRA wandike TIN yawe y'imibare 9.",
                    "Intambwe 2 — Hitamo ubwoko bw'umusoro: Hitamo TVA 18% cyangwa Umusoro wa 3% ku byagurishijwe (Turnover Tax).",
                    "Intambwe 3 — Andika nimero za EBM igihe uranguye: Igihe uranguye ku bakoresha EBM, andika TIN y'uwaranguje na nimero ya fagitire ya EBM kugira ngo ExBOS ibare TVA wakuramo (Claimable Input VAT).",
                    "Intambwe 4 — Kuramo raporo ya RRA e-Tax: Jya kuri 'Reports' -> 'RRA Tax Center' ukuremo dosiye ya Excel/CSV mu kanda rimwe.",
                ]},
            ],
        },
        {
            "title": "Gukora no Kohereza Inyemezabuguzi, Fagitire na QR Code",
            "subtitle": "Uko woherereza abakiriya inyemezabuguzi zinoze kuri WhatsApp cyangwa Imeri.",
            "blocks": [
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Document Sharing: Kanda 'Document Sharing' mu ruhande rw'ibumoso.",
                    "Intambwe 2 — Hitamo inyandiko: Hitamo Inyemezabuguzi (Receipt), Fagitire (Invoice), Devis (Quotation), cyangwa Komande.",
                    "Intambwe 3 — Reba cyangwa Kuramo: Kuramo inyandiko muri PDF, Excel, cyangwa Word.",
                    "Intambwe 4 — Sangiza ukoresheje Link na QR: Kanda 'Share Link' woherereze umukiriya link (/d/...) ifite QR Code. Umukiriya ayifungura kuri telefoni ye nta kwinjira muri konti bisabwe.",
                ]},
                {"type": "callout", "title": "Umutekano w'Amakuru Yawe", "body": "Link ya fagitire (/d/...) yerekana iyo fagitire imwe gusa n'izina ry'ubucuruzi bwawe. Ntabwo yerekana izindi nyungu cyangwa amabanga y'ubucuruzi bwawe.", "kind": "tip"},
            ],
        },
        {
            "title": "Gukoresha ExBOS kuri WhatsApp (Menu 1–12 n'Ifoto y'Ikaye)",
            "subtitle": "Cunga iduka ryawe ryose ukoresheje WhatsApp — ubutumwa, ijwi, cyangwa ifoto y'ikaye.",
            "blocks": [
                {"type": "body", "text": "Ohereza 'Hi' cyangwa 'Mwaramutse' kuri WhatsApp yemewe ya ExBOS (+250 792 946 680). ExBOS iragusubiza urutonde rw'imibare. Subiza umubare w'icyo ushaka gukora! Buri gikorwa kibanza kukwereka incamake ugakanda YES / EDIT / NO mbere yo kubika."},
                {"type": "table", "headers": ["Umubare", "Icyo Ukora kuri WhatsApp"], "rows": [
                    ["1", "Reba, Hindura cyangwa Siba Ibicuruzwa (reba stock isigaye)."],
                    ["2", "Andika Icyagurishijwe intambwe ku ntambwe (bikura muri stock byikora)."],
                    ["3", "Andika Ibyo Waranguye / Restock (byongera stock byikora)."],
                    ["4", "Andika Amafaranga Yasohotse (Cash cyangwa MoMo)."],
                    ["5", "Raporo y'Ubucuruzi ako kanya (ibyagurishijwe, inyungu, na stock)."],
                    ["6", "Abakiriya Bafite Amadeni n'Ubutumwa bwo Kubibutsa."],
                    ["7", "Emeza Ubwishyu bw'Umukiriya wari ufite ideni."],
                    ["8", "Ongeramo Igicuruzwa Gishya (ushobora no gushyiraho Ibara n'Ubwoko)."],
                    ["9", "Hindura Ururimi (Ikinyarwanda / Icyongereza)."],
                    ["11", "Gucunga Amashami (Nyir'ubucuruzi gusa: reba amashami, funga/fungura)."],
                    ["12", "Gufotora Ikaye y'Umunsi (AI Scanner): Ohereza IFOTO y'urupapuro wanditseho ibyo wagurishije cyangwa IJWI (Voice Note) — ExBOS AI ibisoma byose ikakubaza YES ngo ibike kandi igabanye stock!"],
                ], "widths": [0.9, 5.6]},
                {"type": "callout", "title": "Uko Menu 12 (Gufotora Ikaye) Ikora", "body": "Nimugoroba wakoze cyane, subiza 12 kuri WhatsApp ufote ikaye wanditseho ibyo wagurishije cyangwa wohereze ijwi. ExBOS isoma buri gicuruzwa, umubare, n'igiciro, ikakwereka urutonde rwose, wasubiza YES ikabika byose ikagabanya na stock!", "kind": "tip"},
            ],
        },
        {
            "title": "Agasanduku k'Ibyasibwe (Trash & Undo — Kugarura Ibyasibwe)",
            "subtitle": "Ntugahangayike igihe usibye cyangwa uhinduye ikintu wibeshye.",
            "blocks": [
                {"type": "body", "text": "Igihe cyose usibye igicuruzwa, icyagurishijwe, igikoreshwa, cyangwa fagitire y'ukwezi, ExBOS ntabwo ibitwika burundu. Ibishyira mu Gasanduku k'Ibyasibwe (Trash). N'iyo uhinduye igiciro cyangwa umubare wibeshye, ExBOS ibika uko byari bimeze mbere kugira ngo ubisubize inyuma mu kanda rimwe."},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Settings: Kanda 'Settings' mu ruhande rw'ibumoso.",
                    "Intambwe 2 — Jya kuri 'Trash & Undo (Bring Back Deleted Items)': Urabona ibyasibwe byose n'ibyahinduwe vuba.",
                    "Intambwe 3 — Toranya niba ubishaka: Hitamo 'All Saved Actions', 'Deleted Items', cyangwa 'Recent Changes (Undo Edit)'.",
                    "Intambwe 4 — Kanda 'Restore Item' cyangwa 'Undo Change': Ikintu gihita kigaruka aho cyari kiri mu iduka ryawe ako kanya!",
                    "Intambwe 5 — Gusiba Burundu (Empty Trash): Kanda 'Empty Trash' gusa igihe wizeye 100% ko utazongera gukenera ibyo bintu.",
                ]},
                {"type": "screenshot", "file": "18_settings_administration_desktop.png", "caption": "Ifoto 12.1: Igice cya Settings aho nyir'ubucuruzi acungira Umwirondoro, Agasanduku k'Ibyasibwe (Trash & Undo), Umutekano, n'Ifatabuguzi."},
                {"type": "callout", "title": "Ni Ibya Nyir'Ubucuruzi Gusa", "body": "Nyir'ubucuruzi wenyine niwe ushobora kubona no gusiba Trash. Abayobozi b'amashami ntibashobora gusiba burundu ibyo bahishe.", "kind": "warn"},
            ],
        },
        {
            "title": "Ifatabuguzi (Igabanywa rya 50% Amezi 3) na Kode yo Gutumira",
            "subtitle": "Ibiciro bisobanutse mu RWF, kwishyura kuri MoMo, no kubona Platinum utumiye abandi.",
            "blocks": [
                {"type": "subheading", "text": "1. Igabanywa rya 50% mu Mezi 3 ya Mbere"},
                {"type": "body", "text": "Abakiriya bashya bahabwa igabanywa rya 50% mu mezi 3 ya mbere ku fatabuguzi ryishyurwa (urugero: niba ifatabuguzi ari 10,000 RWF ku kwezi, wishyura 5,000 RWF gusa mu Kwezi kwa 1, ukwa 2, n'ukwa 3; guhera ku Kwezi kwa 4 wishyura igiciro gisanzwe)."},
                {"type": "screenshot", "file": "21_pricing_50_percent_off_desktop.png", "caption": "Ifoto 13.1: Ibiciro bya ExBOS bigaragaza igiciro gisanzwe cyaciweho akarongo n'igiciro cyagabanyijwe 50% mu mezi 3 ya mbere."},
                {"type": "subheading", "text": "2. Uko Wishyura Ugafungurirwa Ifatabuguzi"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Fungura Settings -> Subscription: Hitamo Bronze, Silver, cyangwa Gold.",
                    "Intambwe 2 — Ishyura kuri MTN MoMo cyangwa Airtel Money: Ohereza amafaranga agaragara kuri nimero yemewe ya ExBOS: +250 781 963 981.",
                    "Intambwe 3 — Shyiramo ubutumwa bwa SMS bw'ubwishyu: Kopa ubutumwa bwa MoMo bwemeza ko wishyuye ubushyire mu gasanduku kabugenewe (cyangwa ushyireho ifoto/screenshot), hanyuma ukande 'Submit for Activation'.",
                    "Intambwe 4 — Gufungurirwa byihuse: Super Admin areba ubutumwa bwawe bwa SMS agahita agufungurira iminsi 30.",
                ]},
                {"type": "subheading", "text": "3. Kubona Ifatabuguzi rya Platinum Ukoresheje Kode Yawe (Referral OTP)"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Reba Kode yawe yihariye: Jya kuri Settings -> Subscription ahagana hasi kuri 'Your Generated Referral OTP & Progress'. Uzahabona kode yawe (urugero: EXB-482917).",
                    "Intambwe 2 — Sangiza kuri WhatsApp: Kanda 'Copy Code' cyangwa 'Share on WhatsApp' uyoherereze abandi bacuruzi.",
                    "Intambwe 3 — Kurikirana intambwe zawe: Buri gihe umucuruzi utumiye yinjiye akoresheje kode yawe kandi akishyura ifatabuguzi, umubare wawe wiyongeraho +1 ako kanya!",
                    "Intambwe 4 — Fungura Platinum: Iyo ugejeje umubare usabwa w'abacuruzi bishyuye, ExBOS ihita iguha igihembo cya Platinum Partner!",
                ]},
            ],
        },
        {
            "title": "Gukora Nta Interineti, Inama z'Ubucuruzi n'Ubufasha",
            "subtitle": "Komeza gucuruza igihe interineti yagiye kandi ubone ubufasha igihe ubukeneye.",
            "blocks": [
                {"type": "subheading", "text": "1. Gukora Nta Interineti Ihari (Offline Mode)"},
                {"type": "steps", "items": [
                    "Intambwe 1 — Komeza kwandika bisanzwe: Niyo interineti yagenda, komeza wandike ibyo ugurisha, ibyo urangura, n'ibisohoka kuri ExBOS.",
                    "Intambwe 2 — Bibikwa neza kuri telefoni/mudasobwa: ExBOS ibika amakuru yawe kugeza interineti igarutse.",
                    "Intambwe 3 — Byoherezwa byikora interineti igarutse: Iyo interineti igarutse, ExBOS yohereza byose kuri seriveri nta kintu na kimwe cyisubiramo kandi stock itagabanutse kabiri.",
                ]},
                {"type": "subheading", "text": "2. Inama Zoroshye zo Guteza Imbere Ubucuruzi n'Ubufasha"},
                {"type": "screenshot", "file": "23_resources_simple_guides_desktop.png", "caption": "Ifoto 14.1: Inama zoroshye zo guteza imbere ubucuruzi (exbos.pages.dev/resources)."},
                {"type": "table", "headers": ["Uburyo bw'Ubufasha", "Uko Wavugana na PYLARIX / ExBOS"], "rows": [
                    ["WhatsApp y'Ubufasha n'Ubucuruzi", "+250 792 946 680 (Ikinyarwanda n'Icyongereza)"],
                    ["Nimero yemewe yo Kwishyura", "+250 781 963 981 (MTN MoMo / Airtel Money)"],
                    ["Urubuga Rwemewe", "https://exbos.pages.dev"],
                    ["Icyicaro Gikuru", "PYLARIX — Kigali, Rwanda"],
                ], "widths": [2.4, 4.1]},
            ],
        },
    ],
}


if __name__ == "__main__":
    build_book(ENGLISH_BOOK, DOCS_DIR / "ExBOS_User_Guide_Simple_English")
    build_book(KINYARWANDA_BOOK, DOCS_DIR / "ExBOS_User_Guide_Kinyarwanda")
    print("All editable books (.docx, .odt, .pdf) built successfully.")

