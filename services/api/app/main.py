from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.ask import router as ask_router
from app.api.chat import router as chat_router
from app.api.codex_api import router as codex_api_router
from app.api.desktop_canvas import router as desktop_canvas_router
from app.api.desktop_chats import router as desktop_chats_router
from app.api.desktop_images import router as desktop_images_router
from app.api.desktop_projects import router as desktop_projects_router
from app.api.memory import router as memory_router
from app.api.providers import router as providers_router
from app.db.session import init_db

# Uvicorn loads this FastAPI instance with app.main:app.
app = FastAPI(title="Redstein AI API")

# Allow the local Next.js frontend to call the local FastAPI backend.
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Keep route groups in their own modules so main.py stays focused on app setup.
app.include_router(ask_router)
app.include_router(chat_router)
app.include_router(codex_api_router)
app.include_router(desktop_canvas_router)
app.include_router(desktop_chats_router)
app.include_router(desktop_images_router)
app.include_router(desktop_projects_router)
app.include_router(memory_router)
app.include_router(providers_router)


@app.on_event("startup")
def startup():
    # Create local SQLite tables when the backend starts.
    init_db()

@app.get("/api/health")
def health():
    # Lightweight endpoint for checking that the backend is running.
    return {"ok": True, "service": "redstein-api"}
