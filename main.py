"""
PDF Toolkit — a small, scalable FastAPI web app for everyday PDF tasks.

Uses the open-source `pypdf` library for all PDF manipulation.
No database — every request is processed in memory and the result is
streamed straight back to the browser.

Run with:
    uvicorn main:app --reload
"""

from __future__ import annotations

import io
import zipfile
from typing import List

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
from pypdf import PdfReader, PdfWriter

app = FastAPI(title="PDF Toolkit", description="Simple open-source PDF utilities")

app.mount("/static", StaticFiles(directory="static"), name="static")
templates = Jinja2Templates(directory="templates")


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------

def _read_pdf(data: bytes) -> PdfReader:
    try:
        return PdfReader(io.BytesIO(data))
    except Exception as exc:  # noqa: BLE001
        raise HTTPException(status_code=400, detail=f"Could not read PDF: {exc}") from exc


def _writer_to_stream(writer: PdfWriter) -> io.BytesIO:
    buf = io.BytesIO()
    writer.write(buf)
    buf.seek(0)
    return buf


def _parse_page_ranges(ranges: str, page_count: int) -> List[int]:
    """
    Turn a string like '1-3,5,8-9' into a zero-indexed list of page numbers.
    """
    pages: List[int] = []
    ranges = ranges.replace(" ", "")
    if not ranges:
        raise HTTPException(status_code=400, detail="No page range provided")

    for chunk in ranges.split(","):
        if "-" in chunk:
            start_s, end_s = chunk.split("-", 1)
            start, end = int(start_s), int(end_s)
        else:
            start = end = int(chunk)

        if start < 1 or end > page_count or start > end:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid range '{chunk}' for a {page_count}-page document",
            )
        pages.extend(range(start - 1, end))

    return pages


# --------------------------------------------------------------------------
# Pages
# --------------------------------------------------------------------------

@app.get("/")
async def index(request: Request):
    return templates.TemplateResponse(request, "index.html", {})


# --------------------------------------------------------------------------
# API: Merge
# --------------------------------------------------------------------------

@app.post("/api/merge")
async def merge_pdfs(files: List[UploadFile] = File(...)):
    if len(files) < 2:
        raise HTTPException(status_code=400, detail="Upload at least two PDF files to merge")

    writer = PdfWriter()
    for f in files:
        reader = _read_pdf(await f.read())
        for page in reader.pages:
            writer.add_page(page)

    stream = _writer_to_stream(writer)
    return StreamingResponse(
        stream,
        media_type="application/pdf",
        headers={"Content-Disposition": "attachment; filename=merged.pdf"},
    )


# --------------------------------------------------------------------------
# API: Split / extract pages
# --------------------------------------------------------------------------

@app.post("/api/split")
async def split_pdf(file: UploadFile = File(...), ranges: str = Form(...)):
    reader = _read_pdf(await file.read())
    page_count = len(reader.pages)
    groups = [g.strip() for g in ranges.split(";") if g.strip()]

    if not groups:
        raise HTTPException(status_code=400, detail="Provide at least one page range")

    # Single group -> return a single PDF. Multiple groups -> return a zip.
    if len(groups) == 1:
        writer = PdfWriter()
        for idx in _parse_page_ranges(groups[0], page_count):
            writer.add_page(reader.pages[idx])
        stream = _writer_to_stream(writer)
        return StreamingResponse(
            stream,
            media_type="application/pdf",
            headers={"Content-Disposition": "attachment; filename=split.pdf"},
        )

    zip_buf = io.BytesIO()
    with zipfile.ZipFile(zip_buf, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, group in enumerate(groups, start=1):
            writer = PdfWriter()
            for idx in _parse_page_ranges(group, page_count):
                writer.add_page(reader.pages[idx])
            part_stream = _writer_to_stream(writer)
            zf.writestr(f"part_{i}.pdf", part_stream.read())
    zip_buf.seek(0)

    return StreamingResponse(
        zip_buf,
        media_type="application/zip",
        headers={"Content-Disposition": "attachment; filename=split_parts.zip"},
    )


# --------------------------------------------------------------------------
# API: Compress
# --------------------------------------------------------------------------

@app.post("/api/compress")
async def compress_pdf(file: UploadFile = File(...)):
    data = await file.read()
    original_size = len(data)
    reader = _read_pdf(data)
    writer = PdfWriter()

    for page in reader.pages:
        page.compress_content_streams()  # lossless stream re-encoding
        writer.add_page(page)

    writer.compress_identical_objects()
    stream = _writer_to_stream(writer)
    compressed_size = stream.getbuffer().nbytes

    return StreamingResponse(
        stream,
        media_type="application/pdf",
        headers={
            "Content-Disposition": "attachment; filename=compressed.pdf",
            "X-Original-Size": str(original_size),
            "X-Compressed-Size": str(compressed_size),
            "Access-Control-Expose-Headers": "X-Original-Size, X-Compressed-Size",
        },
    )


# --------------------------------------------------------------------------
# API: Extract text
# --------------------------------------------------------------------------

@app.post("/api/extract-text")
async def extract_text(file: UploadFile = File(...)):
    reader = _read_pdf(await file.read())
    parts = []
    for i, page in enumerate(reader.pages, start=1):
        text = page.extract_text() or ""
        parts.append(f"--- Page {i} ---\n{text.strip()}\n")

    full_text = "\n".join(parts)
    buf = io.BytesIO(full_text.encode("utf-8"))
    return StreamingResponse(
        buf,
        media_type="text/plain",
        headers={"Content-Disposition": "attachment; filename=extracted_text.txt"},
    )


# --------------------------------------------------------------------------
# API: Metadata (page count, size) — used by the frontend for quick previews
# --------------------------------------------------------------------------

@app.post("/api/info")
async def pdf_info(file: UploadFile = File(...)):
    data = await file.read()
    reader = _read_pdf(data)
    return {
        "filename": file.filename,
        "pages": len(reader.pages),
        "size_bytes": len(data),
    }
