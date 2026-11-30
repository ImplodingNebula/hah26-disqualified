"""FastAPI app. Run from api/:  uvicorn app.main:app"""
from pathlib import Path

from fastapi import FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from . import lookup, simulate, store
from .config import get_settings


class Placement(BaseModel):
    level: int
    parent: str


class Proposal(BaseModel):
    name: str
    short: str = ""
    kind: str = "team"
    headcount: int = 0
    description: str = ""


class SimulateBody(BaseModel):
    prompt: str
    placement: Placement | None = None
    proposal: Proposal | None = None


def create_app() -> FastAPI:
    app = FastAPI(title="Aftershock")

    @app.exception_handler(RequestValidationError)
    async def bad_request(_request, _exc):
        return JSONResponse(status_code=400, content={"detail": {
            "code": "invalid_request", "message": "The request was incomplete. Type a proposal and try again."}})

    @app.get("/api/health")
    def health():
        s = get_settings()
        return {"status": "ok", "provider": s.provider, "model": s.model,
                "configured": s.configured, "embeddings": lookup.embeddings_working()}

    @app.get("/api/company")
    def company():
        return store.load_company(get_settings().data_dir)

    @app.get("/api/events")
    def events():
        return store.load_events(get_settings().data_dir)

    @app.get("/api/policies")
    def policies():
        return [store.public_policy(p) for p in store.load_policies(get_settings().data_dir)]

    @app.get("/api/suggestions")
    def suggestions():
        out = []
        for run in store.load_saved_runs(get_settings().data_dir):
            interp = run.get("interpret") or {}
            out.append({"prompt": run["prompt"], "title": run["record"]["title"],
                        "addsNode": bool(interp.get("addsNode"))})
        return out

    @app.post("/api/simulate")
    def simulate_route(body: SimulateBody):  # plain def: FastAPI runs it in a worker thread
        return simulate.simulate(body.prompt,
                                 body.placement.model_dump() if body.placement else None,
                                 body.proposal.model_dump() if body.proposal else None)

    @app.get("/api/{rest:path}")
    def unknown_api(rest: str):
        return JSONResponse(status_code=404, content={"detail": {"code": "not_found", "message": "That page does not exist."}})

    web = get_settings().web_dist
    if web.is_dir() and (web / "index.html").exists():
        if (web / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=web / "assets"), name="assets")

        @app.get("/{path:path}")
        def spa(path: str):
            target = (web / path).resolve()
            if path and target.is_file() and web.resolve() in target.parents:
                return FileResponse(target)
            return FileResponse(web / "index.html")

    return app


app = create_app()
