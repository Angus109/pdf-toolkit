# PDF Toolkit

A small, scalable web app for everyday PDF tasks: **merge, split, compress,
and extract text.** Built with the open-source **[pypdf](https://pypi.org/project/pypdf/)**
library for all PDF processing — no database, no heavy ML, everything runs
in memory per-request.

## Stack

| Layer     | Choice                                   |
|-----------|-------------------------------------------|
| Backend   | FastAPI (Python) — async, auto-docs at `/docs` |
| PDF logic | `pypdf` (pure-Python, open source)         |
| Frontend  | Plain HTML/CSS/JS (Jinja2-served), no build step |
| Storage   | None — files are processed in memory and streamed back |

Because there's no database and each request is stateless, the app scales
horizontally: you can run N copies behind a load balancer with zero shared
state, or drop it into a serverless container as-is.

## Features

- **Merge** — combine 2+ PDFs into one, in the order you drop them.
- **Split** — pull out a page range (`1-3,5`) into one file, or several
  ranges separated by `;` (`1-3;4-6`) zipped together.
- **Compress** — re-encodes content streams and deduplicates objects to
  shrink file size; shows before/after size.
- **Extract text** — dumps all readable text per page into a `.txt` file.

## Project structure

```
pdf-toolkit/
├── main.py              # FastAPI app + all API routes
├── requirements.txt
├── templates/
│   └── index.html        # single-page UI (tabs for each tool)
└── static/
    ├── style.css          # design system (paper/ink theme)
    └── app.js             # drag-and-drop, tab switching, fetch calls
```

## Run it

```bash
# 1. Create a virtual environment (recommended)
python3 -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate

# 2. Install dependencies
pip install -r requirements.txt

# 3. Run the server
uvicorn main:app --reload

# 4. Open the app
# http://127.0.0.1:8000
```

Interactive API docs (Swagger UI) are automatically available at
`http://127.0.0.1:8000/docs`.

## API reference

All endpoints accept `multipart/form-data` and return the resulting file
as a stream (no data is persisted anywhere).

| Method | Endpoint             | Body                                  | Returns              |
|--------|-----------------------|----------------------------------------|-----------------------|
| POST   | `/api/merge`          | `files`: 2+ PDF files                  | merged `.pdf`         |
| POST   | `/api/split`          | `file`: 1 PDF, `ranges`: e.g. `1-3,5`  | `.pdf` or `.zip`      |
| POST   | `/api/compress`       | `file`: 1 PDF                          | compressed `.pdf`     |
| POST   | `/api/extract-text`   | `file`: 1 PDF                          | `.txt`                |
| POST   | `/api/info`           | `file`: 1 PDF                          | JSON (page count, size) |

## Notes on scaling this further

- Swap the in-memory `io.BytesIO` buffers for streaming to S3/GCS if files
  get large enough that you don't want them fully in RAM.
- Put it behind Nginx/Caddy + Gunicorn with `uvicorn` workers for production:
  `gunicorn -k uvicorn.workers.UvicornWorker -w 4 main:app`
- Add rate limiting (e.g. `slowapi`) if exposed publicly, since PDF
  processing is CPU-bound.
